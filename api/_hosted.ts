// Hybrid hosted home (Shifat 2027-01-01): Google identity, hosted
// tenant Durable Object, own-Cloudflare optional later. Fail closed:
// Google door exists only when client + explicit enable are set.
import type { SessionUser } from "./_auth.js";

export function googleConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.GOOGLE_OAUTH_CLIENT_ID?.trim()
    && env.GOOGLE_OAUTH_CLIENT_SECRET?.trim()
    && env.STARFALL_HOSTED_ENABLED === "1"
    && env.STARFALL_MODE !== "entry");
}
/** Invite cap: allowlist env, when set, is the whole guest list. */
export function hostedAllowed(email: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const list = (env.STARFALL_HOSTED_ALLOWLIST ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes(email.trim().toLowerCase());
}
/** Tenant DO name: hosted Google user gets own vault object; owner
 * and everyone else keep the existing owner object untouched. */
export function tenantNameFor(user: Pick<SessionUser, "sub" | "provider" | "hosted"> | null | undefined): string {
  return user?.provider === "google" && user.hosted && user.sub ? `hosted:${user.sub}` : "owner";
}
export const HOSTED_CAP_MESSAGE = "Hosted Starfall gives hosting, storage and sign-in only — no AI credits. Add your own free Gemini key for AI; connectors, schedules and cloud runs need your own Cloudflare (Settings).";
