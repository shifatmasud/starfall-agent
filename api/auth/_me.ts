import { cloudflareConfigured, maybeRenewSession, readSession } from "../_auth.js";
import { ensureAccount } from "../_account.js";
import { canonicalEntryUrl, isDeploymentOwner, isHostedUser, ownerDisplayName, starfallMode } from "../_owner.js";
import { hostedEnabled } from "../_hosted.js";
import { googleConfigured } from "./_google.js";
import { storeConfigured } from "../_store.js";
import { resolveAvatarUrl } from "../_avatar.js";
import { hostedDisplayName, resolveHostedAvatarUrl } from "../_cf-profile.js";
async function handler(req:Request):Promise<Response>{
  const mode=starfallMode(); const sessionUser=mode==="entry"?null:await readSession(req); const owner=isDeploymentOwner(sessionUser); const hosted=isHostedUser(sessionUser); const user=owner||hosted?sessionUser:null;
  let account:unknown=null;
  if(user&&(owner||hosted)&&storeConfigured()){
    try{const{account:data,created}=await ensureAccount(user.sub,user.login);account={provisioned:true,created,defaults:{memory:true,scheduling24:true,quietHours:"21:30-06:30"},settings:data.settings}}
    catch{account={provisioned:false}}
  }
  const headers:[string,string][]=[["Content-Type","application/json"],["Cache-Control","no-store"]];
  const renewed=user?await maybeRenewSession(user):null; if(renewed)headers.push(["Set-Cookie",renewed]);
  return new Response(JSON.stringify({configured:cloudflareConfigured(),hostedConfigured:hostedEnabled(),googleConfigured:googleConfigured()&&hostedEnabled(),provider:user?.provider??"cloudflare",hosted,mode,entryUrl:canonicalEntryUrl(process.env.STARFALL_ENTRY_URL??""),releaseVersion:(process.env.STARFALL_RELEASE_VERSION??"").trim(),user:user?{login:user.login,name:owner?(user.name||ownerDisplayName(user)):(user.provider==="google"&&user.name?user.name:hostedDisplayName(user)),avatar:user.provider==="google"&&user.avatar?user.avatar:owner?await resolveAvatarUrl({...user,name:user.name||ownerDisplayName(user),githubLogin:(process.env.STARFALL_OWNER_GITHUB_LOGIN??'').trim()}):await resolveHostedAvatarUrl(user),email:user.email}:null,owner,deployOwn:"",defaults:{memory:true,scheduling24:true,quietHours:"21:30-06:30"},account}),{headers:headers as unknown as HeadersInit});
}
export const GET=handler;
