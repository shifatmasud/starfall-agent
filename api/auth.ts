// Cloudflare OAuth only. No GitHub login, no broker.
import { start, callback, handoff } from "./auth/_cloudflare.js";
import { startGoogle, googleCallback } from "./auth/_google.js";
import { GET as me } from "./auth/_me.js";
import { GET as logoutGet, POST as logoutPost } from "./auth/_logout.js";
async function handler(req:Request):Promise<Response>{
  const route=new URL(req.url).searchParams.get("__route");
  if(route==="cloudflare"||route==="github") return req.method==="GET"?start(req):methodNotAllowed();
  if(route==="google") return req.method==="GET"?startGoogle(req):methodNotAllowed();
  if(route==="google-callback") return req.method==="GET"?googleCallback(req):methodNotAllowed();
  if(route==="callback") return req.method==="GET"?callback(req):methodNotAllowed();
  if(route==="handoff") return req.method==="GET"?handoff(req):methodNotAllowed();
  if(route==="me") return req.method==="GET"?me(req):methodNotAllowed();
  if(route==="logout") return req.method==="POST"?logoutPost():logoutGet();
  return new Response(JSON.stringify({error:"not found"}),{status:404,headers:{"Content-Type":"application/json"}});
}
function methodNotAllowed(){return new Response(JSON.stringify({error:"method not allowed"}),{status:405,headers:{"Content-Type":"application/json"}})}
export const GET=handler; export const POST=handler;
