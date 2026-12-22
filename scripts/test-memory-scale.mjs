// Memory at scale — inversion tests: what breaks/loses memory first.
// Tombstone resurrection, cap eviction of core facts, O(n^2) optimizer,
// irrelevant/stale injection, vault bloat from junk fields, clock skew.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selectMemories, selectMemoriesDetailed } from "../src/context-assembly.ts";
import { optimizeMemoryDeterministic, findMemoryPairs } from "../src/memory-optimizer.ts";
import { capMemoryRecords, capTombstoned, sanitizeMemoryRecord } from "../src/memory-policy.ts";
import { sanitizeAccountInput, defaultAccount } from "../api/_account.ts";

const now = Date.UTC(2026, 11, 22, 12);
const R = (id, kind, text, updatedAt, extra = {}) => ({
  id, kind, text, createdAt: updatedAt, updatedAt,
  source: "you said", confidence: 0.9, ...extra,
});

// 1. Cap never evicts tombstones first (deleted must not resurrect),
//    and core profile/correction outlive old episodes.
{
  const records = [
    ...Array.from({ length: 480 }, (_, i) =>
      R(`ep${i}`, "episode", `episode ${i}`, now - i * 1000)),
    ...Array.from({ length: 60 }, (_, i) =>
      R(`gone${i}`, "preference", "", now - 900_000 - i, { deleted: true })),
    R("name", "profile", "Name: Shifat Masud", now - 5_000_000, { importance: 0.95 }),
    R("corr", "correction", "Correction: voice tap only", now - 4_000_000),
  ];
  const capped = capMemoryRecords(records, 500);
  assert.equal(capped.length, 500);
  assert.ok(capped.some((r) => r.id === "name"), "profile survives cap");
  assert.ok(capped.some((r) => r.id === "corr"), "correction survives cap");
  assert.ok(capped.filter((r) => r.deleted).length >= 50,
    `tombstones retained, got ${capped.filter((r) => r.deleted).length}`);
}
// Generic tombstone cap (thread/schedules/connectors share the law):
// delete markers survive even when they are the oldest rows.
{
  const rows = [
    ...Array.from({ length: 100 }, (_, i) => ({ id: `m${i}`, updatedAt: now - i, deleted: false })),
    { id: "chat-delete:old", updatedAt: now - 9_000_000, deleted: true },
    { id: "gone1", updatedAt: now - 8_000_000, deleted: true },
  ];
  const capped = capTombstoned(rows, 50);
  assert.equal(capped.length, 50);
  assert.ok(capped.some((r) => r.id === "chat-delete:old"), "chat-delete marker survives");
  assert.ok(capped.some((r) => r.id === "gone1"), "tombstone survives");
}

// 2. Relevance gate: an unrelated query injects core truth only,
//    never 12 random episodes. Empty query (Live start) keeps core+recent.
{
  const records = [
    R("name", "profile", "Name: Shifat Masud", now - 1000, { importance: 0.95 }),
    R("quiet", "preference", "Prefers quiet dark theme", now - 2000, { importance: 0.9 }),
    ...Array.from({ length: 100 }, (_, i) =>
      R(`ep${i}`, "episode", `went to market ${i} bought rice`, now - i * 1000)),
  ];
  const sel = selectMemories(records, "quantum zebra xyzzy", { now });
  assert.ok(sel.length <= 4, `irrelevant query picks ${sel.length}`);
  assert.ok(sel.every((r) => r.kind === "profile" || r.kind === "preference" || r.kind === "correction"));
  const relevant = selectMemories(records, "market rice", { now });
  assert.ok(relevant.some((r) => r.kind === "episode"), "relevant episode still recalled");
  // Light stemming: plural/verb forms match.
  const stem = selectMemories(
    [R("v", "preference", "Prefers voice replies", now)], "voices replying", { now });
  assert.equal(stem.length, 1, "stemmed match recalled");
}

// 3. Temporal validity (Zep pattern): superseded fact never injected,
//    even if the correction is later deleted.
{
  const records = [
    R("old", "preference", "Prefers tea every morning", now - 10_000,
      { validUntil: now - 5_000, supersededBy: "new" }),
    R("new", "preference", "Prefers coffee every morning", now - 5_000),
  ];
  const { memories, dropped } = selectMemoriesDetailed(records, "morning drink tea coffee", { now });
  assert.ok(!memories.some((r) => r.id === "old"), "expired fact excluded");
  assert.ok(dropped.some((d) => d.id === "old" && d.reason === "superseded"));
}

// 4. Optimizer is not O(n^2) tokenization: 500 records, weak-phone budget.
{
  const records = Array.from({ length: 500 }, (_, i) => R(`r${i}`,
    i % 7 ? "episode" : "preference",
    `topic${i % 50} detail${i} voice theme quiet morning routine person${i % 30}`,
    now - i));
  const t = performance.now();
  const out = optimizeMemoryDeterministic(records, now);
  const ms = performance.now() - t;
  assert.ok(ms < 120, `optimize 500 took ${Math.round(ms)}ms`);
  assert.ok(Array.isArray(out.ambiguousPairs));
  const t2 = performance.now();
  for (let i = 0; i < 20; i++) selectMemories(records, "voice theme", { now });
  const ms2 = performance.now() - t2;
  assert.ok(ms2 < 200, `select x20 took ${Math.round(ms2)}ms`);
  // Pair finder still finds the real duplicate among noise.
  const pairs = findMemoryPairs([
    ...records.slice(0, 200),
    R("dup-a", "preference", "Prefers quiet dark theme always", now - 1000),
    R("dup-b", "preference", "Prefers quiet dark theme always please", now),
  ]);
  assert.ok(pairs.some((p) => p.verdict === "duplicate"
    && [p.older.id, p.newer.id].includes("dup-a")), "duplicate found via index");
}

// 5. Server sanitize: junk fields cannot bloat the vault, future
//    timestamps clamp (clock-skewed record must not win forever),
//    kinds/sources whitelisted, temporal fields preserved.
{
  const clean = sanitizeMemoryRecord({
    id: "x".repeat(300), kind: "hacker", text: "hello " + "y".repeat(900),
    createdAt: now + 10 * 365 * 86_400_000, updatedAt: now + 10 * 365 * 86_400_000,
    source: "evil", confidence: 99, importance: -5,
    validUntil: now + 1000, supersededBy: "mem_1",
    junk: "z".repeat(100_000), nested: { big: "q".repeat(50_000) },
  }, now);
  assert.ok(clean.id.length <= 100 && clean.text.length <= 500);
  assert.equal(clean.kind, "preference");
  assert.ok(clean.updatedAt <= now && clean.createdAt <= now, "future clamped");
  assert.ok(clean.confidence <= 1 && clean.importance >= 0);
  assert.equal(clean.supersededBy, "mem_1");
  assert.ok(!("junk" in clean) && !("nested" in clean), "junk stripped");
  assert.ok(JSON.stringify(clean).length < 1200, "record bounded");

  const base = defaultAccount(now);
  const saved = sanitizeAccountInput({
    records: [R("a", "profile", "Name: Shifat", now, { junk: "z".repeat(50_000) })],
    thread: [
      ...Array.from({ length: 700 }, (_, i) => ({
        id: `t${i}`, chatId: "c1", role: "user", text: `msg ${i}`,
        createdAt: now - i, updatedAt: now - i,
      })),
      { id: "chat-delete:c0", chatId: "c0", role: "user", text: "",
        createdAt: now - 9_000_000, updatedAt: now - 9_000_000, deleted: true },
    ],
  }, base);
  assert.ok(!("junk" in saved.records[0]), "account sanitize strips junk");
  assert.ok(saved.thread.length <= 650);
  assert.ok(saved.thread.some((m) => m.id === "chat-delete:c0"),
    "thread delete marker survives server cap");
}

// 6. Write path prevents duplicates at the source (Mem0 ADD/UPDATE):
//    addMemory + MCP remember must not blindly unshift near-duplicates.
{
  const memory = readFileSync(new URL("../src/memory.ts", import.meta.url), "utf8");
  const mcp = readFileSync(new URL("../api/mcp-server.ts", import.meta.url), "utf8");
  assert.match(memory, /memorySimilarity|nearDuplicate/, "addMemory near-dupe gate");
  assert.match(memory, /supersededBy/, "correction marks temporal supersession");
  assert.match(memory, /capMemoryRecords/, "client cap policy wired");
  assert.match(mcp, /selectMemories/, "MCP recall uses ranked retrieval, not substring");
  assert.doesNotMatch(mcp, /payload\.records\.unshift/, "MCP remember dedupes at source");
}

console.log("memory-scale inversion: all passed");

// 7. Muse-memory patterns: daily background consolidation (server,
//    PWA closed) + forget must not resurrect via past-chat snippets.
{
  const { consolidateRecords, forgottenTokenHashes } =
    await import("../src/memory-policy.ts");
  const { assembleMemoryFirstContext } = await import("../src/context-assembly.ts");
  const dupes = [
    R("a", "preference", "Prefers quiet dark theme always", now - 1000),
    R("b", "preference", "Prefers quiet dark theme always please", now),
    R("c", "profile", "Name: Shifat Masud", now, { junk: "z".repeat(9999) }),
  ];
  const out = consolidateRecords(dupes, now);
  assert.equal(out.removedDuplicates, 1);
  assert.ok(out.records.find((r) => r.id === "a").deleted);
  assert.ok(!("junk" in out.records.find((r) => r.id === "c")));
  assert.ok(out.records.every((r) => typeof r.importance === "number"));

  const forgotten = R("gone", "preference", "", now, {
    deleted: true, forgottenTokens: forgottenTokenHashes("Prefers tea every morning"),
  });
  const ctx = assembleMemoryFirstContext({
    records: [forgotten, R("name", "profile", "Name: Shifat", now)],
    thread: [
      { id: "old1", chatId: "chat_old", role: "user", text: "I prefers tea every morning please", createdAt: now - 9000, updatedAt: now - 9000 },
      { id: "cur1", chatId: "chat_now", role: "user", text: "morning drink?", createdAt: now, updatedAt: now },
    ],
    query: "morning tea", lane: "text", now, activeChatId: "chat_now",
  });
  assert.ok(!ctx.combined.includes("prefers tea every morning"),
    "forgotten fact does not resurrect from past chats");
  const cron = readFileSync(new URL("../api/cron.ts", import.meta.url), "utf8");
  assert.match(cron, /consolidateAll/, "daily cron consolidates memory server-side");
}
console.log("muse-pattern memory: all passed");
