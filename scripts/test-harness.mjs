// OSS harness patterns: learned route cache, smart result compaction,
// parallel fan-out. Patterns only (LangGraph/Mastra/TrueForge/AI SDK),
// no code copied; licenses MIT/Apache-2.0 noted in HARNESS-REFERENCES.md.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const {
  intentSignature, learnRoute, lookupRoute, forgetRoute, compactResultText,
} = await import("../api/_harness.ts");

// Signature: entities/numbers/urls do not fragment frequent commands.
assert.equal(
  intentSignature("Screenshot my phone please"),
  intentSignature("screenshot my phone!"),
);
assert.notEqual(
  intentSignature("screenshot my phone"),
  intentSignature("open gmail on my phone"),
);

// Learned route: exact repeat hits, cap + TTL enforced, forget works.
let cache = [];
cache = learnRoute(cache, "screenshot my phone", {
  id: "upsy::phone::phone_screenshot", tool: "phone_screenshot",
  serverId: "upsy", serverName: "Upsy · My phone",
  nested: { app: "phone", appName: "My phone", via: "app_call" },
  description: "Take a screenshot", inputSchema: { type: "object" },
}, 1000);
const hit = lookupRoute(cache, "Screenshot my phone please", 2000);
assert.equal(hit?.tool, "phone_screenshot");
assert.equal(hit?.nested?.app, "phone");
assert.equal(lookupRoute(cache, "screenshot my phone", 1000 + 8 * 24 * 3600_000), null, "TTL");
cache = forgetRoute(cache, "screenshot my phone");
assert.equal(lookupRoute(cache, "screenshot my phone", 2000), null);
for (let i = 0; i < 80; i++) {
  cache = learnRoute(cache, `command number ${i} alpha${i}`, {
    id: `s::-::t${i}`, tool: `t${i}`, serverId: "s", serverName: "S",
  }, 3000 + i);
}
assert.ok(cache.length <= 64, `cap ${cache.length}`);
// No raw intent stored (privacy): only hashed signature.
assert.ok(!JSON.stringify(cache).includes("screenshot my phone"));

// Smart compaction: head + salient + tail, bounded, failure lines kept.
const big = [
  "START " + "a".repeat(800),
  ...Array.from({ length: 60 }, (_, i) => `filler line ${i} ${"x".repeat(40)}`),
  "ERROR: mailbox quota exceeded",
  "Total: 42 messages",
  "END final summary here",
].join("\n");
const compact = compactResultText(big, 1200);
assert.ok(compact.length <= 1200, `len ${compact.length}`);
assert.ok(compact.includes("START"), "head kept");
assert.ok(compact.includes("ERROR: mailbox quota"), "salient kept");
assert.ok(compact.includes("END final summary"), "tail kept");
assert.ok(/omitted/.test(compact), "omission noted");
assert.equal(compactResultText("short", 1200), "short");

// Parallel fan-out: Live told independent actions = same-turn calls,
// handler already Promise.all; dependent stays sequential.
const live = readFileSync(new URL("../src/live.ts", import.meta.url), "utf8");
assert.ok(/independent/i.test(live) && /same turn/i.test(live), "fan-out instruction");
assert.ok(live.includes("Promise.all(toolCall.functionCalls.map"), "parallel handler");

// Server dispatch uses learned route + compaction.
const dispatch = readFileSync(new URL("../api/_dispatch.ts", import.meta.url), "utf8");
assert.ok(dispatch.includes("lookupRoute"), "route cache lookup wired");
assert.ok(dispatch.includes("learnRoute"), "route cache learn wired");
assert.ok(dispatch.includes("compactResultText"), "compaction wired");
console.log("test-harness: ok");
