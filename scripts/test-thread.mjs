// Mock-only persistent thread tests. No DOM, network, or timers.
import assert from "node:assert/strict";
import {
  MAX_THREAD_MESSAGES,
  chatSessions,
  clearThreadMarker,
  deleteChatMessages,
  mergeThreadMessages,
  parseThreadState,
  relevantPastChatContext,
  restoreDeletedChat,
  sanitizeThread,
  searchChatSessions,
  serializeThread,
  threadStorageKey,
  visibleThreadMessages,
} from "../src/thread.ts";

const msg = (id, text, at, extra = {}) => ({
  id, role: "user", text, createdAt: at, updatedAt: at, deviceId: "dev_a", ...extra,
});

// Per-account local keys: accounts never share a thread slot.
assert.equal(threadStorageKey("shifatmasud"), "starfall.thread.v1.shifatmasud");
assert.equal(threadStorageKey(""), "starfall.thread.v1.guest");
assert.notEqual(threadStorageKey("alice"), threadStorageKey("bob"));

// Save/restore round-trip, chronological, attachment preview URLs stripped.
const saved = serializeThread([
  msg("m2", "second", 200, { role: "assistant" }),
  msg("m1", "first", 100, {
    attachments: [{ name: "a.png", size: 12, kind: "image", previewUrl: "blob:secret", note: "ok" }],
  }),
]);
assert.ok(!saved.includes("blob:secret"));
const restored = parseThreadState(saved);
assert.deepEqual(restored.map((m) => m.id), ["m1", "m2"]);
assert.deepEqual(restored[0].attachments, [{ name: "a.png", size: 12, kind: "image", note: "ok" }]);
assert.deepEqual(parseThreadState("not json"), []);
assert.deepEqual(parseThreadState(null), []);

// Cross-device merge: union by id, last-write-wins, tombstone wins when newer.
const merged = mergeThreadMessages(
  [msg("m1", "hello", 100), msg("m2", "from phone", 300)],
  [msg("m1", "", 400, { deleted: true }), msg("m3", "from pc", 200, { role: "assistant" })],
);
assert.deepEqual(visibleThreadMessages(merged).map((m) => m.id), ["m3", "m2"]);

// New chat clear marker hides older messages from any device, even ones
// this device had never seen; messages after the clear stay visible.
const cleared = mergeThreadMessages(
  [clearThreadMarker("shifatmasud", 500, "dev_a")],
  [msg("old", "before clear", 100), msg("new", "after clear", 600)],
);
assert.deepEqual(visibleThreadMessages(cleared).map((m) => m.id), ["new"]);

// Secrets are never persisted/synced: they become empty tombstones.
const secret = sanitizeThread([msg("s1", "my api key is AIzaSyD1234567890abcdef", 100)]);
assert.equal(secret[0].deleted, true);
assert.equal(secret[0].text, "");
assert.ok(!serializeThread(secret).includes("AIza"));

// Caps: newest MAX_THREAD_MESSAGES kept, text capped.
const many = Array.from({ length: MAX_THREAD_MESSAGES + 25 }, (_, i) =>
  msg(`m${i}`, "x".repeat(9000), i + 1));
const capped = sanitizeThread(many);
assert.ok(capped.length <= MAX_THREAD_MESSAGES);
assert.equal(capped[capped.length - 1].id, `m${MAX_THREAD_MESSAGES + 24}`);
assert.ok(capped.every((m) => m.text.length <= 4000));

// Past chats: many chats derive sessions, newest first, titled by
// first user message; opening one shows only its messages.
const chats = sanitizeThread([
  msg("a1", "Plan my Dhaka trip", 1000, { chatId: "chat_a" }),
  msg("a2", "Quiet plan here", 1100, { chatId: "chat_a", role: "assistant" }),
  msg("b1", "Explain MCP servers", 2000, { chatId: "chat_b" }),
  msg("b2", "Tools connect", 2100, { chatId: "chat_b", role: "assistant" }),
]);
const sessions = chatSessions(chats);
assert.deepEqual(sessions.map((x) => x.id), ["chat_b", "chat_a"]);
assert.equal(sessions[1].title, "Plan my Dhaka trip");
assert.deepEqual(visibleThreadMessages(chats, "chat_a").map((m) => m.id), ["a1", "a2"]);
// Reload/second session: serialize -> parse keeps every chat; merging
// a second device copy keeps both chats and the newer message.
const reloaded = parseThreadState(serializeThread(chats));
assert.equal(chatSessions(reloaded).length, 2);
const secondDevice = mergeThreadMessages(reloaded, [
  msg("b3", "More on MCP", 3000, { chatId: "chat_b" }),
]);
assert.equal(chatSessions(secondDevice)[0].messageCount, 3);
// Search matches title and message text, every word required.
assert.deepEqual(searchChatSessions(sessions, "dhaka").map((x) => x.id), ["chat_a"]);
assert.deepEqual(searchChatSessions(sessions, "quiet plan").map((x) => x.id), ["chat_a"]);
assert.deepEqual(searchChatSessions(sessions, "dhaka mcp"), []);
// Delete one chat: gone locally, and a stale device copy merged later
// cannot resurrect it (chat-delete marker).
const afterDelete = deleteChatMessages(chats, "chat_a", 5000, "dev_a");
assert.deepEqual(chatSessions(afterDelete).map((x) => x.id), ["chat_b"]);
const resurrect = mergeThreadMessages(afterDelete, chats);
assert.deepEqual(chatSessions(resurrect).map((x) => x.id), ["chat_b"]);
// Undo a chat delete merges into the CURRENT thread: work done after
// the delete (a newer message, a second chat delete) must survive,
// and the restored chat must beat its own delete marker/tombstones.
const afterSecondDelete = deleteChatMessages(
  [...afterDelete, msg("b3", "Newer work after delete", 6000, { chatId: "chat_b" })],
  "chat_b", 7000, "dev_a");
const undone = restoreDeletedChat(afterSecondDelete, chats, "chat_a", 8000);
assert.deepEqual(chatSessions(undone).map((x) => x.id), ["chat_a"],
  "undo restores chat_a only; the second delete (chat_b) stays deleted");
assert.deepEqual(visibleThreadMessages(undone, "chat_a").map((m) => m.id), ["a1", "a2"]);
const undoneKeepingWork = restoreDeletedChat(
  [...afterDelete, msg("b3", "Newer work after delete", 6000, { chatId: "chat_b" })],
  chats, "chat_a", 8000);
assert.ok(visibleThreadMessages(undoneKeepingWork).some((m) => m.id === "b3"),
  "undo must not lose a message written after the delete");
assert.deepEqual(chatSessions(undoneKeepingWork).map((x) => x.id).sort(),
  ["chat_a", "chat_b"]);
// Legacy cleared thread stays hidden; post-clear legacy is one chat.
const legacy = sanitizeThread([
  clearThreadMarker("shifatmasud", 500, "dev_a"),
  msg("old", "before clear", 100),
  msg("new", "after clear", 600),
]);
assert.deepEqual(chatSessions(legacy).map((x) => x.title), ["after clear"]);
// Relevant past-chat context: matches only, never the active chat.
const ctx = relevantPastChatContext(chats, "chat_b", "Dhaka trip plan");
assert.ok(ctx.includes("Plan my Dhaka trip"));
assert.ok(!ctx.includes("Explain MCP"));

console.log("thread tests passed");
