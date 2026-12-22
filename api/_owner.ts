// Owner-quota isolation for a single-owner Cloudflare home.
import type { SessionUser } from "./_auth.js";

export const OWNER_ONLY_MESSAGE =
  "This Starfall home is private to its owner.";

export function ownerLogin(env: NodeJS.ProcessEnv = process.env): string {
  return (env.STARFALL_OWNER_LOGIN || "shifatmasud").trim().toLowerCase();
}

export function isDeploymentOwner(
  user: Pick<SessionUser, "sub" | "login"> | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!user) return false;
  const ownerId = (env.STARFALL_OWNER_ID ?? "").trim();
  if (ownerId) return String(user.sub) === ownerId;
  return user.login.trim().toLowerCase() === ownerLogin(env);
}

/** Cron profiles carry an owner stamp written at provisioning/sync. */
export function isOwnerProfile(
  profile: { ownerLogin?: string; ownerSub?: string },
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const ownerId = (env.STARFALL_OWNER_ID ?? "").trim();
  if (ownerId) return profile.ownerSub === ownerId;
  return (profile.ownerLogin ?? "").trim().toLowerCase() === ownerLogin(env);
}

export function ownerOnlyResponse(): Response {
  return new Response(JSON.stringify({
    error: OWNER_ONLY_MESSAGE,
    code: "owner-only",
  }), {
    status: 403,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
