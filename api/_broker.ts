// Auth broker — one-click setup (Shifat 2026-12-22: "Easy 1 click
// setup is what I am pursuing").
//
// Problem: a deployed copy needed its own GitHub OAuth app because a
// GitHub OAuth app has exactly one callback URL. That meant creating
// an app, copying an id/secret into the deploy form — the opposite of
// one click.
//
// Route: the hosted instance (which already has the GitHub OAuth app)
// brokers IDENTITY ONLY. A user deployment redirects sign-in here with
// its origin + a nonce challenge; we run the normal GitHub OAuth flow,
// then hand back a 2-minute signed assertion bound to that exact
// origin and challenge. The user deployment verifies it against the
// public key served at /api/auth/broker-keys and mints its own
// session. No GitHub token is stored or forwarded; no heavy quota
// (Sandbox/Blob/cron/functions for work) ever runs here for others —
// only a few tiny sign-in calls, the hosting exception.
//
// Safety rails:
// - return origins: https *.vercel.app / *.netlify.app only (temporary
//   Netlify test host, Shifat 2026-12-22), fixed callback path,
//   no credentials, no open redirect. Custom domains use their own
//   GitHub OAuth app (documented), never a loosened broker.
// - state is HMAC-signed + expiring; assertion is ECDSA-signed,
//   audience- and challenge-bound, 2-minute expiry.
// - signing key derives from the hosted server secret; only the
//   public JWK leaves this deployment. Rotating the hosted secret
//   rotates broker keys (assertions live 2 minutes, sessions are
//   minted locally by each deployment and unaffected).
// - STARFALL_AUTH_BROKER=off disables brokering; a deployment can
//   point STARFALL_AUTH_BROKER at its own broker origin instead.
import {
  createECDH, createHmac, createPrivateKey, createPublicKey,
  randomUUID, sign as cryptoSign, timingSafeEqual, verify as cryptoVerify,
} from "node:crypto";
// Same derivation as api/_auth.ts serverSecret (kept local so this
// module stays importable by node tests without a build step).
function serverSecret(): string | null {
  return process.env.AUTH_SECRET || process.env.BLOB_READ_WRITE_TOKEN
    || process.env.GITHUB_CLIENT_SECRET || null;
}

export const DEFAULT_BROKER_ORIGIN = "https://starfall-agent.vercel.app";

export function brokerOrigin(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = (env.STARFALL_AUTH_BROKER ?? "").trim();
  if (raw.toLowerCase() === "off") return null;
  if (!raw) return DEFAULT_BROKER_ORIGIN;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url.origin : null;
  } catch { return null; }
}
export function brokerEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return brokerOrigin(env) !== null;
}

export function validBrokerReturnOrigin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (!/^[a-z0-9][a-z0-9-]*\.(vercel|netlify)\.app$/i.test(url.hostname)) return null;
    return url.origin;
  } catch { return null; }
}

const b64url = (bytes: Buffer | Uint8Array) =>
  Buffer.from(bytes).toString("base64url");
const unb64url = (text: string) => Buffer.from(text, "base64url");

// --- Signed broker state (return origin + challenge, 10 min) ---
export interface BrokerState { returnOrigin: string; challenge: string; exp: number }

export async function signBrokerState(
  input: { returnOrigin: string; challenge: string },
  secret: string = serverSecret() ?? "",
): Promise<string> {
  const payload: BrokerState = { ...input, exp: Date.now() + 600_000 };
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const sig = createHmac("sha256", secret).update(`broker-state.${body}`).digest();
  return `${body}.${b64url(sig)}`;
}

export async function verifyBrokerState(
  token: string | null | undefined,
  secret: string = serverSecret() ?? "",
): Promise<BrokerState | null> {
  if (!token || !secret) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", secret).update(`broker-state.${body}`).digest();
  const given = unb64url(sig);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const payload = JSON.parse(unb64url(body).toString("utf8")) as BrokerState;
    if (payload.exp < Date.now()) return null;
    if (!validBrokerReturnOrigin(payload.returnOrigin) || !payload.challenge) return null;
    return payload;
  } catch { return null; }
}

// --- Assertion signing key, derived from the hosted secret ---
function brokerKeyPair(secret: string) {
  // Deterministic P-256 scalar from the secret; retry with a counter
  // in the astronomically unlikely case of an invalid scalar.
  for (let i = 0; ; i++) {
    const scalar = createHmac("sha256", secret).update(`broker-signing-key.${i}`).digest();
    try {
      const ecdh = createECDH("prime256v1");
      ecdh.setPrivateKey(scalar);
      const pub = ecdh.getPublicKey(); // 65 bytes: 0x04 || x || y
      const jwk = {
        kty: "EC", crv: "P-256",
        x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)),
      };
      return { jwk, d: b64url(scalar) };
    } catch { /* invalid scalar — next counter */ }
  }
}

export function brokerPublicJwk(secret: string = serverSecret() ?? "") {
  return { ...brokerKeyPair(secret).jwk, kid: "starfall-broker-1", use: "sig", alg: "ES256" };
}

export interface BrokerAssertion {
  sub: string; login: string; name: string; avatar: string;
  aud: string; challenge: string; iat: number; exp: number; jti: string;
}

export async function mintAssertion(
  user: { sub: string; login: string; name: string; avatar: string },
  opts: { aud: string; challenge: string },
  secret: string = serverSecret() ?? "",
): Promise<string> {
  const now = Date.now();
  const payload: BrokerAssertion = {
    ...user, aud: opts.aud, challenge: opts.challenge,
    iat: now, exp: now + 120_000, jti: randomUUID(),
  };
  const body = b64url(Buffer.from(JSON.stringify(payload)));
  const { jwk, d } = brokerKeyPair(secret);
  const key = createPrivateKey({ key: { ...jwk, d }, format: "jwk" });
  const sig = cryptoSign("sha256", Buffer.from(`broker-assertion.${body}`),
    { key, dsaEncoding: "ieee-p1363" });
  return `${body}.${b64url(sig)}`;
}

export async function verifyAssertion(
  token: string | null | undefined,
  jwk: { kty: string; crv: string; x: string; y: string },
  opts: { aud: string; challenge: string },
): Promise<BrokerAssertion | null> {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  try {
    const key = createPublicKey({ key: jwk, format: "jwk" });
    const ok = cryptoVerify("sha256", Buffer.from(`broker-assertion.${body}`),
      { key, dsaEncoding: "ieee-p1363" }, unb64url(sig));
    if (!ok) return null;
    const payload = JSON.parse(unb64url(body).toString("utf8")) as BrokerAssertion;
    if (payload.exp < Date.now() || payload.aud !== opts.aud
      || payload.challenge !== opts.challenge || !payload.sub || !payload.login) return null;
    return payload;
  } catch { return null; }
}
