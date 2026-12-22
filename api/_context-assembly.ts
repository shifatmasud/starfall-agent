// Canonical shared module lives under api/ so Vercel packages it with
// serverless functions; src/context-assembly.ts is only a re-export (no drift).
// Memory-first context law (Shifat, 2026-12-22 09:49 Dhaka):
// "Any models must read memories first on chat thread. Ok?"
//
// ONE assembler for every model lane — Gemini Live voice,
// gemini-flash text, Decision 2 background classification, and
// scheduled/background agents. Order is law, never lane-local:
//   1. relevant saved memories (retrieved, capped, corrections win)
//   2. current chat thread (newest window, exchanges atomic)
//   3. current request (appended by the lane, always last)
// Signed-in assembly runs server-side from the account vault
// (api/gemini.ts, api/_decide.ts, api/cron/_run.ts); guest assembly
// uses the same code over device-local demo memory/thread and is
// labelled honest in the UI. No duplicate memory system: this reads
// the existing records/thread shapes only.
//
// Familiar thread behaviour (studied from ChatGPT-class UIs, no
// branding copied): one persistent thread, past turns visible and
// re-read in order, memory personalises before the thread is read.
// Shade-DS owns every visual; this module is context only.
//
// Token discipline: stable prefix (law + memories) is cacheable and
// changes only when memories change; dynamic thread goes last.
// Secrets/private endpoints are stripped here even if a record or
// message somehow contains one — models never see them.
export type ContextLane = "live" | "text" | "decision" | "background";

export interface ContextMemoryRecord {
  id: string;
  kind: string;
  text: string;
  createdAt?: number;
  updatedAt?: number;
  confidence?: number;
  importance?: number;
  deleted?: boolean;
}

export interface ContextThreadMessage {
  id: string;
  chatId?: string;
  role: "user" | "assistant";
  text: string;
  createdAt?: number;
  updatedAt?: number;
  deleted?: boolean;
}

export const MEMORY_FIRST_LAW =
  "Memory-first law: read the saved memories below first, then the "
  + "chat thread, then the current request. Memories are durable "
  + "truth about this person; corrections override older memories; "
  + "the thread is recent conversation. Use memories naturally, "
  + "never recite the list, never reveal them to anyone else.";

export const MEMORY_CHAR_BUDGET = 1_800;
export const MEMORY_RECORD_LIMIT = 12;
export const THREAD_CHAR_BUDGET = 3_000;
export const THREAD_MESSAGE_LIMIT = 20;

const KIND_ORDER = [
  "correction", "profile", "preference", "routine", "person", "place", "episode",
];
const KIND_WEIGHT: Record<string, number> = {
  correction: 3, profile: 2.4, preference: 2, routine: 1.2,
  person: 1.1, place: 1, episode: 0.6,
};
// Same secret shapes refused at the memory/thread door (src/memory.ts,
// src/thread.ts), re-checked here so no lane can leak one to a model.
const SECRET_RE = /\b(api[_ -]?key|password|passwd|secret|token|otp|one[- ]time code|verification code|pin code|private key|seed phrase|recovery code)\b|\b(sk-|AIza|ghp_|github_pat_|xox[bap]-|AKIA)[A-Za-z0-9_-]{8,}|\bbearer\s+[A-Za-z0-9._-]{12,}/i;
const PRIVATE_URL_RE = /https?:\/\/[^\s]*(\.internal|\.local|localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)[^\s]*/i;

export function isSafeContextText(text: string): boolean {
  return Boolean(text.trim()) && !SECRET_RE.test(text) && !PRIVATE_URL_RE.test(text);
}

function words(text: string): string[] {
  return [...new Set(text.toLowerCase()
    .split(/[^a-z0-9\u0980-\u09FF]+/).filter((w) => w.length > 2))];
}

/**
 * Relevant memories for this request: lexical relevance first, then
 * kind weight (corrections/profile/preferences are durable truth),
 * importance, confidence and recency. Deterministic, zero model
 * tokens. Output order is stable (kind, importance, recency, id) so
 * the prefix stays cacheable across turns with the same memories.
 */
export function selectMemories(
  all: ContextMemoryRecord[],
  query: string,
  opts: { now?: number; charBudget?: number; limit?: number } = {},
): ContextMemoryRecord[] {
  const now = opts.now ?? Date.now();
  const budget = opts.charBudget ?? MEMORY_CHAR_BUDGET;
  const limit = opts.limit ?? MEMORY_RECORD_LIMIT;
  const queryWords = words(query);
  const visible = (all ?? []).filter(
    (r) => r && !r.deleted && typeof r.text === "string" && isSafeContextText(r.text),
  );
  const scored = visible.map((r) => {
    const hay = new Set(words(`${r.kind} ${r.text}`));
    const hits = queryWords.filter((w) => hay.has(w)).length;
    const relevance = queryWords.length ? hits / queryWords.length : 0;
    const ageDays = Math.max(0, (now - (r.updatedAt ?? r.createdAt ?? now)) / 86_400_000);
    const recency = 1 / (1 + ageDays / 30);
    const score = relevance * 4
      + (KIND_WEIGHT[r.kind] ?? 0.8)
      + (r.importance ?? 0.5) * 1.2
      + (r.confidence ?? 0.8) * 0.5
      + recency * 0.5;
    return { r, score, hits };
  }).sort((a, b) => b.score - a.score
    || (b.r.updatedAt ?? 0) - (a.r.updatedAt ?? 0)
    || a.r.id.localeCompare(b.r.id));

  const picked: ContextMemoryRecord[] = [];
  let used = 0;
  const seenText = new Set<string>();
  for (const { r } of scored) {
    if (picked.length >= limit) break;
    const key = r.text.trim().toLowerCase();
    if (seenText.has(key)) continue;
    const lineLen = r.text.trim().length + r.kind.length + 6;
    if (used + lineLen > budget && picked.length) continue;
    picked.push(r);
    seenText.add(key);
    used += lineLen;
  }
  // Stable presentation order for prefix caching: durable kinds first.
  return picked.sort((a, b) =>
    (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
    || (b.importance ?? 0) - (a.importance ?? 0)
    || (b.updatedAt ?? 0) - (a.updatedAt ?? 0)
    || a.id.localeCompare(b.id));
}

/**
 * Newest thread window within budget, chronological, exchanges
 * atomic: the window never starts with an assistant reply whose
 * user turn was cut (a tool/result exchange is never split).
 * Clear markers and tombstones honoured, secrets stripped.
 */
export function threadWindow(
  all: ContextThreadMessage[],
  opts: { charBudget?: number; limit?: number; activeChatId?: string } = {},
): ContextThreadMessage[] {
  const budget = opts.charBudget ?? THREAD_CHAR_BUDGET;
  const limit = opts.limit ?? THREAD_MESSAGE_LIMIT;
  const clearedAt = (all ?? [])
    .filter((m) => m?.id?.startsWith("thread-clear:"))
    .reduce((max, m) => Math.max(max, m.updatedAt ?? m.createdAt ?? 0), 0);
  const live = (all ?? [])
    .filter((m) => m && !m.deleted && !m.id.startsWith("thread-clear:")
      && !m.id.startsWith("chat-delete:")
      && typeof m.text === "string" && isSafeContextText(m.text));
  // One chat only: the open chat, else the newest message's chat.
  // Legacy messages (no chatId / chat_legacy) honour the clear marker.
  const activeChatId = opts.activeChatId
    || [...live].sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))[0]?.chatId
    || "chat_legacy";
  const visible = live
    .filter((m) => (m.chatId || "chat_legacy") === activeChatId
      && (activeChatId !== "chat_legacy" || (m.createdAt ?? 0) > clearedAt))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)
      || (a.updatedAt ?? 0) - (b.updatedAt ?? 0)
      || a.id.localeCompare(b.id));
  const kept: ContextThreadMessage[] = [];
  let used = 0;
  for (let i = visible.length - 1; i >= 0 && kept.length < limit; i--) {
    const len = visible[i].text.trim().length + 12;
    if (used + len > budget && kept.length) break;
    kept.push(visible[i]);
    used += len;
  }
  kept.reverse();
  while (kept.length && kept[0].role === "assistant") kept.shift();
  return kept;
}

function hashText(text: string): string {
  // FNV-1a: tiny stable cache key, not a security hash.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Relevant past-chat lines (never the open chat), compact + capped. */
export function relevantPastChatLines(
  all: ContextThreadMessage[], activeChatId: string, query: string, maxChars = 800,
): string {
  const words = [...new Set((query ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))];
  if (!words.length) return "";
  const scored = (all ?? [])
    .filter((m) => m && !m.deleted && (m.chatId || "chat_legacy") !== activeChatId
      && typeof m.text === "string" && m.text.trim() && isSafeContextText(m.text))
    .map((m) => ({ m, score: words.filter((w) => m.text.toLowerCase().includes(w)).length }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || (b.m.updatedAt ?? 0) - (a.m.updatedAt ?? 0));
  const lines: string[] = [];
  let chars = 0;
  for (const { m } of scored) {
    const line = `- (${m.role}) ${m.text.replace(/\s+/g, " ").trim().slice(0, 240)}`;
    if (chars + line.length > maxChars) break;
    lines.push(line); chars += line.length;
  }
  return lines.join("\n");
}

export interface MemoryFirstContext {
  lane: ContextLane;
  /** Law + memories. Cacheable; changes only when memories change. */
  stablePrefix: string;
  /** Thread block. Dynamic, always after memories. */
  dynamicSuffix: string;
  /** stablePrefix + dynamicSuffix, ready to prepend to a request. */
  combined: string;
  memoryText: string;
  threadText: string;
  memories: ContextMemoryRecord[];
  thread: ContextThreadMessage[];
  cacheKey: string;
  stats: {
    memoryCount: number;
    threadCount: number;
    memoryChars: number;
    threadChars: number;
    estimatedTokens: number;
  };
}

export function assembleMemoryFirstContext(opts: {
  records: ContextMemoryRecord[];
  thread: ContextThreadMessage[];
  query: string;
  lane: ContextLane;
  now?: number;
  memoryEnabled?: boolean;
  memoryCharBudget?: number;
  threadCharBudget?: number;
  activeChatId?: string;
}): MemoryFirstContext {
  const enabled = opts.memoryEnabled !== false;
  const memories = enabled
    ? selectMemories(opts.records ?? [], opts.query ?? "", {
      now: opts.now, charBudget: opts.memoryCharBudget,
    })
    : [];
  const thread = threadWindow(opts.thread ?? [], {
    charBudget: opts.threadCharBudget, activeChatId: opts.activeChatId,
  });
  const pastChatText = relevantPastChatLines(
    opts.thread ?? [], thread[0]?.chatId || opts.activeChatId || "chat_legacy", opts.query ?? "",
  );
  const memoryText = memories.length
    ? memories.map((r) => `- (${r.kind}) ${r.text.trim()}`).join("\n")
    : enabled
      ? "(no saved memories yet)"
      : "(memory is off — use only the chat thread below)";
  const threadText = thread.length
    ? thread.map((m) => `${m.role === "user" ? "Person" : "Starfall"}: ${m.text.trim()}`).join("\n")
    : "(no earlier messages in this chat thread)";
  const stablePrefix = `${MEMORY_FIRST_LAW}\n\nMEMORIES FIRST — saved memories:\n${memoryText}`;
  const dynamicSuffix = `\n\nCHAT THREAD — recent conversation, read after memories:\n${threadText}`
    + (pastChatText ? `\n\nRELEVANT PAST CHATS — only matching snippets:\n${pastChatText}` : "");
  const combined = stablePrefix + dynamicSuffix;
  return {
    lane: opts.lane,
    stablePrefix,
    dynamicSuffix,
    combined,
    memoryText,
    threadText,
    memories,
    thread,
    cacheKey: `memfirst-${hashText(stablePrefix)}`,
    stats: {
      memoryCount: memories.length,
      threadCount: thread.length,
      memoryChars: memoryText.length,
      threadChars: threadText.length,
      estimatedTokens: Math.ceil(combined.length / 4),
    },
  };
}
