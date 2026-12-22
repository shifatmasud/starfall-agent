import assert from "node:assert/strict";
import { parseInstantLink, expandMacro, enqueueOutbox, drainableOutbox, TokenPrewarm } from "../src/instant.ts";

// Deep link + share target: prefill only, bounded, clean.
assert.deepEqual(parseInstantLink("?ask=hello%20there", ""), { text: "hello there", talk: false });
assert.equal(parseInstantLink("?title=Page&text=Look&url=https%3A%2F%2Fx.dev", "").text, "Look\nhttps://x.dev");
assert.equal(parseInstantLink("?talk=1", "").talk, true);
assert.ok(parseInstantLink(`?ask=${"a".repeat(5000)}`, "").text.length <= 2000);
assert.equal(parseInstantLink("", "#/?ask=from-hash").text, "from-hash");

// Macros from saved memory wording, exact phrase, no recursion loops.
const records = [
  { text: 'Macro "morning": check mail and schedules', deleted: false },
  { text: "When I say wrap up, do summarize today and plan tomorrow", deleted: false },
  { text: 'Macro "loop": loop', deleted: false },
  { text: 'Macro "gone": secret', deleted: true },
];
assert.equal(expandMacro("morning", records), "check mail and schedules");
assert.equal(expandMacro("Wrap up!", records), "summarize today and plan tomorrow");
assert.equal(expandMacro("loop", records), "loop");
assert.equal(expandMacro("gone", records), "gone");
assert.equal(expandMacro("morning please", records), "morning please");

// Offline outbox: dedupe, cap, order.
let q = [];
q = enqueueOutbox(q, { id: "1", text: "a", at: 1 });
q = enqueueOutbox(q, { id: "1", text: "a", at: 2 });
q = enqueueOutbox(q, { id: "2", text: "b", at: 3 });
assert.deepEqual(q.map((x) => x.text), ["a", "b"]);
for (let i = 0; i < 30; i++) q = enqueueOutbox(q, { id: String(i + 10), text: `m${i}`, at: i });
assert.ok(q.length <= 20);
assert.equal(drainableOutbox(q, false).length, 0);
assert.equal(drainableOutbox(q, true).length, q.length);

// Voice token prewarm: single-flight, consume once, expires.
let calls = 0;
const pre = new TokenPrewarm(async () => { calls++; return { token: `t${calls}` }; }, 1000);
const [a, b] = await Promise.all([pre.warm(0), pre.warm(0)]);
assert.equal(calls, 1);
assert.equal(await pre.take(10), "t1");
assert.equal(await pre.take(20), "t2"); // consumed -> fresh mint
pre.warm(30); await Promise.resolve();
assert.equal(await pre.take(5000), "t4"); // expired warm discarded, fresh mint
console.log("test-instant: ok");
