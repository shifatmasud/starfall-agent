// Start Cloudflare OAuth 2.0 + PKCE (S256) sign-in.
import {
  CLOUDFLARE_OAUTH_AUTHORIZE,
  cloudflareConfigured,
  cloudflareOAuthConfig,
  oauthStateCookie,
  safeReturnTo,
} from "../_auth.js";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function handler(req: Request): Promise<Response> {
  if (!cloudflareConfigured()) {
    return new Response(JSON.stringify({ error: "Cloudflare OAuth is not configured." }), {
      status: 503,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }
  const url = new URL(req.url);
  const cfg = cloudflareOAuthConfig(url.origin);
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))),
  );
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  const returnTo = safeReturnTo(url.searchParams.get("returnTo"));

  const authorize = new URL(CLOUDFLARE_OAUTH_AUTHORIZE);
  authorize.searchParams.set("response_type", "code");
  authorize.searchParams.set("client_id", cfg.clientId);
  authorize.searchParams.set("redirect_uri", cfg.redirectUri);
  authorize.searchParams.set("scope", cfg.scopes);
  authorize.searchParams.set("state", state);
  authorize.searchParams.set("code_challenge", challenge);
  authorize.searchParams.set("code_challenge_method", "S256");

  return new Response(null, {
    status: 302,
    headers: {
      Location: authorize.toString(),
      "Set-Cookie": await oauthStateCookie({ state, verifier, returnTo }),
      "Cache-Control": "no-store",
    },
  });
}

export const GET = handler;
