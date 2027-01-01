// GitHub OAuth session helpers — httpOnly signed cookie, no token storage.
// The GitHub access token is used once in the callback to read the user,
// then discarded. Session payload: GitHub id/login/name/avatar + expiry,
// HMAC-signed with AUTH_SECRET (or the OAuth client secret as fallback).
export interface SessionUser { sub: string; login: string; name: string; avatar: string; exp: number; email?: string; accountId?: string; provider?: "cloudflare" | "google"; hosted?: boolean }

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const unb64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Server secret: explicit AUTH_SECRET, else derived from the
 * project's own Blob token / GitHub client secret so a one-click
 * deploy needs no invented secret. All live only in that project's
 * env; rotating them rotates sessions/vault keys (documented). */
export function serverSecret(): string | null {
  return process.env.AUTH_SECRET || process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET || null;
}
function secret(): string | null { return serverSecret(); }

export function cloudflareConfigured(): boolean {
  return Boolean(process.env.CLOUDFLARE_OAUTH_CLIENT_ID); // PKCE public client: no secret needed
}
export const githubConfigured = cloudflareConfigured;

let cachedKey: { secret: string; key: CryptoKey } | null = null;
async function sign(payload: string): Promise<string> {
  const s = secret() ?? "";
  if (!cachedKey || cachedKey.secret !== s) {
    cachedKey = { secret: s, key: await crypto.subtle.importKey(
      "raw", new TextEncoder().encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    ) };
  }
  const key = cachedKey.key;
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return b64url(new Uint8Array(sig));
}

// One-tap connect: the owner session is what makes MCP authorize an
// instant redirect instead of a Cloudflare sign-in detour, so it lives
// 180 days and renews slidingly (below) long before it can expire.
export const SESSION_DAYS = 180;
export async function sessionCookie(user: Omit<SessionUser, "exp">): Promise<string> {
  const payload: SessionUser = { ...user, exp: Date.now() + SESSION_DAYS * 86_400_000 };
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const value = `${body}.${await sign(body)}`;
  return `starfall_session=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_DAYS * 86400}`;
}
/** Sliding renewal: once a session is past half its life, any touch
 * (auth/me, MCP authorize) quietly re-issues it for another full term,
 * so an active owner never meets a sign-in wall mid-connect. */
export async function maybeRenewSession(user: SessionUser | null): Promise<string | null> {
  if (!user || user.exp - Date.now() > (SESSION_DAYS / 2) * 86_400_000) return null;
  const { exp: _exp, ...rest } = user;
  return sessionCookie(rest);
}

export const clearSessionCookie =
  "starfall_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";

export async function readSession(req: Request): Promise<SessionUser | null> {
  if (!secret()) return null;
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(/starfall_session=([^;]+)/);
  if (!match) return null;
  const [body, sig] = match[1].split(".");
  if (!body || !sig || (await sign(body)) !== sig) return null;
  try {
    const user = JSON.parse(new TextDecoder().decode(unb64url(body))) as SessionUser;
    return user.exp > Date.now() ? user : null;
  } catch { return null; }
}

/** Signed, expiring payload token (HMAC, server secret). Carries a
 * pending flow through redirects that may land in a DIFFERENT browser
 * context than the one that started it (in-app webview → system
 * browser during Cloudflare sign-in), where cookies set at the start
 * simply do not exist. Not encryption: never put secrets in it. */
let cachedAes: { secret: string; key: CryptoKey } | null = null;
async function aesKey(): Promise<CryptoKey> {
  const s = secret() ?? "";
  if (!cachedAes || cachedAes.secret !== s) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`starfall-payload:${s}`));
    cachedAes = { secret: s, key: await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]) };
  }
  return cachedAes.key;
}
export async function signPayload(payload: Record<string, unknown>, ttlMs: number): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await aesKey(),
    new TextEncoder().encode(JSON.stringify({ ...payload, exp: Date.now() + ttlMs })));
  const body = `${b64url(iv)}.${b64url(new Uint8Array(ct))}`;
  return `${body}.${await sign(body)}`;
}
export async function verifyPayload<T extends Record<string, unknown>>(token: string): Promise<T | null> {
  if (!secret() || !token) return null;
  const [iv, ct, sig] = token.split(".");
  if (!iv || !ct || !sig || (await sign(`${iv}.${ct}`)) !== sig) return null;
  try {
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64url(iv) }, await aesKey(), unb64url(ct));
    const obj = JSON.parse(new TextDecoder().decode(plain)) as T & { exp: number };
    return obj.exp > Date.now() ? obj : null;
  } catch { return null; }
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
