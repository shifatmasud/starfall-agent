// Start GitHub sign-in (state + PKCE, minimal scope read:user).
// One-click deploys have no GitHub OAuth app of their own: sign-in is
// brokered by the hosted instance (api/_broker.ts), so setup asks for
// nothing. A deployment with its own GITHUB_CLIENT_ID/SECRET (custom
// domain, self-host) uses it directly and can broker for others.
import { githubConfigured, sha256Hex } from "../_auth.js";
import {
  brokerOrigin, signBrokerState, validBrokerReturnOrigin,
} from "../_broker.js";

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!githubConfigured()) {
    // No own OAuth app: broker through the hosted instance. The nonce
    // stays in an httpOnly cookie here; only its hash travels.
    const broker = brokerOrigin();
    if (broker && broker !== url.origin && validBrokerReturnOrigin(url.origin)) {
      const nonce = b64url(crypto.getRandomValues(new Uint8Array(32)));
      const challenge = await sha256Hex(nonce);
      const start = new URL(`${broker}/api/auth/github`);
      start.searchParams.set("return_origin", url.origin);
      start.searchParams.set("challenge", challenge);
      return new Response(null, {
        status: 302,
        headers: [
          ["Location", start.toString()],
          ["Set-Cookie", `starfall_broker_nonce=${nonce}; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600`],
        ] as unknown as HeadersInit,
      });
    }
    return new Response(JSON.stringify({
      error: "GitHub sign-in needs this deployment's own GitHub OAuth app on a custom domain. Set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in this deployment, then try again.",
      callback: `${url.origin}/api/auth/callback`,
    }), { status: 503, headers: { "Content-Type": "application/json" } });
  }
  // Brokered sign-in for another deployment: signed state carries the
  // return origin + challenge; anything else is a plain local sign-in.
  const returnOrigin = validBrokerReturnOrigin(url.searchParams.get("return_origin"));
  const challengeParam = url.searchParams.get("challenge") ?? "";
  const brokered = returnOrigin && returnOrigin !== url.origin
    && /^[a-f0-9]{64}$/.test(challengeParam);
  const state = brokered
    ? await signBrokerState({ returnOrigin, challenge: challengeParam })
    : b64url(crypto.getRandomValues(new Uint8Array(24)));
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = b64url(new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
  ));
  const auth = new URL("https://github.com/login/oauth/authorize");
  auth.searchParams.set("client_id", process.env.GITHUB_CLIENT_ID!);
  auth.searchParams.set("redirect_uri", `${url.origin}/api/auth/callback`);
  auth.searchParams.set("scope", "read:user");
  auth.searchParams.set("state", state);
  auth.searchParams.set("code_challenge", challenge);
  auth.searchParams.set("code_challenge_method", "S256");
  const cookieOpts = "HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=600";
  const headers: [string, string][] = [
    ["Location", auth.toString()],
    ["Set-Cookie", `starfall_oauth_state=${state}; ${cookieOpts}`],
    ["Set-Cookie", `starfall_oauth_verifier=${verifier}; ${cookieOpts}`],
  ];
  // Allowlisted continuation only: Connect Upsy chains GitHub -> Upsy
  // server OAuth in one tap (api/upsy.ts). No open redirects.
  if (url.searchParams.get("next") === "upsy") {
    headers.push(["Set-Cookie", `starfall_auth_next=upsy; ${cookieOpts}`]);
  }
  return new Response(null, { status: 302, headers: headers as unknown as HeadersInit });
}
export const GET = handler;

