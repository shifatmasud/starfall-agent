// Quota split (2026-12-22): hosted site is entry only; each user's
// Starfall runs on THEIR Cloudflare quota. STARFALL_MODE=entry on the
// hosted site (provisioning only, no user data), =owner (default) on
// each person's own deployment, pinned to their account id/email.
export function starfallMode(env: NodeJS.ProcessEnv = process.env): "entry" | "owner" {
  return env.STARFALL_MODE === "entry" ? "entry" : "owner";
}
import type { SessionUser } from "./_auth.js";
export const DEPLOY_OWN_URL = "";
export const OWNER_ONLY_MESSAGE = "This Starfall is private. Sign in with the owner Cloudflare account.";
export function ownerLogin(env: NodeJS.ProcessEnv = process.env): string {
  return (env.STARFALL_OWNER_EMAIL || env.STARFALL_OWNER_LOGIN || "").trim().toLowerCase();
}
export function isHostedUser(user: Pick<SessionUser,"provider"|"hosted">|null|undefined): boolean { return (user?.provider === "cloudflare" || user?.provider === "google") && user.hosted === true; }
export function isDeploymentOwner(user: Pick<SessionUser,"sub"|"login"|"email"|"accountId"|"provider"|"hosted">|null|undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!user || isHostedUser(user)) return false;
  const accountId=(env.STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID??"").trim();
  if (accountId) return user.accountId===accountId;
  const owner=ownerLogin(env);
  if (owner) return (user.email??user.login).trim().toLowerCase()===owner;
  // Private OAuth client = account members only; with no pin set the
  // first/only member is owner. Deploy docs tell parent to pin both.
  return true;
}
export function isOwnerProfile(profile:{ownerLogin?:string;ownerSub?:string;ownerAccountId?:string}, env: NodeJS.ProcessEnv = process.env): boolean {
  const accountId=(env.STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID??"").trim();
  if(accountId) return profile.ownerAccountId===accountId;
  const owner=ownerLogin(env);
  return !owner || (profile.ownerLogin??"").trim().toLowerCase()===owner;
}
export function ownerOnlyResponse(): Response {
  return new Response(JSON.stringify({error:OWNER_ONLY_MESSAGE,code:"owner-only"}),{status:403,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
}

export function ownerDisplayName(user: Pick<SessionUser,"email"|"login">|null|undefined, env: NodeJS.ProcessEnv = process.env): string {
  const configured=(env.STARFALL_OWNER_NAME??"").trim(); if(configured) return configured;
  const email=(user?.email??user?.login??"").trim().toLowerCase();
  // Cloudflare account-settings.read gives no profile name; owner-only
  // greeting fallback for Shifat's private deployment.
  return email==="shifatmasud@gmail.com" ? "Shifat Masud" : "";
}

/** One link for all: the public door is starfall.page. The legacy
 * start.* door canonicalizes to it wherever an entry URL is handed
 * out (update button, handoff retry, newly provisioned homes). */
export function canonicalEntryUrl(value: string): string {
  const v = value.trim().replace(/\/$/, "");
  return !v || v === "https://start.starfall.page" ? "https://starfall.page" : v;
}
