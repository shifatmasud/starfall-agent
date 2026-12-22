// Receive a broker identity assertion (POST, never in a URL), verify
// it against the broker's public key + this deployment's nonce, then
// mint this deployment's own session. This is what removes the
// GitHub OAuth app homework from one-click deploys.
import { sessionCookie, sha256Hex } from "../_auth.js";
import { brokerOrigin, verifyAssertion } from "../_broker.js";
import { ensureAccount } from "../_account.js";
import { isDeploymentOwner } from "../_owner.js";

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const fail = (msg: string) => new Response(
    `<!doctype html><meta charset="utf-8"><title>Starfall sign-in</title><body style="font-family:system-ui;background:#121315;color:#E0E0E0;padding:24px"><h1>Sign-in did not finish</h1><p>${msg}</p><p><a href="/" style="color:#5b9dff">Back to Starfall</a></p></body>`,
    { status: 400, headers: { "Content-Type": "text/html" } },
  );
  const broker = brokerOrigin();
  if (!broker) return fail("Sign-in is off here. Please try again from Starfall.");
  const form = await req.formData().catch(() => null);
  const assertion = form?.get("assertion");
  const nonce = (req.headers.get("cookie") ?? "")
    .match(/starfall_broker_nonce=([^;]+)/)?.[1];
  if (typeof assertion !== "string" || !nonce) {
    return fail("The sign-in check failed. Please try again from Starfall.");
  }
  let jwk: { kty: string; crv: string; x: string; y: string } | null = null;
  try {
    const res = await fetch(`${broker}/api/auth/broker-keys`, {
      signal: AbortSignal.timeout(5000),
    });
    const data = (await res.json()) as { keys?: typeof jwk[] };
    jwk = data.keys?.[0] ?? null;
  } catch { jwk = null; }
  if (!jwk) return fail("Could not check the sign-in. Please try again.");
  const user = await verifyAssertion(assertion, jwk, {
    aud: url.origin, challenge: await sha256Hex(nonce),
  });
  if (!user) return fail("The sign-in check failed. Please try again from Starfall.");
  if (isDeploymentOwner({ sub: user.sub, login: user.login })) {
    try { await ensureAccount(user.sub, user.login); } catch { /* re-provisioned later */ }
  }
  const cookieValue = await sessionCookie({
    sub: user.sub, login: user.login, name: user.name, avatar: user.avatar,
  });
  return new Response(null, {
    status: 302,
    headers: [
      ["Location", "/?signedin=github"],
      ["Set-Cookie", cookieValue],
      ["Set-Cookie", "starfall_broker_nonce=; HttpOnly; Secure; SameSite=Lax; Path=/api/auth; Max-Age=0"],
    ] as unknown as HeadersInit,
  });
}
export const POST = handler;
