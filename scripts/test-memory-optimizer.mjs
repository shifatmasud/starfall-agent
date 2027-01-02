// Background memory optimization mocks: deterministic first,
// Decision-style classification only for ambiguous pairs, async caps,
// failure leaves memory untouched. No network.
import assert from "node:assert/strict";
import {
  classifyAmbiguousMemories, memoryImportance, memorySimilarity,
  optimizeMemoryDeterministic, scheduleRisk,
} from "../src/memory-optimizer.ts";

const now = Date.UTC(2026, 11, 22);
const R = (id, kind, text, updatedAt, extra = {}) => ({
  id, kind, text, createdAt: updatedAt, updatedAt,
  source: "you said", confidence: 0.9, ...extra,
});

// Near-duplicate: older tombstoned deterministically, newer kept.
{
  const records = [
    R("a", "preference", "Prefers quiet dark theme always", now - 1000),
    R("b", "preference", "Prefers quiet dark theme always please", now),
    R("c", "profile", "Name: Shifat Masud", now),
  ];
  const out = optimizeMemoryDeterministic(records, now);
  assert.equal(out.removedDuplicates, 1);
  assert.equal(out.records.find((r) => r.id === "a").deleted, true);
  assert.ok(!out.records.find((r) => r.id === "b").deleted);
  assert.ok(out.records.find((r) => r.id === "c").importance > 0.8);
}

// Ambiguous pair is not auto-deleted; classifier verdict applies capped.
{
  const records = [
    R("a", "preference", "Prefers tea in the morning at home", now - 1000),
    R("b", "preference", "Prefers coffee in the morning at office", now),
  ];
  const first = optimizeMemoryDeterministic(records, now);
  assert.equal(first.removedDuplicates, 0);
  assert.ok(first.ambiguousPairs.length >= 1, `similarity ${memorySimilarity(records[0].text, records[1].text)}`);
  const classified = await classifyAmbiguousMemories(
    first.records, first.ambiguousPairs,
    async (pairs) => new Map(pairs.map((p) => [`${p.older.id}:${p.newer.id}`, "update"])),
    now);
  assert.equal(classified.removed, 1);
  assert.equal(classified.records.find((r) => r.id === "a").deleted, true);
}

// Classifier failure = keep everything, plainly, no block.
{
  const records = [
    R("a", "preference", "Prefers tea in the morning at home", now - 1000),
    R("b", "preference", "Prefers coffee in the morning at office", now),
  ];
  const first = optimizeMemoryDeterministic(records, now);
  const classified = await classifyAmbiguousMemories(
    first.records, first.ambiguousPairs,
    async () => { throw new Error("classifier down"); }, now);
  assert.equal(classified.removed, 0);
  assert.ok(classified.records.every((r) => !r.deleted));
}

// Importance: profile/correction outrank old episodes; compaction trigger.
{
  const profile = R("p", "profile", "Name: Shifat", now);
  const episode = R("e", "episode", "Went to market once", now - 365 * 86_400_000);
  assert.ok(memoryImportance(profile, now) > memoryImportance(episode, now));
  const many = Array.from({ length: 360 }, (_, i) =>
    R(`m${i}`, "episode", `memory${i} topic${i} detail${i}`, now - i));
  assert.equal(optimizeMemoryDeterministic(many, now).compactionNeeded, true);
}

// Schedule risk stays deterministic; trusted routines skip confirm.
assert.equal(scheduleRisk("send hello to Slack", false), "confirm");
assert.equal(scheduleRisk("send hello to Slack", true), "safe");
assert.equal(scheduleRisk("check calendar", false), "safe");

console.log("memory optimizer mock tests passed");

// Extract -> Decide -> Apply plan with provenance, deterministic first.
{
  const { planMemoryFormation } = await import("../src/memory-optimizer.ts");
  const existing = [
    R("tea", "preference", "Prefers tea in the morning", now - 1000),
    R("name", "profile", "Name: Shifat Masud", now - 1000),
  ];
  const plan = planMemoryFormation(existing, [
    { kind: "preference", text: "Prefers coffee in the morning", sourceMessageId: "m9", sourceChatId: "chat_a" },
    { kind: "profile", text: "Name: Shifat Masud", sourceMessageId: "m10", sourceChatId: "chat_a" },
    { kind: "preference", text: "Likes quiet dark theme", sourceMessageId: "m11", sourceChatId: "chat_a" },
  ], now);
  assert.equal(plan.decisions.length, 3);
  assert.ok(plan.decisions.some((d) => d.action === "UPDATE" && d.targetId === "tea"
    && d.provenance.sourceMessageId === "m9"));
  assert.ok(plan.decisions.some((d) => d.action === "KEEP" && d.targetId === "name"));
  assert.ok(plan.decisions.some((d) => d.action === "ADD"
    && d.provenance.sourceChatId === "chat_a"));
  assert.ok(plan.caps.extracted <= 10 && plan.caps.decisions <= 20);
}
console.log("memory formation plan: all passed");

// Meditate prune (brainmaxxing pattern): facts expired >30d ago are
// tombstoned so they stop syncing/counting forever; recently expired
// and live facts are untouched (grace period, no visible change).
{
  const day = 86_400_000;
  const records = [
    R("old", "preference", "Lives in old flat", now - 90 * day, { validUntil: now - 31 * day }),
    R("recent", "preference", "Visiting family this week", now - day, { validUntil: now - day }),
    R("live", "profile", "Name: Shifat Masud", now),
  ];
  const out = optimizeMemoryDeterministic(records, now);
  assert.equal(out.prunedExpired, 1);
  assert.equal(out.records.find((r) => r.id === "old").deleted, true);
  assert.equal(out.records.find((r) => r.id === "old").text, "");
  assert.ok(!out.records.find((r) => r.id === "recent").deleted);
  assert.ok(!out.records.find((r) => r.id === "live").deleted);
  // Idempotent: second pass prunes nothing more.
  assert.equal(optimizeMemoryDeterministic(out.records, now).prunedExpired, 0);
}
console.log("memory meditate prune: all passed");
