// One-click setup (Shifat 2026-12-22): no GitHub OAuth app homework on
// a deployed copy. The hosted instance brokers GitHub identity only:
// signed state, audience+challenge-bound short-lived assertion, public
// keys over HTTPS. Heavy quota never leaves the user's own project.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
assert.equal(existsSync(new URL("../api/_broker.ts", import.meta.url)), true);
assert.equal(existsSync(new URL("../api/auth/_broker-callback.ts", import.meta.url)), true);
assert.equal(existsSync(new URL("../api/auth/_broker-keys.ts", import.meta.url)), true);

const broker = await import("../api/_broker.ts");
const {
  validBrokerReturnOrigin, signBrokerState, verifyBrokerState,
  mintAssertion, verifyAssertion, brokerPublicJwk, brokerEnabled,
} = broker;

// Return origins: only https *.vercel.app deployments, never open redirect.
assert.equal(validBrokerReturnOrigin("https://my-starfall.vercel.app"), "https://my-starfall.vercel.app");
assert.equal(validBrokerReturnOrigin("https://evil.example.com"), null);
assert.equal(validBrokerReturnOrigin("http://my-starfall.vercel.app"), null);
assert.equal(validBrokerReturnOrigin("https://vercel.app.evil.com"), null);
assert.equal(validBrokerReturnOrigin("https://user:pass@x.vercel.app"), null);
assert.equal(validBrokerReturnOrigin("not a url"), null);

const secret = "test-hosted-secret";
const state = await signBrokerState(
  { returnOrigin: "https://my-starfall.vercel.app", challenge: "abc123" }, secret);
const parsed = await verifyBrokerState(state, secret);
assert.equal(parsed.returnOrigin, "https://my-starfall.vercel.app");
assert.equal(parsed.challenge, "abc123");
assert.equal(await verifyBrokerState(state + "x", secret), null);
assert.equal(await verifyBrokerState(state, "wrong"), null);

// Assertion: signed by hosted secret-derived key, verified with public JWK.
const assertion = await mintAssertion(
  { sub: "2", login: "someoneelse", name: "Someone Else", avatar: "" },
  { aud: "https://my-starfall.vercel.app", challenge: "abc123" }, secret);
const jwk = brokerPublicJwk(secret);
assert.equal(jwk.kty, "EC");
assert.ok(!("d" in jwk), "public JWK must never carry the private scalar");
const ok = await verifyAssertion(assertion, jwk,
  { aud: "https://my-starfall.vercel.app", challenge: "abc123" });
assert.equal(ok.login, "someoneelse");
assert.equal(await verifyAssertion(assertion, jwk,
  { aud: "https://other.vercel.app", challenge: "abc123" }), null);
assert.equal(await verifyAssertion(assertion, jwk,
  { aud: "https://my-starfall.vercel.app", challenge: "nope" }), null);
assert.equal(await verifyAssertion(assertion + "x", jwk,
  { aud: "https://my-starfall.vercel.app", challenge: "abc123" }), null);

// Broker default on, explicit off wins.
assert.equal(brokerEnabled({}), true);
assert.equal(brokerEnabled({ STARFALL_AUTH_BROKER: "off" }), false);

// Deploy link asks for nothing: no env form, no secret copying.
const { DEPLOY_OWN_URL, OWNER_ONLY_MESSAGE } = await import("../api/_owner.ts");
const deploy = new URL(DEPLOY_OWN_URL);
assert.equal(deploy.searchParams.get("env"), null, "deploy must not ask for env secrets");
assert.deepEqual(JSON.parse(deploy.searchParams.get("stores")),
  [{ type: "blob", access: "private" }]);
assert.ok(OWNER_ONLY_MESSAGE.length < 140, "blocked message stays short");
assert.doesNotMatch(OWNER_ONLY_MESSAGE, /quota|owner-only|hosting only/i);

// Wiring guards.
assert.match(read("../api/auth/_github.ts"), /broker/i);
assert.match(read("../api/auth/_callback.ts"), /broker/i);
assert.match(read("../api/auth/_me.ts"), /broker|configured/);
const app = read("../src/App.tsx");
assert.match(app, /Connect Vercel/);
assert.doesNotMatch(app, /Owner-only here|nobody else spends|hosting only/);
assert.match(read("../README.md"), /no GitHub OAuth app|nothing to copy/i);

console.log("test-auth-broker: ok");
