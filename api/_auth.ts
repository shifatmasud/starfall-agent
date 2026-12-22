// Session cookie & Cloudflare OAuth helpers — httpOnly HMAC-signed cookies, no token storage.
export interface SessionUser {
  sub: string;
  login: string;
  name: string;
  avatar: string;
  exp: number;
}

export interface CloudflareOAuthState {
  state: string;
  verifier: string;
  returnTo: string;
  exp: number;
}

export const CLOUDFLARE_OAUTH_AUTHORIZE = "https://dash.cloudflare.com/oauth2/auth";
export const CLOUDFLARE_OAUTH_TOKEN = "https://dash.cloudflare.com/oauth2/token";
export const CLOUDFLARE_OAUTH_USERINFO = "https://dash.cloudflare.com/oauth2/userinfo";
export const CLOUDFLARE_API_USER = "https://api.cloudflare.com/client/v4/user";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const unb64url = (text: string) =>
  Uint8Array.from(atob(text.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Server secret for signing session cookies and deriving vault encryption keys. */
export function serverSecret(): string | null {
  return process.env.AUTH_SECRET?.trim() || null;
}

export function cloudflareConfigured(): boolean {
  return Boolean(serverSecret() && process.env.CLOUDFLARE_OAUTH_CLIENT_ID?.trim());
}

export function cloudflareOAuthConfig(origin: string) {
  return {
    clientId: process.env.CLOUDFLARE_OAUTH_CLIENT_ID?.trim() ?? "",
    clientSecret: process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET?.trim() || undefined,
    redirectUri: process.env.CLOUDFLARE_OAUTH_REDIRECT_URI?.trim() || `${origin}/api/auth/callback`,
    scopes: process.env.CLOUDFLARE_OAUTH_SCOPES?.trim() || "openid user-details.read",
  };
}

/** Allow only relative same-origin return paths to prevent open redirects. */
export function safeReturnTo(raw: string | null | undefined): string {
  const value = (raw ?? "").trim();
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return "/";
  }
  return value;
}

async function sign(payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(serverSecret() ?? ""), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return b64url(new Uint8Array(sig));
}

async function packSigned<T>(data: T): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(data)));
  return `${body}.${await sign(body)}`;
}

async function unpackSigned<T>(raw: string | undefined): Promise<T | null> {
  if (!raw || !serverSecret()) return null;
  const [body, sig] = raw.split(".");
  if (!body || !sig || (await sign(body)) !== sig) return null;
  try {
    return JSON.parse(new TextDecoder().decode(unb64url(body))) as T;
  } catch {
    return null;
  }
}

function readCookie(req: Request, name: string): string | undefined {
  const cookie = req.headers.get("cookie") ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match?.[1];
}

export async function sessionCookie(user: Omit<SessionUser, "exp">): Promise<string> {
  const payload: SessionUser = { ...user, exp: Date.now() + 30 * 86_400_000 };
  const value = await packSigned(payload);
  return `starfall_session=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${30 * 86400}`;
}

export const clearSessionCookie =
  "starfall_session=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";

export async function readSession(req: Request): Promise<SessionUser | null> {
  const user = await unpackSigned<SessionUser>(readCookie(req, "starfall_session"));
  return user && user.exp > Date.now() ? user : null;
}

export async function oauthStateCookie(data: Omit<CloudflareOAuthState, "exp">): Promise<string> {
  const payload: CloudflareOAuthState = { ...data, exp: Date.now() + 10 * 60_000 };
  const value = await packSigned(payload);
  return `starfall_cf_oauth=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=600`;
}

export const clearOAuthStateCookie =
  "starfall_cf_oauth=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0";

export async function readOAuthStateCookie(req: Request): Promise<CloudflareOAuthState | null> {
  const parsed = await unpackSigned<CloudflareOAuthState>(readCookie(req, "starfall_cf_oauth"));
  return parsed && parsed.exp > Date.now() ? parsed : null;
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
