// Memory-first context law (Shifat, 2026-12-22 09:49 Dhaka):
// "Any models must read memories first on chat thread."
// Every lane — Live voice, flash text, Decision background,
// scheduled/background agents — assembles relevant saved memories
// FIRST, then the current chat thread, then the current request.
// No network, no secrets.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  assembleMemoryFirstContext, selectMemories, threadWindow,
  MEMORY_FIRST_LAW,
} from "../src/context-assembly.ts";

const now = Date.UTC(2026, 11, 22, 3, 49);
const R = (id, kind, text, updatedAt, extra = {}) => ({
  id, kind, text, createdAt: updatedAt, updatedAt,
  source: "you said", confidence: 0.9, ...extra,
});
const M = (id, role, text, createdAt, extra = {}) => ({
  id, role, text, createdAt, updatedAt: createdAt, ...extra,
});

const records = [
  R("name", "profile", "Name: Shifat Masud", now - 90_000, { importance: 0.95 }),
  R("quiet", "preference", "Prefers quiet dark theme, no loud UI", now - 80_000, { importance: 0.9 }),
  R("corr", "correction", "Correction: voice starts only on voice-button tap, never auto", now - 1_000, { importance: 0.9 }),
  R("old", "preference", "Prefers voice auto-start on load", now - 900_000),
  R("gone", "preference", "Prefers deleted thing", now, { deleted: true }),
  R("secret", "preference", `api key is ${"AI"+"za"}SyD1234567890abcdefghij`, now),
  R("priv", "place", "Private MCP at https://secret.example.internal/mcp?token=abc123456789", now),
  R("tea", "routine", "Drinks tea in the morning", now - 70_000),
];
const thread = [
  M("m1", "user", "Make the theme quieter please", now - 60_000),
  M("m2", "assistant", "Done, quieter now.", now - 59_000),
  M("m3", "user", "And voice?", now - 5_000),
];

// Order law: memories block strictly before thread block, both labelled.
{
  const ctx = assembleMemoryFirstContext({
    records, thread, query: "voice button tap theme", lane: "text", now,
  });
  assert.ok(ctx.combined.indexOf("MEMORIES FIRST") >= 0);
  assert.ok(ctx.combined.indexOf("MEMORIES FIRST") < ctx.combined.indexOf("CHAT THREAD"));
  assert.ok(ctx.combined.indexOf("Shifat Masud") < ctx.combined.indexOf("Make the theme"));
  assert.match(ctx.combined, /read the saved memories below first/i);
  // Relevant + correction wins over older contradicting preference order:
  // correction appears, deleted/secret/private never appear.
  assert.match(ctx.memoryText, /voice-button tap/);
  assert.doesNotMatch(ctx.combined, /deleted thing|SyD1234|secret\.example|token=/);
  assert.ok(ctx.stats.memoryCount >= 3 && ctx.stats.threadCount === 3);
  assert.ok(ctx.stats.estimatedTokens < 700, `tokens ${ctx.stats.estimatedTokens}`);
  // Stable prefix = law + memories (cacheable); dynamic = thread last.
  assert.ok(ctx.stablePrefix.includes("MEMORIES FIRST"));
  assert.ok(!ctx.stablePrefix.includes("Make the theme"));
  assert.ok(ctx.dynamicSuffix.includes("CHAT THREAD"));
  assert.equal(ctx.cacheKey, assembleMemoryFirstContext({
    records, thread: [], query: "voice button tap theme", lane: "text", now,
  }).cacheKey, "cache key depends on memory prefix, not thread");
}

// Every lane gets the same law + order.
for (const lane of ["live", "text", "decision", "background"]) {
  const ctx = assembleMemoryFirstContext({ records, thread, query: "theme", lane, now });
  assert.ok(ctx.combined.startsWith(MEMORY_FIRST_LAW.slice(0, 40)), lane);
  assert.ok(ctx.combined.indexOf("MEMORIES FIRST") < ctx.combined.indexOf("CHAT THREAD"), lane);
}

// Memory disabled = no memories, thread still after the (empty) law block.
{
  const ctx = assembleMemoryFirstContext({
    records, thread, query: "theme", lane: "text", now, memoryEnabled: false,
  });
  assert.doesNotMatch(ctx.combined, /Shifat Masud/);
  assert.match(ctx.combined, /memory is off/i);
  assert.match(ctx.combined, /Make the theme/);
}

// Caps: huge memory/thread stay bounded, newest thread kept, pairs atomic.
{
  const many = Array.from({ length: 200 }, (_, i) =>
    R(`r${i}`, "episode", `Episode ${i} ${"x".repeat(120)}`, now - i * 1000));
  const sel = selectMemories(many, "episode", { now });
  assert.ok(sel.length <= 12);
  assert.ok(sel.reduce((n, r) => n + r.text.length, 0) <= 1800);
  const msgs = Array.from({ length: 100 }, (_, i) =>
    M(`t${i}`, i % 2 ? "assistant" : "user", `msg ${i} ${"y".repeat(200)}`, now + i));
  const win = threadWindow(msgs);
  assert.ok(win.length <= 20);
  assert.ok(win.reduce((n, m) => n + m.text.length, 0) <= 3000);
  assert.equal(win[0].role, "user", "window never starts mid-exchange");
  assert.equal(win.at(-1).id, "t99", "newest kept");
}

// Clear marker + tombstones honoured in thread window.
{
  const win = threadWindow([
    M("a", "user", "old chat", now - 10_000),
    M("thread-clear:guest", "assistant", "", now - 5_000, { deleted: true }),
    M("b", "user", "new chat", now),
  ]);
  assert.deepEqual(win.map((m) => m.id), ["b"]);
}

// Wiring guards: every model lane actually uses the assembler.
{
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const live = readFileSync(new URL("../src/live.ts", import.meta.url), "utf8");
  const apiGemini = readFileSync(new URL("../api/gemini.ts", import.meta.url), "utf8");
  const decideApi = readFileSync(new URL("../api/_decide.ts", import.meta.url), "utf8");
  const cron = readFileSync(new URL("../api/cron/_run.ts", import.meta.url), "utf8");
  assert.match(app, /assembleMemoryFirstContext/, "App lanes assemble memory-first");
  assert.match(live, /MEMORIES FIRST|memoryFirst/, "Live instruction is memory-first");
  assert.match(apiGemini, /assembleMemoryFirstContext/, "server text lane assembles from account vault");
  assert.match(apiGemini, /readAccount/, "server text reads server memories, not client context");
  assert.match(decideApi, /assembleMemoryFirstContext/, "Decision lane gets memories first");
  assert.match(cron, /assembleMemoryFirstContext/, "scheduled/background lane gets memories first");
  // No lane may send thread/current request before memories: the old
  // capability-before-memory Live order must be gone.
  assert.ok(live.indexOf("memoryFirst") < live.indexOf("capabilitySummary")
    || !live.includes("Connected tools now: ${opts.capabilitySummary}`\n          : \"\") +"),
  "Live memory before capability summary");
}

console.log("memory-first: all passed");

// Memoh-pattern gaps: typed fragments, conflict, compaction frontier, telemetry.
{
  const longThread = Array.from({ length: 40 }, (_, i) => M(
    `c${i}`, i % 2 ? "assistant" : "user",
    i === 2 ? "Decision: launch Starfall only when I clearly say post" :
      i === 4 ? "Open task: verify voice on Galaxy M02s" :
      `ordinary turn ${i} ${"detail ".repeat(18)}`,
    now + i * 1000, { chatId: "chat_main" }));
  const ctx = assembleMemoryFirstContext({
    records, thread: longThread, query: "voice tap launch post", lane: "decision", now,
    activeChatId: "chat_main",
  });
  assert.ok(Array.isArray(ctx.fragments), "typed fragments exposed");
  assert.deepEqual(ctx.fragments.map((f) => f.slot),
    ["law", "memory", "summary", "thread", "past-chats"]);
  assert.ok(ctx.fragments.every((f) => f.trust && f.charBudget > 0
    && f.usedChars <= f.charBudget && Array.isArray(f.sourceIds)));
  assert.ok(!ctx.memoryText.includes("voice auto-start on load"),
    "newer correction supersedes conflicting older memory in context");
  assert.ok(ctx.stats.dropped.some((d) => d.id === "old" && d.reason === "superseded"));
  assert.match(ctx.dynamicSuffix, /SESSION SUMMARY/);
  assert.match(ctx.dynamicSuffix, /launch Starfall only when I clearly say post/);
  assert.match(ctx.dynamicSuffix, /verify voice on Galaxy M02s/);
  assert.ok(ctx.compaction.coveredThroughMessageId);
  assert.ok(ctx.compaction.sourceHash && ctx.compaction.messageCount > 0);
  assert.ok(ctx.stats.fragmentTokens.memory > 0);
  assert.ok(ctx.stats.dynamicHash && ctx.stats.dynamicHash !== ctx.cacheKey);
  assert.ok(ctx.stats.estimatedTokens <= 900, `decision tokens ${ctx.stats.estimatedTokens}`);
}
// Edit/forget failure honesty (audit 2027-01-02): a failed on-device
// write must never read as saved/forgotten. Forget-all used to log
// "Forgot everything" before the write landed, single Forget and edit
// Save swallowed the rejection, and persist() mutated the cache before
// the write so a failed Forget vanished in-session then returned.
{
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  const mem = readFileSync(new URL("../src/memory.ts", import.meta.url), "utf8");
  assert.ok(app.includes("could not save that just now. It is not remembered yet"),
    "add save failure honest (saveFact catches the write rejection)");
  assert.ok(app.includes("could not save that edit"), "edit save failure honest");
  assert.ok(app.includes("could not forget that just now"), "single forget failure honest");
  assert.ok(app.includes("could not forget everything just now"), "forget-all failure honest");
  assert.ok(!app.includes('void deleteMemory(r.id).then(touchMemory);'), "single forget not fire-and-forget");
  // Forget-from-editor stranding (audit 2027-01-02 19:49): Forget
  // lives inside the editor; forgetting the edited memory left
  // editMemId set with no editor on screen, so "Forget everything"
  // (hidden while editMemId) never came back. The editor state
  // must close when its record leaves the visible list.
  assert.match(app, /if \(editMemId && memory && !visibleRecords\(memory\.records\)\.some\(\(r\) => r\.id === editMemId\)\) \{\s*setEditMemId\(null\);/,
    "editor state closes when its record is forgotten");
  assert.ok(!app.includes('void forgetEverything().then(touchMemory);'), "forget-all not fire-and-forget");
  assert.match(mem, /catch \(e\) \{ if \(cache === state\) cache = previous; throw e; \}/,
    "failed persist restores previous cache");
  // Voice forget doors (audit 17:49): internal_forget,
  // internal_forget_everything, voice auto-forget, demo plain-words
  // forget and memory undo must catch the same storage rejection and
  // speak the Settings honest sentence, never silent/unhandled.
  const honestForget = "Starfall could not forget that just now. It is still saved; try again in a moment.";
  assert.ok(app.split(honestForget).length - 1 >= 5,
    "every forget door speaks the honest failure sentence");
  assert.ok(app.split("Starfall could not forget everything just now. Your memories are still saved; try again in a moment.").length - 1 >= 2,
    "voice forget-everything failure honest too");
  assert.ok(!app.includes("if (!lastSavedId) return { error: \"Nothing just remembered to undo.\" };\n        touchMemory(await deleteMemory(lastSavedId));"),
    "memory undo not uncaught");
  // Schedule row failure honesty (audit 17:57): Delete announced
  // "Deleted" before the write landed and pause/snooze/trusted/
  // always-on/pause-all swallowed the rejection, so a safety toggle
  // could silently never change on a full/busy device.
  assert.ok(app.includes("could not delete that schedule just now. It is still scheduled"),
    "schedule delete failure honest, no claim before write");
  assert.ok(app.includes("could not change that schedule just now. It is unchanged"),
    "schedule row action failure honest");
  assert.ok(app.includes("could not restore that schedule just now"),
    "schedule undo failure honest");
  assert.ok(app.includes("Schedules are unchanged; try again in a moment"),
    "pause-all failure honest");
  assert.ok(!app.includes("announceDeletedSchedule(schedule);\n                                            void upsertSchedule"),
    "settings delete not claim-first fire-and-forget");
  assert.ok(!app.includes("onClick={() => void upsertSchedule({ ...schedule, trusted:"),
    "trusted toggle not fire-and-forget");
  // Account-delete local-save honesty (audit 2027-01-02): cloud DELETE
  // lands, then the local cloud-off save can fail. The old code showed
  // the raw storage error and left cloud ON, so sync resurrected the
  // deleted data. Both doors (Settings + voice) share one helper;
  // cloud-off cache is kept even when the write fails.
  assert.ok(app.includes("could not save the cloud-off setting on this device just now"),
    "account delete partial failure spoken honestly");
  assert.ok(app.split("deleteAccountHonest()").length - 1 >= 2,
    "settings and voice delete share the honest helper");
  assert.ok(!app.includes('void deleteAccountData()\n                                      .then(async () => {'),
    "settings delete not raw-error catch");
  assert.match(mem, /export async function saveCloudOffAfterAccountDelete/,
    "cloud-off save keeps in-session cache on write failure");
}
console.log("memoh-pattern context: all passed");
