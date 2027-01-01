// Starfall on Cloudflare Free: one Worker, Static Assets PWA,
// encrypted vault in the owner Durable Object's SQLite database,
// Cron Triggers. No card-gated storage, no Netlify, no Vercel,
// no GitHub login.
import {
  createDurableObjectVault, createSqliteVault, isStoreTimeout, runWithVault,
  serveVaultRequest, type VaultBackend,
} from "../api/_store.js";
import { GET as accountGet, PUT as accountPut, POST as accountPost, DELETE as accountDelete } from "../api/account.js";
import { GET as authGet, POST as authPost } from "../api/auth.js";
import { GET as automationGet, PUT as automationPut, POST as automationPost, DELETE as automationDelete } from "../api/automation.js";
import computer from "../api/computer.js";
import { GET as connectorGet, POST as connectorPost, DELETE as connectorDelete } from "../api/connector.js";
import { GET as cronGet, POST as cronPost } from "../api/cron.js";
import { GET as geminiGet, POST as geminiPost, DELETE as geminiDelete } from "../api/gemini.js";
import mcp from "../api/mcp.js";
import { GET as mcpServerGet, POST as mcpServerPost } from "../api/mcp-server.js";
import { GET as memoryGet, PUT as memoryPut, POST as memoryPost, DELETE as memoryDelete } from "../api/memory.js";
import { GET as pushKeyGet } from "../api/push-key.js";
import { GET as upsyGet, POST as upsyPost, DELETE as upsyDelete } from "../api/upsy.js";
import { GET as chatgptGet, POST as chatgptPost, DELETE as chatgptDelete } from "../api/chatgpt.js";
import { GET as oauthGet, POST as oauthPost, OPTIONS as oauthOptions } from "../api/oauth.js";
import { HEARTBEAT_MS, clampWake } from "../api/_run-state.js";
import { captureCheckIn, captureException, captureHttpError, routeName } from "../api/_sentry.js";
import { readSession } from "../api/_auth.js";
import { tenantNameFor } from "../api/_hosted.js";

export interface Env {
  ASSETS: { fetch(req: Request): Promise<Response> };
  OWNER: DurableObjectNamespace;
  BROWSER?: { quickAction(action:string,options:Record<string,unknown>):Promise<Response> };
  [key: string]: unknown;
}
type Handler=(req:Request)=>Promise<Response>|Response;
const ROUTES:Record<string,Partial<Record<string,Handler>>>={
  account:{GET:accountGet,PUT:accountPut,POST:accountPost,DELETE:accountDelete},
  automation:{GET:automationGet,PUT:automationPut,POST:automationPost,DELETE:automationDelete},
  computer:{GET:r=>computer.fetch(r),POST:r=>computer.fetch(r)},
  connector:{GET:connectorGet,POST:connectorPost,DELETE:connectorDelete},
  cron:{GET:cronGet,POST:cronPost},
  gemini:{GET:geminiGet,POST:geminiPost,DELETE:geminiDelete},
  mcp:{GET:mcp,POST:mcp,DELETE:mcp},
  "mcp-server":{GET:mcpServerGet,POST:mcpServerPost,OPTIONS:mcpServerGet},
  memory:{GET:memoryGet,PUT:memoryPut,POST:memoryPost,DELETE:memoryDelete},
  "push-key":{GET:()=>pushKeyGet()},
  upsy:{GET:upsyGet,POST:upsyPost,DELETE:upsyDelete},
  chatgpt:{GET:chatgptGet,POST:chatgptPost,DELETE:chatgptDelete},
};
const SECRET_KEYS=["AUTH_SECRET","CRON_SECRET","CLOUDFLARE_OAUTH_CLIENT_ID","CLOUDFLARE_OAUTH_CLIENT_SECRET","CLOUDFLARE_OAUTH_SCOPES","CLOUDFLARE_ACCOUNT_ID","STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID","STARFALL_OWNER_EMAIL","STARFALL_OWNER_NAME","STARFALL_MODE","STARFALL_ENTRY_URL","STARFALL_RELEASE_VERSION","SENTRY_DSN","SENTRY_RELEASE","HANDOFF_SECRET","GOOGLE_OAUTH_CLIENT_ID","GOOGLE_OAUTH_CLIENT_SECRET","STARFALL_HOSTED_ENABLED","STARFALL_HOSTED_ALLOWLIST","VAPID_PUBLIC_KEY","VAPID_PRIVATE_KEY","VAPID_SUBJECT","STARFALL_VAULT_TIMEOUT_MS"];
function bindEnv(env:Env){
  (globalThis as {__STARFALL_ASSETS?:unknown}).__STARFALL_ASSETS=env.ASSETS;
  (globalThis as {__STARFALL_BROWSER?:unknown}).__STARFALL_BROWSER=env.BROWSER;
  // nodejs_compat process.env is the handlers' env surface; copy only
  // named secrets/vars, never bindings.
  const p=(globalThis as {process?:{env:Record<string,string>}}).process;
  if(p) for(const k of SECRET_KEYS) if(typeof env[k]==="string") p.env[k]=env[k] as string;
  if(p) p.env.STARFALL_STORE="cloudflare";
}
function ownerStub(env:Env){return env.OWNER.get(env.OWNER.idFromName("owner"))}
async function tenantStub(req:Request,env:Env){bindEnv(env);const user=env.STARFALL_MODE==="entry"?null:await readSession(req).catch(()=>null);return env.OWNER.get(env.OWNER.idFromName(tenantNameFor(user)))}
function json(o:unknown,s:number){return new Response(JSON.stringify(o),{status:s,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}})}
function routed(req:Request):{name:string;req:Request}|null{
  const url=new URL(req.url); const parts=url.pathname.replace(/^\/api\//,"").split("/").filter(Boolean);
  const [head,sub]=parts; if(!head)return null;
  const withRoute=(route:string)=>{url.searchParams.set("__route",route);return new Request(url.toString(),req)};
  if(head==="auth"&&sub)return{name:"auth",req:withRoute(sub)};
  if(head==="cron"&&sub==="run")return{name:"cron",req:withRoute("run")};
  if(head==="decide")return{name:"gemini",req:withRoute("decide")};
  if(head==="chatgpt"&&sub)return{name:"chatgpt",req:withRoute(sub)};
  if(head==="sandbox")return{name:"computer",req:withRoute("sandbox")};
  return parts.length===1?{name:head,req}:null;
}
async function api(req:Request,env:Env,vault?:VaultBackend):Promise<Response>{
  bindEnv(env);
  // Every handler runs with the owner DO vault bound: through the
  // stub from the Worker, or direct SQLite when already inside the
  // DO (alarm), so the DO never fetches itself.
  return runWithVault(vault??createDurableObjectVault(await tenantStub(req,env)),async()=>{
    const r=routed(req); if(!r)return json({error:"not found"},404);
    if(r.name==="auth")return req.method==="POST"?authPost(r.req):authGet(r.req);
    const fn=ROUTES[r.name]?.[req.method];
    return fn?fn(r.req):json({error:"method not allowed"},405);
  });
}
// The single owner Durable Object: its SQLite database is the
// canonical encrypted vault, and its alarm wakes schedules even if
// a cron tick is missed.
export class StarfallOwner {
  state:DurableObjectState; env:Env; vault:VaultBackend;
  alarmRunning=0;
  constructor(state:DurableObjectState,env:Env){
    this.state=state;this.env=env;
    this.vault=createSqliteVault(state.storage);
  }
  async fetch(req:Request):Promise<Response>{
    const url=new URL(req.url);
    if(url.pathname==="/vault")return serveVaultRequest(this.vault,req);
    if(url.pathname==="/arm"){
      const at=Number(url.searchParams.get("at")??0);
      const current=await this.state.storage.getAlarm();
      // Only move the wake earlier (or set when none/stale): a later
      // arm must never push back work already waiting sooner.
      if(at>Date.now()&&(current==null||current<=Date.now()||at<current))
        await this.state.storage.setAlarm(at);
      return json({ok:true,alarm:await this.state.storage.getAlarm()},200);
    }
    return json({ok:true,alarm:await this.state.storage.getAlarm()},200);
  }
  async alarm():Promise<void>{
    bindEnv(this.env);
    // Self-re-arming heartbeat: background work survives even if the
    // cron trigger config is lost. Re-arm first, then run — a crash
    // in the run can never kill the chain.
    await this.state.storage.setAlarm(Date.now()+HEARTBEAT_MS).catch(()=>undefined);
    // Unlock: executor tick (Upsy/MCP network waits, sync writes)
    // runs under waitUntil so the alarm event itself returns fast
    // and consent/vault fetches are never queued behind a whole
    // tick. Overlap guard: one tick at a time, stale after 90s.
    if(this.alarmRunning&&Date.now()-this.alarmRunning<90_000)return;
    this.alarmRunning=Date.now();
    this.state.waitUntil((async()=>{
      try{
        const secret=String(this.env.CRON_SECRET??"");
        const res=await api(new Request("https://starfall.internal/api/cron/run",{method:"POST",headers:{Authorization:`Bearer ${secret}`}}),this.env,this.vault)
          .catch(async e=>{await captureException(this.env,e,{route:"/api/cron",method:"POST",cron:"alarm"});return null});
        // Wake sooner when the executor knows work is due sooner
        // (retry backoff, held reminder, next schedule).
        const wakeAt=Number((await res?.clone().json().catch(()=>null))?.nextWakeAt??0);
        if(wakeAt>Date.now()) await this.state.storage.setAlarm(clampWake(wakeAt,Date.now())).catch(()=>undefined);
      }finally{this.alarmRunning=0}
    })());
  }
}
export default {
  // Sentry shell: a throw becomes a plain 500 (never a raw Cloudflare
  // error page) plus one scrubbed event; a handler 5xx is reported
  // too. Fire-and-forget via waitUntil, zero cost when nothing broke
  // and silent entirely without a DSN secret.
  async fetch(req:Request,env:Env,ctx:ExecutionContext):Promise<Response>{
    (globalThis as {__STARFALL_WAITUNTIL?:unknown}).__STARFALL_WAITUNTIL=(p:Promise<unknown>)=>ctx.waitUntil(p);
    const route=routeName(new URL(req.url).pathname);
    try{
      const res=await this.fetchInner(req,env);
      // 503 = deliberate busy backpressure (DO alarm/sync burst),
      // not a fault: no Sentry noise for expected retries.
      if(res.status>=500&&res.status!==503&&res.status!==504)ctx.waitUntil(captureHttpError(env,{route,method:req.method,status:res.status}));
      return res;
    }catch(e){
      // STARFALL-7: one busy owner DO queues every route; answer
      // deliberate backpressure (503, client retries), not a 500.
      // Still capture (deduped 1/min/route): the blocker that held
      // the DO >10s is unproven, and the message now names op+shelf
      // so the next event proves which operation queued.
      if(isStoreTimeout(e)){ctx.waitUntil(captureException(env,e,{route,method:req.method,status:503}));return new Response(
        JSON.stringify({error:"Starfall store is busy; retry shortly",code:"store-busy",detail:(e as Error).message}),
        {status:503,headers:{"Content-Type":"application/json","Cache-Control":"no-store","Retry-After":"2"}});}
      ctx.waitUntil(captureException(env,e,{route,method:req.method,status:500}));
      return json({error:"Something went wrong. Try again."},500);
    }
  },
  async fetchInner(req:Request,env:Env):Promise<Response>{
    const url=new URL(req.url);
    bindEnv(env);
    // One link for all (2027-01-01): start.starfall.page is legacy.
    // Pages go to starfall.page; auth API below still answers so old
    // Update buttons and in-flight OAuth callbacks keep working.
    if(env.STARFALL_MODE==="entry"&&url.hostname==="start.starfall.page"
      &&(req.method==="GET"||req.method==="HEAD")
      &&!url.pathname.startsWith("/api/")&&url.pathname!=="/mcp"
      &&!url.pathname.startsWith("/.well-known/"))
      return new Response(null,{status:302,headers:{Location:`https://starfall.page${url.pathname}${url.search}`,"Cache-Control":"no-store"}});
    // Entry mode: landing + auth/provision + release only. No user
    // data APIs, no vault use, no cron — quota split stays clean.
    if(env.STARFALL_MODE==="entry"&&url.pathname.startsWith("/api/")&&!url.pathname.startsWith("/api/auth/"))
      return json({error:"This is the Starfall entry. Create your own Starfall to use it on your Cloudflare quota.",code:"entry-only"},403);
    if(url.pathname.startsWith("/.well-known/oauth-")||url.pathname==="/.well-known/openid-configuration"){
      if(env.STARFALL_MODE==="entry")return json({error:"entry-only"},403);
      return runWithVault(createDurableObjectVault(ownerStub(env)),()=>oauthGet(req));
    }
    if(url.pathname==="/mcp"){
      if(env.STARFALL_MODE==="entry")return json({error:"entry-only"},403);
      return runWithVault(createDurableObjectVault(ownerStub(env)),()=>
        req.method==="OPTIONS"?mcpServerGet(req):req.method==="POST"?mcpServerPost(req):mcpServerGet(req));
    }
    if(url.pathname.startsWith("/api/oauth/")){
      return runWithVault(createDurableObjectVault(ownerStub(env)),()=>
        req.method==="OPTIONS"?oauthOptions(req):req.method==="POST"?oauthPost(req):oauthGet(req));
    }
    if(url.pathname.startsWith("/api/"))return api(req,env);
    const res=await env.ASSETS.fetch(req);
    if(res.status!==404){
      // Hashed build assets never change: cache forever, repeat visits
      // cost zero requests. Shell stays fresh so updates land fast.
      if(url.pathname.startsWith("/assets/")){
        const h=new Headers(res.headers); h.set("Cache-Control","public, max-age=31536000, immutable");
        return new Response(res.body,{status:res.status,headers:h});
      }
      return res;
    }
    if(req.method!=="GET"&&req.method!=="HEAD")return json({error:"not found"},404);
    // SPA shell fallback for hash/deep links. Never reuse req here:
    // ASSETS.fetch(req) above already consumed its body stream, so
    // new Request(url,req) throws "ReadableStream is disturbed" and
    // the visitor gets a plain 500 (STARFALL-3) whenever a GET/HEAD
    // arrives carrying a body. The shell needs method+headers only.
    return env.ASSETS.fetch(new Request(new URL("/index.html",url),{method:req.method,headers:req.headers}));
  },
  async scheduled(event:ScheduledEvent,env:Env,ctx:ExecutionContext):Promise<void>{
    if(env.STARFALL_MODE==="entry")return; // entry runs no user cron
    bindEnv(env);
    const secret=String(env.CRON_SECRET??"");
    const daily=event.cron==="0 3 * * *";
    const path=daily?"/api/cron":"/api/cron/run";
    const stub=ownerStub(env);
    ctx.waitUntil((async()=>{
      const started=Date.now();
      const slug=daily?"starfall-cron-daily":"starfall-cron-5m";
      let ok=true;
      const res=await api(new Request(`https://starfall.internal${path}`,{method:"POST",headers:{Authorization:`Bearer ${secret}`}}),env)
        .catch(async e=>{ok=false;await captureException(env,e,{route:"/api/cron",method:"POST",cron:event.cron});return null});
      if(res&&res.status>=500){ok=false;await captureHttpError(env,{route:"/api/cron",method:"POST",status:res.status})}
      // Cron check-in: Sentry alerts on a missed run too, the one
      // failure mode error events alone can never see.
      await captureCheckIn(env,{slug,schedule:event.cron,status:ok?"ok":"error",durationMs:Date.now()-started});
      // Arm DO alarm at the executor's next wake (heartbeat ceiling)
      // as missed-tick insurance; the alarm then self-re-arms.
      const wakeAt=Number((await res?.clone().json().catch(()=>null))?.nextWakeAt??0);
      const at=wakeAt>Date.now()?clampWake(wakeAt,Date.now()):Date.now()+HEARTBEAT_MS;
      await stub.fetch(`https://owner/arm?at=${at}`).catch(()=>undefined);
    })());
  },
};
