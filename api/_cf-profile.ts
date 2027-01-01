// Hosted identity: each Cloudflare user sees their OWN name + avatar.
// Cloudflare OAuth scope account-settings.read gives no photo and often
// no name in userinfo, so resolve server-side in order:
// name: userinfo name/given_name -> CF /user first+last -> account name
// (when it is a real name, not "email's Account") -> prettified email
// local-part (their own email, never another person's identity).
// avatar: provider picture if allowlisted host, else Gravatar by
// SHA-256 of their normalized email, probed d=404. Never guess a
// social slug from email/name — that leaked the owner's avatar.
import { gravatarUrl } from "./_avatar.js";

const clean = (v: unknown) => String(v ?? "").trim().replace(/\s+/g, " ").slice(0, 80);
const emailOf = (v: unknown) => clean(v).toLowerCase();

export function prettifyEmailName(email: string): string {
  const local = emailOf(email).split("@")[0]?.split("+")[0] ?? "";
  const parts = local.split(/[._-]+/).filter((p) => /[a-z]/i.test(p));
  if (!parts.length) return "";
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ").slice(0, 80);
}

export function accountDisplayName(accountName: string, email: string): string {
  const raw = clean(accountName).replace(/['’]s Account$/i, "").trim();
  if (!raw || raw.toLowerCase() === emailOf(email) || raw.includes("@")) return "";
  return raw;
}

export function resolveCloudflareProfile(input: {
  userinfo?: Record<string, unknown>;
  cfUser?: Record<string, unknown>;
  account?: { id?: string; name?: string } | null;
}): { name: string; email: string; avatar: string } {
  const info = input.userinfo ?? {};
  const cf = input.cfUser ?? {};
  const accountEmail = (input.account?.name ?? "").match(/[\w.+-]+@[\w-]+\.[\w.-]+/)?.[0] ?? "";
  const email = emailOf(info.email ?? cf.email ?? accountEmail);
  const cfName = clean([clean(cf.first_name), clean(cf.last_name)].filter(Boolean).join(" "));
  const name =
    clean(info.name ?? info.given_name) ||
    cfName ||
    accountDisplayName(input.account?.name ?? "", email) ||
    prettifyEmailName(email);
  const picture = clean(info.picture ?? cf.avatar ?? cf.picture);
  const avatar = /^https:\/\/(lh3\.googleusercontent\.com|avatars\.githubusercontent\.com|www\.gravatar\.com|secure\.gravatar\.com)\//.test(picture)
    ? picture.slice(0, 500)
    : "";
  return { name, email, avatar };
}

/** Name for an existing hosted session (stored before profile resolve). */
export function hostedDisplayName(user: { name?: string; email?: string; login?: string }): string {
  const stored = clean(user.name);
  const email = emailOf(user.email ?? user.login ?? "");
  if (stored && stored.toLowerCase() !== email) return stored;
  return prettifyEmailName(email);
}

const cache = new Map<string, { url: string; at: number }>();
/** Hosted avatar: stored provider picture, else their Gravatar. */
export async function resolveHostedAvatarUrl(
  user: { avatar?: string; email?: string; login?: string },
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  if (user.avatar) return user.avatar;
  const email = emailOf(user.email ?? user.login ?? "");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "";
  const hit = cache.get(email);
  if (hit && Date.now() - hit.at < (hit.url ? 86_400_000 : 3_600_000)) return hit.url;
  let url = "";
  try {
    const g = await gravatarUrl(email);
    const r = await fetchFn(g, { method: "HEAD", signal: AbortSignal.timeout(4000) });
    if (r.status === 200) url = g;
  } catch { /* initials fallback */ }
  cache.set(email, { url, at: Date.now() });
  return url;
}
