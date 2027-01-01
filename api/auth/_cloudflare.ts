// Sign in with Cloudflare — private self-managed OAuth client.
// Authorization Code + PKCE S256, public client (token endpoint auth
// method "none"): NEVER send client_secret — Cloudflare rejects
// client_secret_post for this client with invalid_client (2026-12-22
// connect error; a stale secret env made every fresh sign-in fail).
// This client
// only allows account-settings.read (openid/profile/email/account.read
// return invalid_scope), so request that scope only — even if an old
// CLOUDFLARE_OAUTH_SCOPES secret says otherwise. Identity comes from
// the accounts endpoint (userinfo is tried too, but may be denied
// without openid). Access token is used once, then discarded.
export const CLOUDFLARE_OAUTH_SCOPE = "account-settings.read";
import { cloudflareConfigured, readSession, sessionCookie, sha256Hex, signPayload, verifyPayload } from "../_auth.js";
import { canonicalEntryUrl, isDeploymentOwner } from "../_owner.js";
import { hostedAllowed, hostedEnabled } from "../_hosted.js";
import { resolveCloudflareProfile } from "../_cf-profile.js";
import { PROVISION_SCOPES, provisionOwnStarfall, type Release } from "../_provision.js";
import { createHandoffToken, verifyHandoffToken } from "../_handoff.js";
const b64url=(b:Uint8Array)=>btoa(String.fromCharCode(...b)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
// Only resume known local flows after sign-in (MCP OAuth authorize, Upsy
// connect). Anything else is dropped — never an open redirect.
export function validAuthReturn(value:string|null|undefined):string{
  const v=(value??"").trim();
  if(v.startsWith("/api/oauth/authorize?")||v==="/api/upsy?action=connect") return v.length<=2000?v:"";
  return "";
}
function returnFromCookie(cookie:string):string{
  const raw=cookie.match(/starfall_auth_return=([^;]+)/)?.[1]??"";
  try{return validAuthReturn(decodeURIComponent(raw))}catch{return ""}
}
// Browser-facing sign-in failures are plain pages with a retry that keeps
// the pending flow — never raw JSON (2026-12-22 connect error).
// Expected auth traffic (expired/forged state, spent code) is 400, not
// 502: the Worker reports every 5xx to Sentry, so a 502 here turned
// normal sign-in retries into STARFALL-2 noise (2026-12-25). Only real
// upstream failures (network, Cloudflare 5xx, no token/identity) stay 502.
function plainRetry(ret:string,reason="",status=400):Response{
  const href=ret?`/api/auth/cloudflare?return=${encodeURIComponent(ret)}`:"/api/auth/cloudflare";
  const detail=reason?`<p style="color:#666">Reason: ${reason.replace(/[^a-z0-9_.-]/gi,"")}</p>`:"";
  return new Response(`<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Starfall sign-in</title><body style='font-family:system-ui;padding:2rem;line-height:1.5'><h1>Cloudflare sign-in could not finish</h1><p>Nothing was connected yet. Tap below to try again — your connect request is kept.</p>${detail}<p><a href="${href}">Sign in again</a></p></body>`,
    {status,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}});
}
// Multi-account pick: provision must land in the consenting user's
// own account (email-named), never the pinned entry-owner account;
// plain sign-in prefers the pinned owner account. Single account is
// unambiguous; otherwise first is the documented last resort.
export function pickAccount<T extends {id:string;name?:string}>(accounts:T[],opts:{email:string;pinned:string;provision:boolean}):T|undefined{
  const email=opts.email.trim().toLowerCase();
  const byEmail=email?accounts.find(a=>(a.name??"").toLowerCase().includes(email)):undefined;
  if(opts.provision) return byEmail??(accounts.length===1?accounts[0]:accounts.find(a=>a.id!==opts.pinned)??accounts[0]);
  return accounts.find(a=>a.id===opts.pinned)??byEmail??accounts[0];
}
export async function start(req:Request):Promise<Response>{
  const url=new URL(req.url);
  const ret=validAuthReturn(url.searchParams.get("return"));
  // Already signed in as owner: resume the pending flow directly instead
  // of burning another Cloudflare code round-trip.
  if(ret&&url.searchParams.get("next")!=="provision"){
    const user=await readSession(req);
    if(user&&isDeploymentOwner(user)) return new Response(null,{status:302,headers:{Location:ret,"Cache-Control":"no-store"}});
  }
  if(!cloudflareConfigured()){
    // Provisioned homes have no OAuth client (arbitrary workers.dev
    // callbacks cannot be registered): Sign in there routes to the
    // entry Create/handoff, which re-provisions/updates and hands
    // the session back — never a 503 dead end.
    const entry=canonicalEntryUrl(process.env.STARFALL_ENTRY_URL??"");
    if(entry!==url.origin) return new Response(null,{status:302,headers:{Location:`${entry}/api/auth/cloudflare?next=provision`,"Cache-Control":"no-store"}});
    return plainRetry(ret,"not_configured",503);
  }
  const verifier=b64url(crypto.getRandomValues(new Uint8Array(32)));
  // The pending flow rides inside the signed+encrypted OAuth state,
  // not only in cookies: sign-in often finishes in a different browser
  // context (in-app webview -> system browser) where start cookies do
  // not exist, which stranded MCP connect after Cloudflare sign-in.
  const next=url.searchParams.get("next")==="provision"?"provision":url.searchParams.get("next")==="upsy"?"upsy":"";
  const state=await signPayload({v:verifier,ret:next==="provision"?"":ret,next,n:b64url(crypto.getRandomValues(new Uint8Array(12)))},600_000);
  const challenge=b64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
  const auth=new URL("https://dash.cloudflare.com/oauth2/auth");
  auth.searchParams.set("response_type","code");
  auth.searchParams.set("client_id",process.env.CLOUDFLARE_OAUTH_CLIENT_ID!);
  auth.searchParams.set("redirect_uri",`${url.origin}/api/auth/callback`);
  const provision=next==="provision";
  auth.searchParams.set("scope",provision?PROVISION_SCOPES:CLOUDFLARE_OAUTH_SCOPE);
  auth.searchParams.set("state",state);
  auth.searchParams.set("code_challenge",challenge);
  auth.searchParams.set("code_challenge_method","S256");
  // No login_hint: one link for all, so pre-filling the deployment
  // owner's email would greet every other user with the wrong account.
  const opts="HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600";
  const headers:[string,string][]=[["Location",auth.toString()],["Set-Cookie",`starfall_oauth_state=${state}; ${opts}`],["Set-Cookie",`starfall_oauth_verifier=${verifier}; ${opts}`]];
  if(next==="upsy") headers.push(["Set-Cookie",`starfall_auth_next=upsy; ${opts}`]);
  if(provision) headers.push(["Set-Cookie",`starfall_auth_next=provision; ${opts}`]);
  if(ret&&!provision) headers.push(["Set-Cookie",`starfall_auth_return=${encodeURIComponent(ret)}; ${opts}`]);
  return new Response(null,{status:302,headers:headers as unknown as HeadersInit});
}
export async function callback(req:Request):Promise<Response>{
  const url=new URL(req.url); const code=url.searchParams.get("code")??""; const state=url.searchParams.get("state")??"";
  const cookie=req.headers.get("cookie")??"";
  const want=cookie.match(/starfall_oauth_state=([^;]+)/)?.[1]??"";
  const carried=await verifyPayload<{v:string;ret:string;next:string}>(state);
  const verifier=cookie.match(/starfall_oauth_verifier=([^;]+)/)?.[1]??carried?.v??"";
  const ret=returnFromCookie(cookie)||validAuthReturn(carried?.ret);
  const provisionFlow=cookie.includes("starfall_auth_next=provision")||carried?.next==="provision";
  const upsyFlow=cookie.includes("starfall_auth_next=upsy")||carried?.next==="upsy";
  // Idempotent callback: a refresh / back / double-tap replays a spent
  // one-time code. If the first hit already signed the owner in, resume
  // the pending flow instead of erroring on the replayed code.
  if(!provisionFlow){
    const existing=await readSession(req);
    if(existing&&isDeploymentOwner(existing))
      return new Response(null,{status:302,headers:{Location:ret||"/?signedin=cloudflare","Cache-Control":"no-store"}});
  }
  // State is valid if it matches the start cookie OR carries our own
  // signature (cross-browser-context finish has no start cookie).
  if(!code||!state||(state!==want&&!carried)||!verifier) return plainRetry(ret,!carried?"expired_state":"expired_verifier");
  let tokenRes:Response;
  try{
    tokenRes=await fetch("https://dash.cloudflare.com/oauth2/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",code,redirect_uri:`${url.origin}/api/auth/callback`,client_id:process.env.CLOUDFLARE_OAUTH_CLIENT_ID??"",code_verifier:verifier}),signal:AbortSignal.timeout(10000)});
  }catch{ return plainRetry(ret,"network",502); }
  if(!tokenRes.ok){
    // Surface only Cloudflare's safe OAuth error code for diagnosis;
    // never the body, code, verifier, or secret.
    const body=await tokenRes.json().catch(()=>null) as {error?:unknown}|null;
    const reason=typeof body?.error==="string"?body.error:`http_${tokenRes.status}`;
    return plainRetry(ret,reason,tokenRes.status>=500?502:400);
  }
  const token=await tokenRes.json() as {access_token?:string};
  if(!token.access_token) return plainRetry(ret,"no_token",502);
  const auth={Authorization:`Bearer ${token.access_token}`};
  const [infoRes,accountsRes,userRes]=await Promise.all([
    fetch("https://dash.cloudflare.com/oauth2/userinfo",{headers:auth,signal:AbortSignal.timeout(10000)}).catch(()=>null),
    fetch("https://api.cloudflare.com/client/v4/accounts?per_page=50",{headers:auth,signal:AbortSignal.timeout(10000)}).catch(()=>null),
    fetch("https://api.cloudflare.com/client/v4/user",{headers:auth,signal:AbortSignal.timeout(10000)}).catch(()=>null),
  ]);
  const infoRaw=infoRes?.ok?await infoRes.json() as Record<string,unknown>:{};
  const info=(infoRaw.result&&typeof infoRaw.result==="object"?infoRaw.result:infoRaw) as Record<string,unknown>;
  const accounts=accountsRes?.ok?((await accountsRes.json()) as {result?:{id:string;name?:string}[]}).result??[]:[];
  const pinned=(process.env.STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID??"").trim();
  const infoEmail=String(info.email??"").trim().toLowerCase();
  const account=pickAccount(accounts,{email:infoEmail,pinned,provision:provisionFlow});
  // Account names look like "owner@example.com's Account" — recover the
  // email when userinfo is unavailable without the openid scope.
  const cfUserRaw=userRes?.ok?await userRes.json().catch(()=>null) as {result?:Record<string,unknown>}|null:null;
  const profile=resolveCloudflareProfile({userinfo:info,cfUser:cfUserRaw?.result??{},account});
  const email=profile.email; const name=profile.name;
  const sub=String(info.sub??info.id??account?.id??(email?await sha256Hex(`cloudflare:${email}`):""));
  if(!sub) return plainRetry(ret,"no_identity",502);
  const user={sub,login:email||name||"owner",name,avatar:profile.avatar,email,accountId:account?.id??pinned};
  const clear0="HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0";
  const clearCookies:[string,string][]=[["Set-Cookie",`starfall_oauth_state=; ${clear0}`],["Set-Cookie",`starfall_oauth_verifier=; ${clear0}`],["Set-Cookie",`starfall_auth_next=; ${clear0}`],["Set-Cookie",`starfall_auth_return=; ${clear0}`]];
  if(provisionFlow){
    // Quota split: provision/update THEIR home on THEIR quota with this
    // one-time token, discard it, hand session to their home. Entry
    // stores nothing and sets no session of its own.
    try{
      if(!account?.id) throw new Error("no account");
      const assets=(globalThis as {__STARFALL_ASSETS?:{fetch:(r:Request)=>Promise<Response>}}).__STARFALL_ASSETS;
      const own=(path:string)=>assets?assets.fetch(new Request(`${url.origin}${path}`)):fetch(`${url.origin}${path}`,{signal:AbortSignal.timeout(20000)});
      const manifestRes=await own("/release/manifest.json");
      if(!manifestRes.ok) throw new Error("release manifest missing");
      const manifest=await manifestRes.json() as {version:string;assets:Release["assets"]};
      const workerRes=await own("/release/worker.js");
      if(!workerRes.ok) throw new Error("release worker missing");
      const out=await provisionOwnStarfall({accountId:account.id,email,accessToken:token.access_token,entryUrl:canonicalEntryUrl(url.origin),
        release:{version:manifest.version,assets:manifest.assets,workerJs:await workerRes.blob()},
        loadAsset:async(a)=>{const r=await own(a.path);if(!r.ok)throw new Error(`asset ${a.path} ${r.status}`);return r.blob();}});
      for(let i=0;i<5;i++){ // best-effort readiness: new secret/version live?
        try{const me=await fetch(`${out.url}/api/auth/me`,{signal:AbortSignal.timeout(4000)});
          const body=await me.json().catch(()=>null) as {releaseVersion?:string}|null;
          if(body?.releaseVersion===manifest.version) break;}catch{/* keep waiting briefly */}
        await new Promise(r=>setTimeout(r,1500));
      }
      const handoff=await createHandoffToken(out.handoffSecret,user);
      const warn=out.warnings.length?`&warn=${encodeURIComponent(out.warnings.join(","))}`:"";
      return new Response(null,{status:302,headers:[["Location",`${out.url}/api/auth/handoff?t=${encodeURIComponent(handoff)}${warn}`],...clearCookies] as unknown as HeadersInit});
    }catch(e){
      const detail=String(e).replace(/[^a-zA-Z0-9 _.:()-]/g,"").slice(0,140);
      return new Response(null,{status:302,headers:[["Location",`/?provision=failed&reason=${encodeURIComponent(detail)}`],...clearCookies] as unknown as HeadersInit});
    }
  }
  // Cloudflare login for all: owner gets owner home; anyone else
  // gets a hosted tenant in OUR deployment (login scope only, no
  // Workers access, no subdomain/email-verify wall). Self-host
  // provision stays the optional next=provision path above.
  if(!isDeploymentOwner(user)){
    if(hostedEnabled()&&account?.id&&hostedAllowed(email)){
      const hostedSession=await sessionCookie({...user,provider:"cloudflare",hosted: true});
      return new Response(null,{status:302,headers:[["Location","/?signedin=cloudflare"],["Set-Cookie",hostedSession],...clearCookies] as unknown as HeadersInit});
    }
    if(hostedEnabled()&&account?.id)
      return new Response(null,{status:302,headers:[["Location","/?hosted=invite-only"],...clearCookies] as unknown as HeadersInit});
    return new Response(null,{status:302,headers:[["Location","/api/auth/cloudflare?next=provision"],...clearCookies] as unknown as HeadersInit});
  }
  const session=await sessionCookie(user);
  // Resume the pending MCP authorize (or Upsy connect) that sent the
  // owner to sign in; only fall back to home for a plain sign-in.
  const next=ret||(upsyFlow?"/api/upsy?action=connect":"/?signedin=cloudflare");
  return new Response(null,{status:302,headers:[["Location",next],["Set-Cookie",session],...clearCookies] as unknown as HeadersInit});
}

export async function handoff(req:Request):Promise<Response>{
  const url=new URL(req.url); const secret=(process.env.HANDOFF_SECRET??"").trim();
  const user=secret?await verifyHandoffToken(secret,url.searchParams.get("t")??""):null;
  if(!user){
    // Already signed in here: a stale/replayed link just goes home.
    if(await readSession(req)) return new Response(null,{status:302,headers:{Location:"/?signedin=cloudflare","Cache-Control":"no-store"}});
    // Plain retry page, never raw JSON. A just-provisioned home may
    // not have the new HANDOFF_SECRET live yet (deploy propagation /
    // secret rotation on re-provision), so auto-retry the same link a
    // few times before asking the user to start again at the entry.
    const tries=Math.min(4,Math.max(0,Number(url.searchParams.get("r")??0)||0));
    const entry=canonicalEntryUrl(process.env.STARFALL_ENTRY_URL??"");
    const retry=entry?`${entry}/api/auth/cloudflare?next=provision`:"/api/auth/cloudflare?next=provision";
    const again=new URL(url); again.searchParams.set("r",String(tries+1));
    const refresh=tries<4?`<meta http-equiv="refresh" content="2;url=${again.pathname}${again.search}">`:"";
    const note=tries<4?"Finishing your sign-in…":"This sign-in link expired. Tap below to create/open your Starfall again.";
    return new Response(`<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'>${refresh}<title>Starfall sign-in</title><body style='font-family:system-ui;padding:2rem;line-height:1.5'><h1>Starfall sign-in</h1><p>${note}</p><p><a href="${retry}">Create my Starfall</a></p><p><a href="/">Open my Starfall</a></p></body>`,
      {status:400,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
  }
  try{
    const {get,put,storeConfigured}=await import("../_store.js");
    if(storeConfigured()&&!(await get(`handoff/${user.nonce}`)))
      await put(`handoff/${user.nonce}`,String(Date.now())); // first-use record only; replay stays idempotent
  }catch{/* record is best-effort; token still expires in 15 min */}
  const session=await sessionCookie({sub:user.sub,login:user.login,name:user.name,avatar:user.avatar,email:user.email,accountId:user.accountId});
  const warn=(url.searchParams.get("warn")??"").replace(/[^a-z,]/g,"");
  if(warn){ // partial setup, said plainly — home works, retry Create later
    const entry=canonicalEntryUrl(process.env.STARFALL_ENTRY_URL??"");
    const what=warn.includes("cron")?"Background schedules could not be set yet, so reminders may not run on time. ":"";
    return new Response(`<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Your Starfall is ready</title><body style='font-family:system-ui;padding:2rem;line-height:1.5'><h1>Your Starfall is ready</h1><p>${what}Tap Create my Starfall again later to finish setup; your home and data stay.</p><p><a href="/">Open my Starfall</a></p><p><a href="${entry}/api/auth/cloudflare?next=provision">Create my Starfall again</a></p></body>`,
      {status:200,headers:{"Content-Type":"text/html; charset=utf-8","Set-Cookie":session,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
  }
  return new Response(null,{status:302,headers:[["Location","/?signedin=cloudflare"],["Set-Cookie",session],["Cache-Control","no-store"],["Referrer-Policy","no-referrer"]] as unknown as HeadersInit});
}
