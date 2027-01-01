// Zero-click avatar: Cloudflare OAuth (account-settings.read) gives no
// photo. Resolve server-side from public sources only, in order:
// 1) provider picture already in session
// 2) explicit owner GitHub login (STARFALL_OWNER_GITHUB_LOGIN, owner only)
// 3) GitHub public avatar for candidate logins: email local-part, then
//    display-name slug (Cloudflare email often differs from GitHub login,
//    so local-part alone misses and the UI fell back to initials)
// 4) Gravatar by SHA-256 of normalized email, probed with d=404
// Empty string = client renders initials (client also tries the same
// GitHub candidates directly as <img> before initials). Result cached
// in-process; negative results cached briefly so fixes propagate fast.
type FetchFn = (url: string, opts?: any) => Promise<any>;
const cache = new Map<string, { url: string; at: number }>();
const TTL = 24 * 60 * 60 * 1000;
const NEG_TTL = 60 * 60 * 1000;

export async function gravatarUrl(email: string): Promise<string> {
  const norm = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(norm));
  const hash = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `https://www.gravatar.com/avatar/${hash}?s=256&d=404`;
}

export function avatarLoginCandidates(user: { email?: string; login?: string; name?: string; githubLogin?: string }): string[] {
  const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/^-+|-+$/g, "");
  const email = (user.email ?? user.login ?? "").trim().toLowerCase();
  const out: string[] = [];
  const push = (s: string) => { const v = clean(s); if (v.length >= 2 && !out.includes(v)) out.push(v); };
  if (user.githubLogin) push(user.githubLogin);
  if (email.includes("@")) push(email.split("@")[0].replace(/[._+]/g, ""));
  const name = (user.name ?? "").trim().toLowerCase();
  if (name) {
    push(name.replace(/[^a-z0-9]/g, ""));
    const parts = name.split(/[^a-z0-9]+/).filter(Boolean);
    if (parts.length > 1) push(parts.join("-"));
  }
  return out.slice(0, 4);
}

async function probeGithub(login: string, fetchFn: FetchFn): Promise<string> {
  // Workers-safe: follow the redirect and inspect the final URL.
  // (redirect:"manual" yields an opaque response in spec runtimes —
  // status 0, no Location header — so the old probe could silently miss.)
  try {
    const r = await fetchFn(`https://github.com/${login}.png?size=256`, { redirect: "follow", signal: AbortSignal.timeout(4000) });
    const finalUrl = String(r.url ?? "");
    const loc = r.headers?.get?.("location") ?? "";
    const target = /^https:\/\/avatars\.githubusercontent\.com\//.test(finalUrl) ? finalUrl
      : ((r.status === 301 || r.status === 302) && /^https:\/\/avatars\.githubusercontent\.com\//.test(loc)) ? loc : "";
    try { await r.body?.cancel?.(); } catch { /* ignore */ }
    if (target && (r.ok || r.status === 301 || r.status === 302)) {
      const u = new URL(target); u.searchParams.set("s", "256"); return u.toString();
    }
  } catch { /* try API */ }
  try {
    const r = await fetchFn(`https://api.github.com/users/${login}`, { headers: { accept: "application/vnd.github+json", "user-agent": "starfall-avatar" }, signal: AbortSignal.timeout(4000) });
    if (r.ok) {
      const j = await r.json().catch(() => null) as { avatar_url?: string } | null;
      if (j?.avatar_url && /^https:\/\/avatars\.githubusercontent\.com\//.test(j.avatar_url)) {
        const u = new URL(j.avatar_url); u.searchParams.set("s", "256"); return u.toString();
      }
    }
  } catch { /* fall through */ }
  return "";
}

export async function resolveAvatarUrl(
  user: { avatar?: string; email?: string; login?: string; name?: string; githubLogin?: string },
  fetchFn: FetchFn = fetch as any,
): Promise<string> {
  // A Gravatar identicon is a placeholder, not a real photo: never let
  // it shadow the owner's GitHub avatar (hosted-profile regression).
  const placeholder = /gravatar\.com\/avatar\//.test(user.avatar ?? "") && /[?&]d=identicon/.test(user.avatar ?? "");
  if (user.avatar && !placeholder) return user.avatar;
  const email = (user.email ?? user.login ?? "").trim().toLowerCase();
  const candidates = avatarLoginCandidates(user);
  if (!candidates.length && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "";
  const key = `${email}|${candidates.join(",")}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < (hit.url ? TTL : NEG_TTL)) return hit.url;
  let url = "";
  for (const login of candidates) {
    url = await probeGithub(login, fetchFn);
    if (url) break;
  }
  if (!url && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    try {
      const g = await gravatarUrl(email);
      const r = await fetchFn(g, { method: "HEAD", signal: AbortSignal.timeout(4000) });
      if (r.status === 200) url = g;
    } catch { /* initials fallback */ }
  }
  if (!url && placeholder) url = user.avatar ?? "";
  cache.set(key, { url, at: Date.now() });
  return url;
}
