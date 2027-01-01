// Hybrid Slice A: Google hosted home isolation, owner untouched.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.AUTH_SECRET = "test-secret-hosted";
process.env.STARFALL_STORE = "memory";
const { googleConfigured, hostedAllowed, tenantNameFor } = await import("../api/_hosted.ts");
const { isDeploymentOwner, isHostedUser } = await import("../api/_owner.ts");
const { sessionCookie, readSession } = await import("../api/_auth.ts");
const { createMemoryVault, runWithVault, get, put } = await import("../api/_store.ts");

// Fail closed: no client / not enabled = no Google door.
assert.equal(googleConfigured({}), false);
assert.equal(googleConfigured({ GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "s" }), false);
assert.equal(googleConfigured({ GOOGLE_OAUTH_CLIENT_ID: "id", GOOGLE_OAUTH_CLIENT_SECRET: "s", STARFALL_HOSTED_ENABLED: "1" }), true);
// Invite cap: allowlist when set, plain deny outside it.
assert.equal(hostedAllowed("a@x.com", { STARFALL_HOSTED_ALLOWLIST: "a@x.com,b@x.com" }), true);
assert.equal(hostedAllowed("c@x.com", { STARFALL_HOSTED_ALLOWLIST: "a@x.com" }), false);
assert.equal(hostedAllowed("c@x.com", {}), true);

// Google session is hosted, never deployment owner (even owner email).
const g = { sub: "g123", login: "shifatmasud@gmail.com", name: "S", avatar: "", email: "shifatmasud@gmail.com", provider: "google", hosted: true };
assert.equal(isHostedUser(g), true);
assert.equal(isDeploymentOwner(g, { STARFALL_OWNER_EMAIL: "shifatmasud@gmail.com" }), false);
assert.equal(tenantNameFor(g), "hosted:g123");
assert.equal(tenantNameFor({ ...g, provider: "cloudflare", hosted: false }), "owner");
assert.equal(tenantNameFor(null), "owner");

// Session round-trip keeps provider/hosted.
const cookie = await sessionCookie(g);
const req = new Request("https://starfall.page/", { headers: { cookie: cookie.split(";")[0] } });
const back = await readSession(req);
assert.equal(back.provider, "google"); assert.equal(back.hosted, true);

// Isolation by construction: separate tenant vaults, same keys.
const ownerVault = createMemoryVault(); const tenantVault = createMemoryVault();
await runWithVault(ownerVault, () => put("accounts/owner.json", "OWNER-DATA"));
await runWithVault(tenantVault, async () => {
  assert.equal(await get("accounts/owner.json"), null, "tenant cannot read owner vault");
  await put("accounts/g123.json", "TENANT-DATA");
});
await runWithVault(ownerVault, async () => assert.equal(await get("accounts/g123.json"), null));

// Wiring: worker routes google session to tenant DO; gate offers Google
// only when configured; own-Cloudflare stays optional path.
const worker = readFileSync(new URL("../cloudflare/worker.ts", import.meta.url), "utf8");
assert.match(worker, /tenantNameFor/, "worker tenant routing");
assert.match(worker, /GOOGLE_OAUTH_CLIENT_ID/, "google secret bound");
const gate = readFileSync(new URL("../src/components/AuthGate.tsx", import.meta.url), "utf8");
assert.match(gate, /Continue with Google/, "google primary when configured");
assert.match(gate, /googleConfigured/, "gate dormant until configured");
const acct = readFileSync(new URL("../api/account.ts", import.meta.url), "utf8");
assert.match(acct, /next\.schedules = \[\]; next\.connectors = \[\]/, "hosted schedules/connectors stripped");
const gem = readFileSync(new URL("../api/gemini.ts", import.meta.url), "utf8");
assert.ok(!/process\.env\.(GEMINI|GOOGLE)_API_KEY/.test(gem), "no platform Gemini key fallback");
console.log("hosted-home: all passed");
