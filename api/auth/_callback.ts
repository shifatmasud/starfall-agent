// GitHub OAuth callback: verify state, exchange code (PKCE), read user
// once, discard the access token, set signed httpOnly session cookie.
import { githubConfigured, sessionCookie } from "../_auth.js";
import { ensureAccount } from "../_account.js";
import { isDeploymentOwner } from "../_owner.js";
import { mintAssertion, verifyBrokerState } from "../_broker.js";

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const fail = (msg: string) => new Response(
    `<!doctype html><meta charset="utf-8"><title>Starfall sign-in</title><body style="font-family:system-ui;background:#121315;color:#E0E0E0;padding:24px"><h1>Sign-in did not finish</h1><p>${msg}</p><p><a href="/" style="color:#5b9dff">Back to Starfall</a></p></body>`,
    { status: 400, headers: { "Content-Type": "text/html" } },
  );
  if (!githubConfigured()) return fail("GitHub sign-in is not set up on this deployment yet.");
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookie = req.headers.get("cookie") ?? "";
  const savedState = cookie.match(/starfall_oauth_state=([^;]+)/)?.[1];
  const verifier = cookie.match(/starfall_oauth_verifier=([^;]+)/)?.[1];
  if (!code || !state || state !== savedState || !verifier) {
    return fail("The sign-in check failed. Please try again from Starfall.");
  }
  const tokenRes = await fetch("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      code,
      redirect_uri: `${url.origin}/api/auth/callback`,
      code_verifier: verifier,
    }),
  });
  const tokenData = (await tokenRes.json().catch(() => ({}))) as { access_token?: string };
  if (!tokenData.access_token) return fail("GitHub did not complete the sign-in. Please try again.");
  const userRes = await fetch("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "starfall-pwa",
    },
  });
  // Access token is discarded here — never stored, never logged.
  if (!userRes.ok) return fail("Could not read your GitHub profile. Please try again.");
  const user = (await userRes.json()) as { id: number; login: string; name?: string; avatar_url?: string };
  // Brokered identity for another deployment: hand back a short-lived
  // audience+challenge-bound assertion by POST (never in a URL), and
  // provision nothing here — their cloud runs on their Vercel.
  const brokerState = await verifyBrokerState(state);
  if (brokerState) {
    const assertion = await mintAssertion(
      { sub: String(user.id), login: user.login, name: user.name ?? "", avatar: user.avatar_url ?? "" },
      { aud: brokerState.returnOrigin, challenge: brokerState.challenge },
    );
    const esc = assertion.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
    return new Response(
      `<!doctype html><meta charset="utf-8"><title>Starfall sign-in</title><body style="font-family:system-ui;background:#121315;color:#E0E0E0;padding:24px"><p>Finishing sign-in…</p><form id="f" method="post" action="${brokerState.returnOrigin}/api/auth/broker-callback"><input type="hidden" name="assertion" value="${esc}"><button type="submit">Continue to your Starfall</button></form><script>document.getElementById("f").submit()</script></body>`,
      { headers: { "Content-Type": "text/html", "Cache-Control": "no-store" } },
    );
  }
  // Default-on: persistent memory + 24/7 scheduling provisioned for
  // every GitHub account at login. Failure never blocks sign-in; the
  // account API re-provisions on first call.
  if (isDeploymentOwner({ sub: String(user.id), login: user.login })) {
    try { await ensureAccount(String(user.id), user.login); } catch { /* re-provisioned later */ }
  }
  const cookieValue = await sessionCookie({
    sub: String(user.id), login: user.login,
    name: user.name ?? "", avatar: user.avatar_url ?? "",
  });
  // One-tap Connect Upsy: GitHub done, continue straight to Upsy OAuth.
  const nextUpsy = cookie.match(/starfall_auth_next=([^;]+)/)?.[1] === "upsy";
  return new Response(null, {
    status: 302,
    headers: [
      ["Location", nextUpsy ? "/api/upsy?action=start" : "/?signedin=github"],
      ["Set-Cookie", cookieValue],
      ["Set-Cookie", "starfall_oauth_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0"],
      ["Set-Cookie", "starfall_oauth_verifier=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0"],
      ["Set-Cookie", "starfall_auth_next=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0"],
    ] as unknown as HeadersInit,
  });
}
export const GET = handler;

