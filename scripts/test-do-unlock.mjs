// DO busy unlock (2026-12-25): consent timed out while the owner DO
// was busy with alarm cron + account sync. Vault stub calls had no
// deadline, so a busy DO hung consent forever; the alarm handler also
// held the DO event for the whole executor tick.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
process.env.STARFALL_STORE = "memory";
process.env.AUTH_SECRET = "test-auth-secret";
process.env.STARFALL_VAULT_TIMEOUT_MS = "60";
const store = await import("../api/_store.ts");

// Hanging DO (alarm/sync burst): get must fail fast as "busy", not hang.
const hangStub = { fetch: () => new Promise(() => {}) };
const busyVault = store.createDurableObjectVault(hangStub);
const t0 = Date.now();
await assert.rejects(() => busyVault.get("mcp-auth/clients/x.json"), /took too long/i,
  "busy DO get rejects as busy");
assert.ok(Date.now() - t0 < 2_000, "busy get fails fast, consent never hangs");

// Transient busy then free: idempotent get retries once and succeeds.
let calls = 0;
const flakyStub = { fetch: async () => {
  calls += 1;
  if (calls === 1) return new Promise(() => {});
  return Response.json({ value: "ok" });
} };
const flakyVault = store.createDurableObjectVault(flakyStub);
const got = await store.runWithVault(flakyVault, () => store.get("k"));
assert.equal(await new Response(got.stream).text(), "ok", "get retries after busy");
assert.equal(calls, 2, "exactly one retry");

// Consent path: busy vault = plain 503 retry, never invalid_client/hang.
const oauth = await import("../api/oauth.ts");
const res = await store.runWithVault(busyVault, () => oauth.GET(new Request(
  "https://starfall.page/api/oauth/authorize?response_type=code&client_id=sf_client_x" +
  "&redirect_uri=https%3A%2F%2Fexample.com%2Fcb&code_challenge=abc&code_challenge_method=S256")));
assert.equal(res.status, 503, "busy consent is 503");
assert.match((await res.json()).error, /temporarily_unavailable/);

// Alarm unlock: executor runs under waitUntil, alarm event returns fast;
// overlap guard prevents double ticks.
const worker = read("../cloudflare/worker.ts");
assert.match(worker, /waitUntil/, "alarm executor under waitUntil");
assert.match(worker, /alarmRunning/, "alarm overlap guard");

// Due-index mismatch must backfill only missing indexes, never rewrite
// every profile index inside the DO on every tick (sync CPU lock).
const cloud = read("../api/_cloud.ts");
assert.doesNotMatch(cloud, /mapPool\(all, 8, async \(\{ vault, profile \}\) => writeDueIndex/,
  "no full index rewrite on mismatch");

console.log("do-unlock ok");
