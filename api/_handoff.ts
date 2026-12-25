// Entry -> own-home session handoff. The entry sets a fresh
// HANDOFF_SECRET on the user's Worker during provisioning/update and
// signs a short-lived token with it; the user's home verifies it and
// sets its own session cookie. Replay within the token lifetime is
// idempotent (prefetch/double-hit/refresh re-issues the same session):
// burning the nonce on first GET stranded users whose first hit was a
// prefetch in another browser context (2026-12-25 login bug). The
// entry discards the secret and the Cloudflare token after this.
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const unb64url = (t: string) => Uint8Array.from(atob(t.replaceAll("-", "+").replaceAll("_", "/")), c => c.charCodeAt(0));
async function sign(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body))));
}
export interface HandoffUser { sub: string; login: string; name: string; avatar: string; email: string; accountId: string }
export async function createHandoffToken(secret: string, user: HandoffUser): Promise<string> {
  const payload = { ...user, iat: Date.now(), exp: Date.now() + 15 * 60_000, nonce: b64url(crypto.getRandomValues(new Uint8Array(16))) };
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  return `${body}.${await sign(secret, body)}`;
}
export async function verifyHandoffToken(secret: string, token: string): Promise<(HandoffUser & { nonce: string; exp: number }) | null> {
  const [body, sig] = token.split(".");
  if (!body || !sig || (await sign(secret, body)) !== sig) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(unb64url(body)));
    if (!p.sub || !p.nonce || p.exp < Date.now() - 60_000) return null; // 60s clock skew
    return p;
  } catch { return null; }
}
