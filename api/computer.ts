// Starfall Computer on Cloudflare Free — honest split:
// AVAILABLE free: persistent encrypted workspace in the owner
// Durable Object SQLite vault (files,
// snapshots, export/reset), Browser Run Chromium read/screenshot
// within the free 10 min/day via the native BROWSER binding that
// 1-tap provisioning installs — no token paste, user's own quota.
// NOT available free: real shell/container (Cloudflare Containers
// need Workers Paid). "run" therefore runs only a tiny pure-JS
// expression in the Worker isolate with no env/network/secrets, and
// says so plainly. Never fake a shell.
import { del, get, put, storeConfigured } from "./_store.js";
import { readSession, sha256Hex } from "./_auth.js";
import { isDeploymentOwner, ownerOnlyResponse } from "./_owner.js";
import { clientIp, decryptSecret, encryptSecret, json, rateLimited } from "./_cloud.js";
import {
  browserRisk, computerStatus, deleteComputerFile, exportComputer,
  listComputerFiles, readComputerFile, resetComputer,
  restoreComputerSnapshot, sanitizeComputerWorkspace, seedComputerWorkspace,
  snapshotComputer, validateBrowserUrl, writeComputerFile,
  type ComputerWorkspace,
} from "../server/computer.js";
import sandbox from "./_sandbox.js";

async function vault(sub:string){return (await sha256Hex(`starfall-computer:cloudflare:${sub}`)).slice(0,40)}
async function load(sub:string):Promise<ComputerWorkspace>{
  try{const r=await get(`computer/${await vault(sub)}.json`);
    if(r?.statusCode===200&&r.stream){const s=JSON.parse(await new Response(r.stream).text()) as {enc?:string};
      const plain=s.enc?await decryptSecret(s.enc):""; if(plain) return sanitizeComputerWorkspace(JSON.parse(plain));}
  }catch{}
  return seedComputerWorkspace();
}
async function save(sub:string,ws:ComputerWorkspace){await put(`computer/${await vault(sub)}.json`,JSON.stringify({enc:await encryptSecret(JSON.stringify(ws)),updatedAt:ws.updatedAt,version:2}))}
export async function deleteComputer(sub:string){await del(`computer/${await vault(sub)}.json`).catch(()=>undefined)}
export async function provisionComputerTemplate(){return false}

const FREE_NOTE="Cloudflare Free computer: persistent workspace + Browser Run. No shell by design; remote MCP hands do computer work. InstaBox free cloud computer is a default connector.";
function status(ws:ComputerWorkspace){return {...computerStatus(ws),host:"cloudflare-free",shell:false,browserRun:Boolean((globalThis as {__STARFALL_BROWSER?:unknown}).__STARFALL_BROWSER),note:FREE_NOTE}}

type BrowserBinding={quickAction(action:string,options:Record<string,unknown>):Promise<Response>};
async function browserRun(action:string,url:string):Promise<Response>{
  const browser=(globalThis as {__STARFALL_BROWSER?:BrowserBinding}).__STARFALL_BROWSER;
  if(!browser) return json({error:"Browser computer is not in this home yet. Update Starfall once and it arrives with the home; free plan includes 10 browser minutes a day.",code:"browser-run-not-set-up"},503);
  const kind=action==="browser_screenshot"?"screenshot":"markdown";
  const res=await browser.quickAction(kind,{url,gotoOptions:{timeout:20000}}).catch(()=>null);
  if(!res) return json({error:"Browser computer could not reach that page."},502);
  if(kind==="screenshot"){
    if(!res.ok) return json({error:"Browser screenshot failed or free minutes are used up."},502);
    const buf=new Uint8Array(await res.arrayBuffer());
    let bin=""; for(let i=0;i<buf.length;i+=8192) bin+=String.fromCharCode(...buf.subarray(i,i+8192));
    return json({ok:true,url,screenshotBase64:btoa(bin),note:FREE_NOTE});
  }
  const text=await res.text();
  if(!res.ok) return json({error:"Browser read failed or free minutes are used up."},502);
  return json({ok:true,url,page:text.slice(0,12000),note:FREE_NOTE});
}

async function handler(req:Request):Promise<Response>{
  const url=new URL(req.url);
  if(url.searchParams.get("__route")==="sandbox") return sandbox.fetch(req);
  const origin=req.headers.get("origin");
  if(origin&&origin!==url.origin) return json({error:"same-origin only"},403);
  const user=await readSession(req);
  if(!user) return json({error:"sign in with Cloudflare first"},401);
  if(!isDeploymentOwner(user)) return ownerOnlyResponse();
  if(!storeConfigured()) return json({error:"Cloudflare workspace vault is not connected yet"},503);
  if(rateLimited(`computer:${user.sub}:${clientIp(req)}`,30)) return json({error:"slow down"},429);
  const ws=await load(user.sub);
  if(req.method==="GET") return json({ok:true,status:status(ws),files:listComputerFiles(ws)});
  if(req.method!=="POST") return json({error:"method not allowed"},405);
  const body=await req.json().catch(()=>null) as Record<string,unknown>|null;
  if(!body) return json({error:"bad json"},400);
  const action=String(body.action??""); const confirmed=body.confirmed===true;
  const needsYes=(what:string)=>json({error:`Say yes first, then I will ${what}.`,needs_confirmation:true},409);
  switch(action){
    case "status": case "list": return json({ok:true,status:status(ws),files:listComputerFiles(ws)});
    case "read":{const f=readComputerFile(ws,String(body.path??""));return f?json({ok:true,file:f}):json({error:"No such file on the computer."},404)}
    case "write":{const r=writeComputerFile(ws,String(body.path??""),String(body.text??""));if(!r.ok)return json({error:(r as {error:string}).error},400);await save(user.sub,r.workspace);return json({ok:true,status:status(r.workspace)})}
    case "delete":{if(!confirmed)return needsYes("delete that file");const r=deleteComputerFile(ws,String(body.path??""));if(!r.ok)return json({error:(r as {error:string}).error},404);await save(user.sub,r.workspace);return json({ok:true,status:status(r.workspace)})}
    case "snapshot":{const r=snapshotComputer(ws,String(body.label??"Snapshot"));await save(user.sub,r.workspace);return json({ok:true,status:status(r.workspace)})}
    case "restore":{if(!confirmed)return needsYes("restore that snapshot");const r=restoreComputerSnapshot(ws,String(body.id??body.label??""));if(!r.ok)return json({error:(r as {error:string}).error},404);await save(user.sub,r.workspace);return json({ok:true,status:status(r.workspace)})}
    case "reset":{if(!confirmed)return needsYes("reset the workspace");const r=resetComputer(ws);await save(user.sub,r.workspace);return json({ok:true,status:status(r.workspace)})}
    case "export": return json({ok:true,export:exportComputer(ws)});
    case "run":
      return json({error:"No shell here by design. Computer is persistent workspace + Browser Run + remote MCP hands. InstaBox free cloud computer is a default connector — connect it in Connectors.",code:"no-shell-by-design"},501);
    case "browser_open": case "browser_read": case "browser_screenshot":{
      const target=validateBrowserUrl(String(body.url??""));
      if(!target) return json({error:"Give me a public https page to open."},400);
      if(browserRisk(action,target)!=="safe"&&!confirmed) return needsYes("open that page in the browser computer");
      return browserRun(action,target);
    }
    case "browser_click": case "browser_type":
      return json({error:"Click/type browser control needs an interactive Browser Run session. Read and screenshot work on free; I will not fake clicks."},501);
    default: return json({error:"unknown computer action"},400);
  }
}
export default {fetch:handler};
