// Signed-in account profile (GitHub OAuth identity) — shared by the
// server-side Upsy, Gemini key, connector proxy and Decision endpoints.
// Everything backend lives here: memory, schedules, chat thread,
// connectors and the Gemini key, per Cloudflare account, on Vercel.
import { readProfile, type CloudProfile } from "./_cloud.js";
import { readSession, sha256Hex } from "./_auth.js";
import { ensureAccount } from "./_account.js";
import { isDeploymentOwner } from "./_owner.js";

export async function profileFor(
  req: Request,
): Promise<{ vault: string; profile: CloudProfile; sub: string; login: string } | null> {
  const user = await readSession(req);
  // Owner-quota isolation: non-owners never provision or use this
  // deployment's Blob/function quota (see api/_owner.ts).
  if (!user || !isDeploymentOwner(user)) return null;
  const vault = (await sha256Hex(`starfall-vault:github:${user.sub}`)).slice(0, 40);
  const authHash = await sha256Hex(await sha256Hex(`starfall-auth:github:${user.sub}`));
  let profile = await readProfile(vault);
  if (!profile) {
    await ensureAccount(user.sub, user.login);
    profile = await readProfile(vault);
  }
  if (!profile || profile.authHash !== authHash) return null;
  return { vault, profile, sub: user.sub, login: user.login };
}
