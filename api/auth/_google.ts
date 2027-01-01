// Continue with Google — hosted home door. Authorization Code + PKCE,
// client secret server-side only, access token used once for userinfo
// then discarded. Session marks provider google + hosted; worker
// routes it to that user's own tenant Durable Object vault.
import { readSession, sessionCookie, signPayload, verifyPayload } from "../_auth.js";
import { googleConfigured, hostedAllowed } from "../_hosted.js";

const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
function plain(title: string, body: string, status = 400): Response {
  return new Response(`<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><title>${title}</title><body style='font-family:system-ui;padding:2rem;line-height:1.5'><h1>${title}</h1><p>${body}</p><p><a href="/">Open Starfall</a></p></body>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}
export async function googleStart(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!googleConfigured()) return plain("Google sign-in is not ready yet", "Hosted Starfall is still being set up. Nothing changed.", 503);
  const existing = await readSession(req);
  if (existing?.provider === "google" && existing.hosted)
    return new Response(null, { status: 302, headers: { Location: "/?signedin=google", "Cache-Control": "no-store" } });
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const state = await signPayload({ v: verifier, n: b64url(crypto.getRandomValues(new Uint8Array(12))) }, 600_000);
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("client_id", process.env.GOOGLE_OAUTH_CLIENT_ID!);
  auth.searchParams.set("redirect_uri", `${url.origin}/api/auth/google-callback`);
  auth.searchParams.set("scope", "openid email profile");
  auth.searchParams.set("state", state);
  auth.searchParams.set("code_challenge", challenge);
  auth.searchParams.set("code_challenge_method", "S256");
  auth.searchParams.set("prompt", "select_account");
  return new Response(null, { status: 302, headers: { Location: auth.toString(), "Cache-Control": "no-store" } });
}
export async function googleCallback(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!googleConfigured()) return plain("Google sign-in is not ready yet", "Hosted Starfall is still being set up. Nothing changed.", 503);
  const code = url.searchParams.get("code") ?? "";
  const carried = await verifyPayload<{ v: string }>(url.searchParams.get("state") ?? "");
  if (!code || !carried?.v) return plain("Google sign-in could not finish", "That sign-in link expired. Tap Continue with Google again.");
  let tokenRes: Response;
  try {
    tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code", code,
        redirect_uri: `${url.origin}/api/auth/google-callback`,
        client_id: process.env.GOOGLE_OAUTH_CLIENT_ID ?? "",
        client_secret: process.env.GOOGLE_OAUTH_CLIENT_SECRET ?? "",
        code_verifier: carried.v,
      }), signal: AbortSignal.timeout(10000),
    });
  } catch { return plain("Google sign-in could not finish", "Network hiccup. Tap Continue with Google again.", 502); }
  if (!tokenRes.ok) return plain("Google sign-in could not finish", "Google did not accept that sign-in. Tap Continue with Google again.", tokenRes.status >= 500 ? 502 : 400);
  const token = await tokenRes.json() as { access_token?: string };
  if (!token.access_token) return plain("Google sign-in could not finish", "Google sent no token. Try again.", 502);
  const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${token.access_token}` }, signal: AbortSignal.timeout(10000),
  }).catch(() => null);
  if (!infoRes?.ok) return plain("Google sign-in could not finish", "Could not read your Google profile. Try again.", 502);
  const info = await infoRes.json() as { sub?: string; email?: string; email_verified?: boolean; name?: string; picture?: string };
  const email = String(info.email ?? "").trim().toLowerCase();
  if (!info.sub || !email || info.email_verified === false)
    return plain("Google sign-in could not finish", "A verified Google email is needed for your hosted home.");
  if (!hostedAllowed(email))
    return plain("Hosted Starfall is invite-only", "Your Google account is not on the invite list yet. Nothing was created.", 403);
  const session = await sessionCookie({
    sub: String(info.sub), login: email, name: String(info.name ?? ""), avatar: String(info.picture ?? ""),
    email, provider: "google", hosted: true,
  });
  return new Response(null, { status: 302, headers: { Location: "/?signedin=google", "Set-Cookie": session, "Cache-Control": "no-store" } });
}
