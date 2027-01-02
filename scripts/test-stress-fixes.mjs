import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { geminiTextReply } from "../api/_gemini-text.ts";
import { selectMemories } from "../api/_context-assembly.ts";
import { relevantUpsyApps, isSelfUpsyApp } from "../api/_upsy-apps.ts";
import { parseSchedule } from "../api/_schedule.ts";
import { sanitizeAccountInput, sanitizeToolIndex } from "../api/_account.ts";
import { fixMojibake } from "../api/_text.ts";
import { routeAndExecuteServer } from "../api/_dispatch.ts";

const contents = [{ role: "user", parts: [{ text: "hello" }] }];
const ok = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const replyBody = (t) => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text: t }] } }] });

// Model: thinking off by default (dynamic thinking timed out 25s on hello)
{
  const bodies = [];
  const out = await geminiTextReply({ key: "k", model: "gemini-flash-latest", system: "s", contents,
    generation: { maxOutputTokens: 512 },
    fetchImpl: async (_u, init) => { bodies.push(JSON.parse(init.body)); return ok(replyBody("hi")); } });
  assert.equal(out.reply, "hi");
  assert.deepEqual(bodies[0].generationConfig.thinkingConfig, { thinkingLevel: "minimal" }, "flash alias: minimal first, no probe");
  assert.ok(bodies[0].generationConfig.maxOutputTokens <= 1024, "no 2048 floor when thinking off");
}
// Model alias rejects budget (Gemini 3): retry thinkingLevel minimal, then none
{
  const bodies = [];
  const out = await geminiTextReply({ key: "k", model: "gemini-flash-latest", system: "s", contents,
    fetchImpl: async (_u, init) => { bodies.push(JSON.parse(init.body));
      return bodies.length === 1 ? ok({ error: { status: "INVALID_ARGUMENT", message: "thinkingLevel not supported" } }, 400) : ok(replyBody("hi")); } });
  assert.equal(out.reply, "hi");
  assert.deepEqual(bodies[1].generationConfig.thinkingConfig, { thinkingBudget: 0 });
}

// Memory: exact unique token ranks first over pinned preferences
{
  const now = Date.now();
  const records = [
    { id: "p1", kind: "preference", text: "You must use upsy mcp always for starfall", createdAt: now, updatedAt: now, confidence: 0.9 },
    { id: "p2", kind: "profile", text: "Upsy app my phone starfall connected", createdAt: now, updatedAt: now, confidence: 0.9 },
    { id: "e1", kind: "episode", text: "stress marker zxqw1234 exact marker", createdAt: now, updatedAt: now, confidence: 0.8 },
  ];
  const found = selectMemories(records, "zxqw1234", { limit: 6 });
  assert.equal(found[0]?.id, "e1", `exact first, got ${found.map((r) => r.id)}`);
}

// Agent self-loop: Starfall's own Upsy app never routable
{
  assert.equal(isSelfUpsyApp({ id: "mcp-x", name: "Starfall", description: "starfall.page" }), true);
  assert.equal(isSelfUpsyApp({ id: "mcp-y", name: "Gmail", description: "mail" }), false);
  const apps = [
    { id: "mcp-x", name: "Starfall", description: "starfall.page mcp" },
    { id: "mcp-y", name: "Gmail", description: "mail" },
  ];
  assert.ok(!relevantUpsyApps(apps, "list starfall connectors tool").some((a) => a.name === "Starfall"));
  const dispatch = readFileSync(new URL("../api/_dispatch.ts", import.meta.url), "utf8");
  assert.match(dispatch, /starfall_/, "dispatch excludes own tools");
}

// Schedule: tomorrow 9am Asia/Dhaka parsed, nextRun set, confirmation words
{
  const now = Date.UTC(2026, 11, 25, 18, 30); // 2026-12-26 00:30 Dhaka
  const parsed = parseSchedule("Tomorrow at 9am stress test cleanup", { now, timezone: "Asia/Dhaka" });
  assert.ok(parsed, "parsed");
  assert.equal(parsed.onceAt, Date.UTC(2026, 11, 27, 3, 0), "2026-12-27 09:00 Dhaka");
  assert.equal(parsed.nextRunAt, parsed.onceAt);
  assert.match(parsed.describe, /Dec 27/);
  assert.match(parsed.describe, /9:00 AM/);
  assert.equal(parseSchedule("do something sometime", { now, timezone: "Asia/Dhaka" }), null, "no time, no guess");
  const daily = parseSchedule("every day 9am open whatsapp", { now, timezone: "Asia/Dhaka" });
  assert.equal(daily.recurrence, "daily");
  assert.ok(daily.nextRunAt > now);
}

// Chats: normal words token/secret preserved, real secret assignment tombstoned
{
  const base = { settings: { memoryEnabled: true, scheduling24Enabled: true, schedulesPaused: false, timezone: "Asia/Dhaka", quietStart: "21:30", quietEnd: "06:30", prefs: {} },
    records: [], schedules: [], messages: [], thread: [], connectors: [], toolIndex: { updatedAt: 0, cards: [] }, activeChat: { id: "", updatedAt: 0 } };
  const out = sanitizeAccountInput({ thread: [
    { id: "m1", chatId: "c1", role: "user", text: "token ranking and secret handling bug", createdAt: 1, updatedAt: 1 },
    { id: "m2", chatId: "c1", role: "user", text: "api key: abcdefghijklmnop", createdAt: 2, updatedAt: 2 },
  ] }, base);
  assert.equal(out.thread.find((m) => m.id === "m1").deleted, false);
  assert.match(out.thread.find((m) => m.id === "m1").text, /token ranking/);
  assert.equal(out.thread.find((m) => m.id === "m2").deleted, true);
  const gemini = readFileSync(new URL("../api/gemini.ts", import.meta.url), "utf8");
  assert.match(gemini, /account\.thread/, "text lane persists thread");
  assert.match(gemini, /writeAccount/, "text lane writes account");
}

// Connectors/schedule MCP output: ASCII, no flat duplicate tool list, parser used
{
  const mcp = readFileSync(new URL("../api/mcp-server.ts", import.meta.url), "utf8");
  assert.match(mcp, /parseSchedule\(/, "MCP schedule uses parser");
  assert.ok(!mcp.includes("tools.slice(0, 60).map"), "no duplicate flat tool list");
  assert.ok(!/·|—/.test(mcp.split("starfall_connectors_list")[1].split("starfall_agent_run")[0]), "connectors ASCII only");
}
// Mojibake stored source: Upsy double-encoded text repaired at ingest
{
  assert.equal(fixMojibake("Gmail \u00e2\u20ac\u201d search \u00c2\u00b7 tools"), "Gmail \u2014 search \u00b7 tools");
  assert.equal(fixMojibake("plain ascii"), "plain ascii");
  const idx = sanitizeToolIndex({ cards: [{ serverId: "u", serverName: "Upsy \u00c2\u00b7 Gmail", tool: "search", description: "mail \u00e2\u20ac\u201d search", args: "", destructive: false }] }, { updatedAt: 0, cards: [] });
  assert.ok(!/\u00e2|\u00c2/.test(JSON.stringify(idx)), "toolIndex repaired");
}
// Agent: list connectors is internal, never nested clarify
{
  const profile = { servers: [{ id: "upsy", name: "Upsy", url: "https://upsy.ai/connect", scopes: ["read"], tools: [{ name: "app_tools", scope: "read", allowed: true }] }], routeCache: [] };
  const out = await routeAndExecuteServer(profile, "list my connectors", { call: async () => { throw new Error("must not call"); } });
  assert.equal(out.kind, "done"); assert.match(out.result, /Upsy - connected/);
}
// Model: accepted thinking variant cached per model (no re-probe)
{
  const bodies = [];
  const fetchImpl = async (_u, init) => { bodies.push(JSON.parse(init.body));
    return bodies.length === 1 ? ok({ error: { message: "thinkingBudget not supported" } }, 400) : ok(replyBody("hi")); };
  await geminiTextReply({ key: "k", model: "cache-model-x", system: "s", contents, fetchImpl });
  const before = bodies.length;
  await geminiTextReply({ key: "k", model: "cache-model-x", system: "s", contents, fetchImpl });
  assert.equal(bodies.length, before + 1, "second call single attempt");
  assert.deepEqual(bodies.at(-1).generationConfig.thinkingConfig, { thinkingBudget: 0 }, "cached accepted variant");
}
// Pause-all resume must survive sync (audit 2027-01-02): the merge is
// last-write-wins by schedulesPausedAt, never an OR that flips Resume
// back to paused; server keeps the stamp through sanitize.
{
  const memory = readFileSync(new URL("../src/memory.ts", import.meta.url), "utf8");
  assert.ok(!/scheduling24ExplicitOff: !scheduling24,\n\s+schedulesPaused:/.test(memory),
    "settings take the LWW winner, not a direct OR merge");
  assert.match(memory, /localPausedAt > remotePausedAt/, "pause-all merge is last-write-wins");
  assert.match(memory, /schedulesPausedAt: settings\.schedulesPausedAt/, "stamp pushed to server");
  const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.equal((app.match(/schedulesPausedAt: Date\.now\(\)/g) || []).length, 2,
    "both pause-all writers stamp the change");
  const base = { settings: { memoryEnabled: true, scheduling24Enabled: true, schedulesPaused: true, schedulesPausedAt: 100, timezone: "Asia/Dhaka", quietStart: "21:30", quietEnd: "06:30", prefs: {} },
    records: [], schedules: [], messages: [], thread: [], connectors: [], activeChat: { id: "", updatedAt: 0 }, toolIndex: { updatedAt: 0, cards: [] } };
  const out = sanitizeAccountInput({ settings: { schedulesPaused: false, schedulesPausedAt: 200 } }, base);
  assert.equal(out.settings.schedulesPaused, false, "resume stored");
  assert.equal(out.settings.schedulesPausedAt, 200, "resume stamp stored");
  assert.match(memory, /storedAt > incomingAt[\s\S]{0,200}schedulesPaused: state\.settings\.schedulesPaused/,
    "stale whole-settings save cannot revert a newer pause/resume");
}
console.log("stress fixes ok");
