// Hosted home (Shifat 2027-01-01): Cloudflare login for all, tenant
// Durable Object in OUR deployment, self-host optional later. Login
// scope is account-settings.read only — no Workers scope, no
// workers.dev subdomain, no email-verify wall for hosted users.
import type { SessionUser } from "./_auth.js";

/** Fail closed: hosted tenants exist only where explicitly enabled
 * (owner worker var), never on entry or provisioned self-host homes. */
export function hostedEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.STARFALL_HOSTED_ENABLED === "1" && env.STARFALL_MODE !== "entry";
}
/** Invite cap: allowlist env, when set, is the whole guest list. */
export function hostedAllowed(email: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const list = (env.STARFALL_HOSTED_ALLOWLIST ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes(email.trim().toLowerCase());
}
/** Tenant DO name keyed by Cloudflare account id: each hosted user
 * gets own vault object; owner/everyone else keep owner object. */
export function tenantNameFor(user: Pick<SessionUser, "accountId" | "provider" | "hosted" | "sub"> | null | undefined): string {
  if (user?.provider === "google" && user.hosted && user.sub) return `hosted:google:${user.sub}`;
  return user?.provider === "cloudflare" && user.hosted && user.accountId ? `hosted:cf:${user.accountId}` : "owner";
}
export const HOSTED_CAP_MESSAGE = "Hosted Starfall gives hosting, storage and sign-in only — no AI credits. Add your own free Gemini key for AI; connectors, schedules and cloud runs need your own Cloudflare (Settings).";
