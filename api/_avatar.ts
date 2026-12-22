// Zero-click avatar: Cloudflare OAuth (account-settings.read) gives no
// photo. Resolve server-side from public sources only, in order:
// 1) provider picture already in session
// 2) GitHub public avatar for the email local-part (github.com/<login>.png
//    redirects to avatars.githubusercontent.com) — no email hash exposed
// 3) Gravatar by SHA-256 of normalized email, probed with d=404
// Empty string = client renders initials. Result cached in-process and
// persisted by the client into encrypted cloud prefs (avatarUrl).
type FetchFn = (url: string, opts?: any) => Promise<any>;
const cache = new Map<string, { url: string; at: number }>();
const TTL = 24 * 60 * 60 * 1000;

export async function gravatarUrl(email: string): Promise<string> {
  const norm = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(norm));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `https://www.gravatar.com/avatar/${hash}?s=128&d=404`;
}

export async function resolveAvatarUrl(
  user: { avatar?: string; email?: string; login?: string },
  fetchFn: FetchFn = fetch as any,
): Promise<string> {
  if (user.avatar) return user.avatar;
  const email = (user.email ?? user.login ?? "").trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "";
  const hit = cache.get(email);
  if (hit && Date.now() - hit.at < TTL) return hit.url;
  let url = "";
  const login = email.split("@")[0].replace(/[^a-z0-9-]/gi, "");
  try {
    if (login) {
      const r = await fetchFn(`https://github.com/${login}.png?size=128`, { redirect: "manual", signal: AbortSignal.timeout(4000) });
      const loc = r.headers?.get?.("location") ?? "";
      if ((r.status === 301 || r.status === 302) && /^https:\/\/avatars\.githubusercontent\.com\//.test(loc)) {
        const u = new URL(loc); u.searchParams.set("s", "128"); url = u.toString();
      }
    }
  } catch { /* fall through */ }
  if (!url) {
    try {
      const g = await gravatarUrl(email);
      const r = await fetchFn(g, { method: "HEAD", signal: AbortSignal.timeout(4000) });
      if (r.status === 200) url = g;
    } catch { /* initials fallback */ }
  }
  cache.set(email, { url, at: Date.now() });
  return url;
}
