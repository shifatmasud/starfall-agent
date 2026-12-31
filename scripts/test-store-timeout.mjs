// STARFALL-7 (2026-12-30 22:13 Dhaka): StoreTimeoutError on
// /api/account, /api/connector, /api/mcp-server within ~85s. All
// three share the single owner Durable Object vault, so one busy DO
// queues every route (head-of-line). The proven amplifier: a timed
// out read was swallowed as "not found" (null), so ensureAccount
// treated a real account as brand new and wrote a default account
// over it once the DO freed up. Busy must stay busy: timeout
// propagates, zero writes, and the Worker shell answers deliberate
// 503 backpressure instead of a 500 Sentry alert.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
process.env.STARFALL_STORE = "memory";
process.env.AUTH_SECRET = "test-auth-secret";
process.env.STARFALL_VAULT_TIMEOUT_MS = "60";
const store = await import("../api/_store.ts");
const account = await import("../api/_account.ts");
const cloud = await import("../api/_cloud.ts");

// Busy DO that frees up after the read deadline: gets hang, puts land.
let puts = 0;
const busyThenFree = {
  get: () => new Promise(() => {}),
  put: async () => { puts += 1; },
  delete: async () => {},
  list: async () => [],
  cas: async () => false,
};
await assert.rejects(
  () => store.runWithVault(busyThenFree, () => account.ensureAccount("user-1", "owner")),
  (e) => store.isStoreTimeout(e),
  "ensureAccount surfaces store busy, never provisions over a timed-out read",
);
assert.equal(puts, 0, "zero writes after a timed-out account read (no default clobber)");

await assert.rejects(
  () => store.runWithVault(busyThenFree, () => account.readAccount("user-1")),
  (e) => store.isStoreTimeout(e),
  "readAccount: busy is not 'no account'",
);
await assert.rejects(
  () => store.runWithVault(busyThenFree, () => cloud.readProfile("vault-1")),
  (e) => store.isStoreTimeout(e),
  "readProfile: busy is not 'no profile' (Upsy grant must survive)",
);

// Genuinely absent still reads as absent (first-login provisioning).
const empty = store.createMemoryVault();
assert.equal(await store.runWithVault(empty, () => account.readAccount("new-user")), null,
  "absent account still null");
assert.equal(await store.runWithVault(empty, () => cloud.readProfile("new-vault")), null,
  "absent profile still null");

// Diagnostic context: timeout names the op + key shelf only (no vault
// hash, no secret), so the next Sentry event proves which op queued.
const err = await store.runWithVault(busyThenFree, () => store.get("accounts/abc123.json"))
  .then(() => null, (e) => e);
assert.ok(store.isStoreTimeout(err), "get timeout is StoreTimeoutError");
assert.match(err.message, /get accounts\//, "timeout message names op + shelf");
assert.doesNotMatch(err.message, /abc123/, "timeout message never carries the vault id");

// Worker shell: store busy = deliberate 503, not 500 + Sentry noise.
const worker = read("../cloudflare/worker.ts");
assert.match(worker, /isStoreTimeout\(e\)/, "shell recognises store busy");
assert.match(worker, /store-busy/, "shell answers 503 store-busy backpressure");

console.log("store-timeout ok");
