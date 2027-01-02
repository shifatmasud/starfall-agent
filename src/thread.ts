// Starfall persistent chats — per account, Cloudflare-backed.
//
// Many chats, ChatGPT-familiar: New chat starts a fresh chat and the
// old one stays in Recents (sidebar search/open/delete). Every message
// carries its chatId; sessions are derived, never a second store.
//
// The thread lives in the signed-in account's Durable Object SQLite vault
// (api/_account.ts, AES-GCM encrypted at rest, same payload as memory/
// schedules/connectors) and auto-syncs through the existing auto-sync
// engine — nobody taps Sync. This device keeps a local cache keyed by
// account login so reload paints the thread instantly and accounts
// never see each other's chats; guests get their own local slot that
// is adopted into the account at sign-in.
//
// Merge is last-write-wins per message id with tombstones. Deleting a
// chat tombstones its messages plus a chat-delete marker, so it stays
// deleted on every device. The legacy single-thread clear marker still
// hides pre-clear legacy messages (privacy: never resurrect cleared
// chats). Secret-looking text is refused
// at the door: it becomes an empty tombstone, never stored or synced.
// Attachment file contents/preview URLs never persist — meta only.
import type { AttachmentKind } from "./attachments";
import { SECRET_RE } from "../api/_secret.ts";

/** Deterministic last-write-wins (same rule as auto-sync winsOver). */
function winsOver(
  a: { updatedAt: number; deviceId?: string },
  b: { updatedAt: number; deviceId?: string },
): boolean {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
  return (a.deviceId ?? "") >= (b.deviceId ?? "");
}

export interface ThreadAttachment {
  name: string;
  size: number;
  kind: AttachmentKind;
  note?: string;
}

export interface ThreadMessage {
  id: string;
  /** Which chat this message belongs to (legacy thread = LEGACY_CHAT_ID). */
  chatId: string;
  role: "user" | "assistant";
  text: string;
  createdAt: number;
  updatedAt: number;
  deviceId?: string;
  /** Tombstone: cleared here, so sync clears it everywhere. */
  deleted?: boolean;
  attachments?: ThreadAttachment[];
}

export const MAX_THREAD_MESSAGES = 600;
export const MAX_THREAD_TEXT = 4000;
/** Whole-chats char budget so the account payload stays well under caps. */
export const MAX_THREAD_CHARS = 240_000;
export const MAX_CHATS = 100;
export const CLEAR_MARKER_PREFIX = "thread-clear:";
export const CHAT_DELETE_PREFIX = "chat-delete:";
export const LEGACY_CHAT_ID = "chat_legacy";


/** Local cache slot per account — accounts never share a thread. */
export function threadStorageKey(accountKey: string): string {
  const clean = (accountKey || "guest").toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 64);
  return `starfall.thread.v1.${clean || "guest"}`;
}

export function newThreadMessageId(): string {
  return `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function newChatId(): string {
  return `chat_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/** Active-chat local cache slot per account (server copy syncs too). */
export function activeChatStorageKey(accountKey: string): string {
  const clean = (accountKey || "guest").toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 64);
  return `starfall.activeChat.v1.${clean || "guest"}`;
}

/** New-chat marker: hides every message created at/before `now`. */
export function clearThreadMarker(
  accountKey: string, now = Date.now(), deviceId = "",
): ThreadMessage {
  return {
    id: `${CLEAR_MARKER_PREFIX}${accountKey || "guest"}`,
    chatId: LEGACY_CHAT_ID,
    role: "assistant", text: "", createdAt: now, updatedAt: now,
    deviceId, deleted: true,
  };
}

function sanitizeAttachment(raw: unknown): ThreadAttachment | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  const kind = a.kind;
  if (kind !== "image" && kind !== "text" && kind !== "audio" && kind !== "video" && kind !== "doc") return null;
  return {
    name: String(a.name ?? "file").slice(0, 200),
    size: Math.max(0, Number(a.size ?? 0) || 0),
    kind,
    ...(typeof a.note === "string" && a.note ? { note: a.note.slice(0, 300) } : {}),
  };
}

export function sanitizeThreadMessage(raw: unknown): ThreadMessage | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as Record<string, unknown>;
  const id = typeof m.id === "string" ? m.id.slice(0, 100) : "";
  if (!id) return null;
  const createdAt = Number(m.createdAt ?? 0) || 0;
  const updatedAt = Number(m.updatedAt ?? createdAt) || createdAt;
  const rawText = typeof m.text === "string" ? m.text : "";
  // Secrets never persist: the message becomes an empty tombstone so a
  // synced copy can never resurrect it either.
  const deleted = Boolean(m.deleted) || SECRET_RE.test(rawText);
  const attachments = deleted || !Array.isArray(m.attachments)
    ? undefined
    : m.attachments.map(sanitizeAttachment).filter((a): a is ThreadAttachment => Boolean(a)).slice(0, 5);
  return {
    id,
    chatId: typeof m.chatId === "string" && m.chatId ? m.chatId.slice(0, 100) : LEGACY_CHAT_ID,
    role: m.role === "assistant" ? "assistant" : "user",
    text: deleted ? "" : rawText.slice(0, MAX_THREAD_TEXT),
    createdAt, updatedAt,
    ...(typeof m.deviceId === "string" && m.deviceId ? { deviceId: m.deviceId.slice(0, 80) } : {}),
    ...(deleted ? { deleted: true } : {}),
    ...(attachments && attachments.length ? { attachments } : {}),
  };
}

/** Dedupe by id (last-write-wins), cap count + chars, chronological. */
export function sanitizeThread(list: unknown): ThreadMessage[] {
  const byId = new Map<string, ThreadMessage>();
  for (const raw of Array.isArray(list) ? list : []) {
    const m = sanitizeThreadMessage(raw);
    if (!m) continue;
    const existing = byId.get(m.id);
    if (!existing || winsOver(m, existing)) byId.set(m.id, m);
  }
  const sorted = [...byId.values()].sort(
    (a, b) => a.createdAt - b.createdAt || a.updatedAt - b.updatedAt,
  );
  // Keep the newest within budget; clear markers always survive so a
  // cleared thread can never resurrect from an old device copy.
  const kept: ThreadMessage[] = [];
  let chars = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const m = sorted[i];
    const isMarker = m.id.startsWith(CLEAR_MARKER_PREFIX) || m.id.startsWith(CHAT_DELETE_PREFIX);
    if (!isMarker && (kept.length >= MAX_THREAD_MESSAGES || chars + m.text.length > MAX_THREAD_CHARS)) {
      continue;
    }
    kept.push(m);
    chars += m.text.length;
  }
  return kept.reverse();
}

/** Cross-device merge: union by id, last-write-wins, tombstones in. */
export function mergeThreadMessages(
  local: ThreadMessage[], remote: ThreadMessage[],
): ThreadMessage[] {
  return sanitizeThread([...local, ...remote]);
}

function legacyClearedAt(all: ThreadMessage[]): number {
  return all
    .filter((m) => m.id.startsWith(CLEAR_MARKER_PREFIX))
    .reduce((max, m) => Math.max(max, m.updatedAt), 0);
}

function chatDeletedAt(all: ThreadMessage[]): Map<string, number> {
  const map = new Map<string, number>();
  for (const m of all) {
    if (!m.id.startsWith(CHAT_DELETE_PREFIX)) continue;
    const chatId = m.chatId || m.id.slice(CHAT_DELETE_PREFIX.length);
    map.set(chatId, Math.max(map.get(chatId) ?? 0, m.updatedAt));
  }
  return map;
}

/** Live messages: not deleted, legacy pre-clear hidden, chat-delete
 *  markers hide their chat (a newer message revives it, LWW). */
export function visibleThreadMessages(all: ThreadMessage[], chatId?: string): ThreadMessage[] {
  const clearedAt = legacyClearedAt(all);
  const deletedAt = chatDeletedAt(all);
  return all.filter((m) => {
    if (m.deleted || m.id.startsWith(CLEAR_MARKER_PREFIX) || m.id.startsWith(CHAT_DELETE_PREFIX)) return false;
    if (chatId && m.chatId !== chatId) return false;
    if (m.chatId === LEGACY_CHAT_ID && m.createdAt <= clearedAt) return false;
    if (m.updatedAt <= (deletedAt.get(m.chatId) ?? 0)) return false;
    return true;
  });
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  /** Lowercase title + message text, for sidebar search. */
  searchText: string;
}

/** Past chats for the sidebar: derived from messages, newest first. */
export function chatSessions(all: ThreadMessage[]): ChatSession[] {
  const byChat = new Map<string, ThreadMessage[]>();
  for (const m of visibleThreadMessages(all)) {
    const list = byChat.get(m.chatId) ?? [];
    list.push(m);
    byChat.set(m.chatId, list);
  }
  const sessions: ChatSession[] = [];
  for (const [id, msgs] of byChat) {
    const firstUser = msgs.find((m) => m.role === "user" && m.text.trim());
    const titleSource = (firstUser?.text ?? msgs[0]?.text ?? "").replace(/\s+/g, " ").trim();
    sessions.push({
      id,
      title: titleSource ? titleSource.slice(0, 64) : "New chat",
      createdAt: Math.min(...msgs.map((m) => m.createdAt)),
      updatedAt: Math.max(...msgs.map((m) => m.updatedAt)),
      messageCount: msgs.length,
      searchText: msgs.map((m) => m.text).join(" ").toLowerCase().slice(0, 4000),
    });
  }
  return sessions.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_CHATS);
}

/** Sidebar search: every word must appear in title or messages. */
export function searchChatSessions(sessions: ChatSession[], query: string): ChatSession[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return sessions;
  return sessions.filter((s) => {
    const hay = `${s.title.toLowerCase()} ${s.searchText}`;
    return words.every((w) => hay.includes(w));
  });
}

/** Delete one chat everywhere: tombstone its messages + a marker so
 *  copies this device never saw stay deleted after sync. */
export function deleteChatMessages(
  all: ThreadMessage[], chatId: string, now = Date.now(), deviceId = "",
): ThreadMessage[] {
  const tombstones = visibleThreadMessages(all, chatId).map((m) => ({
    ...m, text: "", attachments: undefined, updatedAt: now, deviceId, deleted: true,
  }));
  return sanitizeThread([
    ...all, ...tombstones,
    {
      id: `${CHAT_DELETE_PREFIX}${chatId}`, chatId, role: "assistant" as const,
      text: "", createdAt: now, updatedAt: now, deviceId, deleted: true,
    },
  ]);
}

/** Undo one chat delete: merge the chat's pre-delete messages back
 *  into the CURRENT thread, never restore the pre-delete snapshot.
 *  A snapshot restore loses everything done after the delete (a newer
 *  message, a second chat delete) and resurrects that second delete.
 *  Restored stamps beat the delete tombstones/marker so the undo
 *  also wins the sync merge. */
export function restoreDeletedChat(
  current: ThreadMessage[], before: ThreadMessage[], chatId: string,
  now = Date.now(),
): ThreadMessage[] {
  const deleteStamp = current
    .filter((m) => m.chatId === chatId)
    .reduce((max, m) => Math.max(max, m.updatedAt), 0);
  const stamp = Math.max(now, deleteStamp + 1);
  const restored = before
    .filter((m) => m.chatId === chatId && !m.deleted)
    .map((m) => ({ ...m, updatedAt: stamp }));
  return mergeThreadMessages(current, restored);
}

/**
 * Relevant past-chat snippets for memory-first context: memories are
 * read first by the caller; this adds only past-chat lines matching
 * the current ask, compact and capped, never the active chat.
 */
export function relevantPastChatContext(
  all: ThreadMessage[], activeChatId: string, query: string, maxChars = 800,
): string {
  const words = [...new Set(query.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))];
  if (!words.length) return "";
  const scored = visibleThreadMessages(all)
    .filter((m) => m.chatId !== activeChatId && m.text.trim())
    .map((m) => {
      const lower = m.text.toLowerCase();
      return { m, score: words.filter((w) => lower.includes(w)).length };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.m.updatedAt - a.m.updatedAt);
  const lines: string[] = [];
  let chars = 0;
  for (const { m } of scored) {
    const line = `- (${m.role}) ${m.text.replace(/\s+/g, " ").trim().slice(0, 240)}`;
    if (chars + line.length > maxChars) break;
    lines.push(line);
    chars += line.length;
  }
  return lines.join("\n");
}

export function serializeThread(messages: ThreadMessage[]): string {
  return JSON.stringify({ version: 1, messages: sanitizeThread(messages) });
}

export function parseThreadState(raw: string | null): ThreadMessage[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as { messages?: unknown };
    return sanitizeThread(Array.isArray(parsed) ? parsed : parsed.messages);
  } catch { return []; }
}

/** Stable signature for change detection (sync loop guard). */
export function threadSignature(messages: ThreadMessage[]): string {
  return sanitizeThread(messages)
    .map((m) => `${m.id}:${m.chatId}:${m.updatedAt}:${m.deleted ? 1 : 0}:${m.text.length}`)
    .join("|");
}
