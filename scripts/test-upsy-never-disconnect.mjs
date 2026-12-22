// Upsy must never disconnect (Shifat 2026-12-22): refresh-token
// rotation races, stale profile writes, transient provider failures,
// and idle expiry must never lose the one server-side grant.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.AUTH_SECRET = "test-secret-for-upsy-never-disconnect";
process.env.STARFALL_STORE = "memory";

const cloud = await import("../api/_cloud.ts");
const upsy = await import("../api/_upsy.ts");
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

const baseProfile = async (refresh = "refresh-1", access = "access-1") => ({
  authHash: "x", enabled: true, pauseAll: false, timezone: "Asia/Dhaka",
  schedules: [], servers: [{
    id: "upsy", name: "Upsy", url: "https://upsy.ai/connect",
    tokenEnc: await cloud.encryptSecret(access),
    scopes: ["read"], paused: false, tools: [],
  }],
  pushSubscription: null, byokEnc: null, history: [], runs: {},
  confirmQueue: [], updatedAt: Date.now(),
  upsy: {
    clientId: "https://example.test/api/upsy?action=client-metadata",
    accessEnc: await cloud.encryptSecret(access),
    refreshEnc: await cloud.encryptSecret(refresh),
    expiresAt: Date.now() - 1000, updatedAt: 1000,
  },
});

// 1) Concurrent refreshes of cloned profiles: ONE token call, both
// callers adopt the rotated grant (no dead-refresh replay).
let tokenCalls = 0;
globalThis.fetch = async () => {
  tokenCalls++;
  await new Promise((r) => setTimeout(r, 20));
  return Response.json({
    access_token: "access-2", refresh_token: "refresh-2", expires_in: 900,
  });
};
const p1 = await baseProfile();
const p2 = structuredClone(p1);
const [r1, r2] = await Promise.all([
  upsy.freshUpsyAccess(p1), upsy.freshUpsyAccess(p2),
]);
assert.equal(tokenCalls, 1, `concurrent refresh token calls=${tokenCalls}, want 1`);
assert.equal(r1.token, "access-2");
assert.equal(r2.token, "access-2");
assert.equal(await cloud.decryptSecret(p2.upsy.refreshEnc), "refresh-2",
  "second caller must adopt rotated refresh token");
assert.ok(p1.upsy.updatedAt > 1000, "rotation must stamp grant version");
assert.ok(p1.upsy.lastOkAt > 0, "successful refresh must stamp health");

// 2) A stale clone arriving after rotation adopts it from the recent
// rotation cache instead of replaying the dead refresh token.
const staleExact = structuredClone(p2);
staleExact.upsy = structuredClone((await baseProfile()).upsy);
// p2 was cloned from p1 before rotation, but its grant was mutated by
// adoption; rebuild stale from the pre-rotation ciphertexts by using a
// second independent rotation scenario:
tokenCalls = 0;
globalThis.fetch = async () => {
  tokenCalls++;
  return Response.json({
    access_token: "access-2b", refresh_token: "refresh-2b", expires_in: 900,
  });
};
const q1 = await baseProfile("refresh-q", "access-q");
const qStale = structuredClone(q1);
await upsy.freshUpsyAccess(q1);
assert.equal(tokenCalls, 1);
const rq = await upsy.freshUpsyAccess(qStale);
assert.equal(tokenCalls, 1, "stale clone replayed dead refresh token");
assert.equal(rq.token, "access-2b");
assert.equal(await cloud.decryptSecret(qStale.upsy.refreshEnc), "refresh-2b");
void staleExact;

// 3) Transient provider failure: grant survives, health records a
// bounded retry, never clears refreshEnc.
globalThis.fetch = async () => new Response("upstream down", { status: 503 });
const p3 = await baseProfile("refresh-3", "access-3");
const r3 = await upsy.freshUpsyAccess(p3, true);
assert.equal(r3.token, "");
assert.ok(p3.upsy.refreshEnc, "transient failure must not clear refresh token");
assert.equal(p3.upsy.failCount, 1);
assert.ok(p3.upsy.nextRetryAt > Date.now(), "failure must schedule retry");
assert.notEqual(p3.upsy.needsReconnect, true,
  "transient failure is not a reconnect");

// 4) invalid_grant: mark needsReconnect for auto-reconnect, still do
// not wipe the grant (a later successful refresh can heal it).
globalThis.fetch = async () => Response.json(
  { error: "invalid_grant" }, { status: 400 });
const p4 = await baseProfile("refresh-4", "access-4");
await upsy.freshUpsyAccess(p4, true);
assert.equal(p4.upsy.needsReconnect, true);
assert.ok(p4.upsy.refreshEnc, "invalid_grant must not wipe stored grant");

// 5) Health due: idle grant gets keepalive before it can rot; a fresh
// healthy grant does not churn.
const now = Date.now();
const idle = await baseProfile("refresh-5", "access-5");
idle.upsy.expiresAt = now + 10 * 60_000;
idle.upsy.lastOkAt = now - 7 * 60 * 60_000;
assert.equal(upsy.upsyHealthDue(idle, now), true, "idle grant must keepalive");
idle.upsy.lastOkAt = now - 60_000;
assert.equal(upsy.upsyHealthDue(idle, now), false, "fresh grant must not churn");
idle.upsy.nextRetryAt = now - 1000;
idle.upsy.failCount = 1;
assert.equal(upsy.upsyHealthDue(idle, now), true, "due retry must run");

// 6) Stale whole-profile write cannot overwrite a newer rotated grant;
// an explicit disconnect tombstone (newer) still wins.
const vault = "a".repeat(40);
const newer = await baseProfile("refresh-new", "access-new");
newer.upsy.updatedAt = 5000;
await cloud.writeProfile(vault, newer);
const staleWrite = await baseProfile("refresh-old", "access-old");
staleWrite.upsy.updatedAt = 1000;
staleWrite.timezone = "UTC"; // unrelated stale-writer change
await cloud.writeProfile(vault, staleWrite);
let stored = await cloud.readProfile(vault);
assert.equal(await cloud.decryptSecret(stored.upsy.refreshEnc), "refresh-new",
  "stale write overwrote rotated Upsy grant");
assert.equal(stored.timezone, "UTC", "unrelated fields still write");
const disconnected = structuredClone(stored);
disconnected.upsy = {
  clientId: stored.upsy.clientId, updatedAt: 9000,
  disconnected: true, pendingAt: 9000,
};
disconnected.servers = disconnected.servers.filter((s) => s.id !== "upsy");
await cloud.writeProfile(vault, disconnected);
stored = await cloud.readProfile(vault);
assert.equal(upsy.upsyConnected(stored), false,
  "explicit disconnect tombstone must win");
assert.ok(!stored.servers.some((s) => s.id === "upsy"));

// 7) Wiring: connector dispatch/warm refresh Upsy before use; cron
// keepalive runs even with no due schedule; status exposes health and
// the client auto-reconnects once (loop-guarded) when truly dead.
const connector = read("../api/connector.ts");
assert.match(connector, /freshUpsyAccess/, "connector must refresh Upsy first");
const cron = read("../api/cron/_run.ts");
assert.match(cron, /upsyHealthDue|keepalive/i, "cron must keep Upsy alive idle");
const upsyApi = read("../api/upsy.ts");
assert.match(upsyApi, /needsReconnect/, "status must expose reconnect health");
assert.ok(!upsyApi.includes(".catch(() => undefined)") ||
  !/writeProfile\(ctx\.vault, ctx\.profile\)\.catch/.test(upsyApi),
  "rotated grant persist failure must not be swallowed");
const app = read("../src/App.tsx");
assert.match(app, /upsy.*auto.*reconnect|autoReconnectUpsy/i,
  "client must auto-reconnect a dead grant once, loop-guarded");

console.log("test-upsy-never-disconnect: ok");
