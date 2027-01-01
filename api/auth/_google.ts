// Google hosted login: real Google name + Gmail photo.
// Scopes openid email profile only. Token used once, discarded.
import { readSession, sessionCookie, signPayload, verifyPayload } from "../_auth.js";
import { hostedAllowed, hostedEnabled } from "../_hosted.js";
import { isHostedUser } from "../_owner.js";
export function googleConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET);
}
function retry(_reason=""){return new Response(`<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>Starfall sign-in</title><body style='font-family:system-ui;padding:2rem;line-height:1.5'><h1>Google sign-in could not finish</h1><p>Nothing was connected yet.</p><p><a href="/api/auth/google">Sign in again</a></p></body>`,{status:400,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store"}})}
export async function startGoogle(req:Request):Promise<Response>{
  const url=new URL(req.url);
  const existing=await readSession(req);
  if(existing&&isHostedUser(existing)&&existing.provider==="google") return new Response(null,{status:302,headers:{Location:"/?signedin=google"}});
  if(!googleConfigured()||!hostedEnabled()) return retry("not_configured");
  const state=await signPayload({n:Math.random().toString(36).slice(2),provider:"google"},600_000);
  const auth=new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.searchParams.set("response_type","code");
  auth.searchParams.set("client_id",process.env.GOOGLE_OAUTH_CLIENT_ID!);
  auth.searchParams.set("redirect_uri",`${url.origin}/api/auth/google-callback`);
  auth.searchParams.set("scope","openid email profile");
  auth.searchParams.set("state",state);
  auth.searchParams.set("prompt","select_account");
  return new Response(null,{status:302,headers:{Location:auth.toString(),"Cache-Control":"no-store"}});
}
export async function googleCallback(req:Request):Promise<Response>{
  const url=new URL(req.url); const code=url.searchParams.get("code")??""; const state=url.searchParams.get("state")??"";
  const carried=await verifyPayload<{provider:string}>(state);
  if(!code||carried?.provider!=="google"||!googleConfigured()||!hostedEnabled()) return retry();
  let tokenRes:Response;
  try{tokenRes=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",code,redirect_uri:`${url.origin}/api/auth/google-callback`,client_id:process.env.GOOGLE_OAUTH_CLIENT_ID??"",client_secret:process.env.GOOGLE_OAUTH_CLIENT_SECRET??""}),signal:AbortSignal.timeout(10000)});}catch{return retry()}
  if(!tokenRes.ok) return retry();
  const token=await tokenRes.json() as {access_token?:string};
  if(!token.access_token) return retry();
  const infoRes=await fetch("https://openidconnect.googleapis.com/v1/userinfo",{headers:{Authorization:`Bearer ${token.access_token}`},signal:AbortSignal.timeout(10000)}).catch(()=>null);
  if(!infoRes?.ok) return retry();
  const info=await infoRes.json() as {sub?:string;email?:string;email_verified?:boolean;name?:string;picture?:string};
  const email=String(info.email??"").trim().toLowerCase();
  if(!info.sub||!email||info.email_verified===false) return retry();
  if(!hostedAllowed(email)) return new Response(null,{status:302,headers:{Location:"/?hosted=invite-only"}});
  const picture=String(info.picture??"");
  const avatar=/^https:\/\/lh3\.googleusercontent\.com\//.test(picture)?picture.slice(0,500):"";
  const session=await sessionCookie({sub:String(info.sub),login:email,name:String(info.name??"").slice(0,80),avatar,email,provider:"google",hosted:true});
  return new Response(null,{status:302,headers:[["Location","/?signedin=google"],["Set-Cookie",session]] as unknown as HeadersInit});
}
