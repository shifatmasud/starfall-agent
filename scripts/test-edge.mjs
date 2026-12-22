// Mock-only edge-case tests: crash recovery, connectivity, plain
// errors, hostile storage. No DOM, network, or timers.
import assert from "node:assert/strict";
import {
  connectivityNotice,
  isChunkLoadError,
  plainErrorMessage,
  safeStorageGet,
  safeStorageRemove,
  safeStorageSet,
  shouldAutoReload,
  voiceStartErrorMessage,
} from "../src/edge.ts";

// Connectivity: only real transitions speak, calmly, one dedupe key.
assert.equal(connectivityNotice(true, true), null);
assert.equal(connectivityNotice(false, false), null);
assert.deepEqual(connectivityNotice(true, false), {
  key: "connectivity",
  text: "You are offline. Starfall will reconnect by itself.",
  tone: "warning",
});
assert.deepEqual(connectivityNotice(false, true), {
  key: "connectivity",
  text: "Back online.",
  tone: "success",
});
// First paint already offline still tells the person, once.
assert.equal(connectivityNotice(null, false)?.tone, "warning");
assert.equal(connectivityNotice(null, true), null);

// Stale-deploy chunk failures are recognized across browsers.
for (const msg of [
  "Failed to fetch dynamically imported module: https://x/assets/SettingsView-abc.js",
  "Loading chunk 42 failed.",
  "Importing a module script failed.",
  "error loading dynamically imported module",
]) assert.equal(isChunkLoadError(new Error(msg)), true, msg);
assert.equal(isChunkLoadError(new Error("boom")), false);
assert.equal(isChunkLoadError(null), false);
assert.equal(isChunkLoadError("chunk"), false);

// Auto-reload once per window, never a reload loop on a weak phone.
assert.equal(shouldAutoReload(null, 100_000), true);
assert.equal(shouldAutoReload(90_000, 100_000), false);
assert.equal(shouldAutoReload(0, 100_000), true);
assert.equal(shouldAutoReload(Number.NaN, 100_000), true);

// Plain errors: humane copy, raw internals never leak to the person.
assert.match(plainErrorMessage(new TypeError("Failed to fetch")), /offline|connection/i);
assert.match(plainErrorMessage(Object.assign(new Error("x"), { name: "AbortError" })), /took too long/i);
assert.match(plainErrorMessage(Object.assign(new Error("x"), { name: "QuotaExceededError" })), /storage is full/i);
assert.match(plainErrorMessage(new Error("secret stack detail xyz")), /something went wrong/i);
assert.doesNotMatch(plainErrorMessage(new Error("secret stack detail xyz")), /xyz/);
assert.match(plainErrorMessage(undefined), /something went wrong/i);

// Voice start failures are one plain sentence; raw worklet/blob/CSP
// internals from the 2026-12-21 screenshot never reach the person.
const workletError = new Error(
  "Failed to load worklet module script: blob:https://starfall-agent.vercel.app/706e (a dependency or cross-origin script failed to load)",
);
assert.equal(
  voiceStartErrorMessage(workletError),
  "Voice could not start. Reload Starfall; typing still works.",
);
assert.doesNotMatch(voiceStartErrorMessage(workletError), /blob:|worklet|706e/i);
assert.match(
  voiceStartErrorMessage(Object.assign(new Error("denied"), { name: "NotAllowedError" })),
  /allow the microphone/i,
);
assert.match(voiceStartErrorMessage(new Error("Voice chat took too long to connect")), /took too long/i);
assert.match(voiceStartErrorMessage(new Error("Voice chat connection error")), /connection/i);

// Hostile storage (private mode / quota / blocked) never throws.
const hostile = {
  getItem() { throw new Error("blocked"); },
  setItem() { throw new Error("quota"); },
  removeItem() { throw new Error("blocked"); },
};
assert.equal(safeStorageGet(hostile, "k"), null);
assert.equal(safeStorageSet(hostile, "k", "v"), false);
assert.equal(safeStorageRemove(hostile, "k"), false);
assert.equal(safeStorageGet(null, "k"), null);
assert.equal(safeStorageSet(undefined, "k", "v"), false);
const mem = new Map();
const ok = {
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => mem.set(k, v),
  removeItem: (k) => mem.delete(k),
};
assert.equal(safeStorageSet(ok, "k", "v"), true);
assert.equal(safeStorageGet(ok, "k"), "v");
assert.equal(safeStorageRemove(ok, "k"), true);
assert.equal(safeStorageGet(ok, "k"), null);

console.log("edge mock tests passed");
