// Canonical shared module lives under api/ so the Worker packages it with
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
import { forgottenTokenHashes, stemWord } from "./_memory-policy.js";
import { SECRET_RE } from "./_secret.js";
import { recallFacts } from "./_hindsight-recall.js";

export type ContextLane = "live" | "text" | "decision" | "background";

// Memoh patterns, adapted (never AGPL code): typed fragments with
// slot/trust/conflict/budget/retention, a deterministic compaction
// frontier separate from long-term memory, stable-prefix hashing and
// per-fragment telemetry. Retrieve-before-chat lives here;
// form-after-chat lives in src/memory-optimizer.ts.
export type ContextSlot = "law" | "memory" | "summary" | "thread" | "past-chats";
export interface ContextFragment {
  slot: ContextSlot;
  trust: "system" | "durable" | "session" | "recent" | "retrieved";
  retention: "pinned" | "budgeted" | "recent-window" | "matching-only";
  conflictKey: string;
  charBudget: number;
  usedChars: number;
  estimatedTokens: number;
  sourceIds: string[];
  text: string;
}
export interface ContextDrop { id: string; reason: "deleted" | "unsafe" | "superseded" | "duplicate" | "budget" | "limit" | "irrelevant" }
export interface CompactionFrontier {
  coveredThroughMessageId: string;
  sourceHash: string;
  messageCount: number;
  sourceChars: number;
  summaryChars: number;
  estimatedTokens: number;
}
const LANE_BUDGETS: Record<ContextLane, { memory: number; summary: number; thread: number; past: number }> = {
  live: { memory: 1_800, summary: 900, thread: 3_000, past: 800 },
  text: { memory: 1_800, summary: 900, thread: 3_000, past: 800 },
  decision: { memory: 900, summary: 450, thread: 1_400, past: 300 },
  background: { memory: 900, summary: 450, thread: 1_400, past: 300 },
};

export interface ContextMemoryRecord {
  id: string;
  kind: string;
  text: string;
  createdAt?: number;
  updatedAt?: number;
  confidence?: number;
  importance?: number;
  deleted?: boolean;
  validFrom?: number;
  validUntil?: number;
  supersededBy?: string;
  forgottenTokens?: string[];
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
const PRIVATE_URL_RE = /https?:\/\/[^\s]*(\.internal|\.local|localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)[^\s]*/i;

export function isSafeContextText(text: string): boolean {
  return Boolean(text.trim()) && !SECRET_RE.test(text) && !PRIVATE_URL_RE.test(text);
}

// Bounded token cache: re-tokenizing 500 records per query measured
// ~8ms — too close to Workers Free 10ms CPU. Warm instances reuse
// token sets keyed by id+updatedAt+text hash; cap prevents growth.
// WASM verdict (2026-12-22, WASM-EVALUATION.md): this loop was the
// only CPU-heavy path, and its cost was repeated JS work (per-doc
// term scans, per-doc IDF logarithms, re-tokenized duplicate sets),
// not arithmetic density. Caching the doc once + Set lookups beats
// marshaling 500 string docs across a WASM boundary per query, and
// keeps the single-module Worker that quota-split provisioning
// uploads into each user's own account.
interface CachedDoc { words: string[]; set: Set<string>; sig: Set<string>; safe: boolean }
const tokenCache = new Map<string, CachedDoc>();
function cachedDoc(r: ContextMemoryRecord): CachedDoc {
  const key = `${r.id}|${r.updatedAt ?? 0}|${hashText(r.text)}`;
  const hit = tokenCache.get(key);
  if (hit) return hit;
  const docWords = words(`${r.kind} ${r.text}`);
  const doc: CachedDoc = {
    words: docWords,
    set: new Set(docWords),
    sig: new Set(words(r.text).filter((w) => !STOP.has(w))),
    safe: isSafeContextText(r.text),
  };
  if (tokenCache.size >= 2000) tokenCache.clear();
  tokenCache.set(key, doc);
  return doc;
}
function words(text: string): string[] {
  return [...new Set(text.toLowerCase()
    .split(/[^a-z0-9\u0980-\u09FF]+/).filter((w) => w.length > 2)
    .map(stemWord))];
}

/**
 * Relevant memories for this request: lexical relevance first, then
 * kind weight (corrections/profile/preferences are durable truth),
 * importance, confidence and recency. Deterministic, zero model
 * tokens. Output order is stable (kind, importance, recency, id) so
 * the prefix stays cacheable across turns with the same memories.
 */
const STOP = new Set(["the","and","for","with","that","this","from","correction","prefers","prefer","likes","like","never","always","only","when","what","your","you"]);
function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let hit = 0; for (const w of small) if (big.has(w)) hit += 1;
  return hit / small.size;
}

export function selectMemoriesDetailed(
  all: ContextMemoryRecord[],
  query: string,
  opts: { now?: number; charBudget?: number; limit?: number } = {},
): { memories: ContextMemoryRecord[]; dropped: ContextDrop[] } {
  const now = opts.now ?? Date.now();
  const budget = opts.charBudget ?? MEMORY_CHAR_BUDGET;
  const limit = opts.limit ?? MEMORY_RECORD_LIMIT;
  const queryWords = words(query);
  const dropped: ContextDrop[] = [];
  const visible: ContextMemoryRecord[] = [];
  for (const r of all ?? []) {
    if (!r || typeof r.text !== "string") continue;
    if (r.deleted) { dropped.push({ id: r.id, reason: "deleted" }); continue; }
    // Temporal validity (Zep pattern): an ended fact never reaches a
    // model again, even if its correction is later deleted.
    if ((r.validUntil !== undefined && r.validUntil <= now)
      || (r.validFrom !== undefined && r.validFrom > now)) {
      dropped.push({ id: r.id, reason: "superseded" }); continue;
    }
    if (!cachedDoc(r).safe) { dropped.push({ id: r.id, reason: "unsafe" }); continue; }
    visible.push(r);
  }
  // BM25-ish lexical retrieval (IDF + length norm), zero model tokens.
  const docs = visible.map((r) => cachedDoc(r));
  const avgLen = docs.reduce((n, d) => n + d.words.length, 0) / Math.max(1, docs.length);
  // Only query terms need df — building full term maps for 500 docs
  // per query is the CPU bottleneck under Workers Free 10ms. Docs are
  // deduped token sets, so tf is 0/1: Set lookup, IDF computed once
  // per query term (never per doc).
  const idf = new Map<string, number>();
  for (const w of queryWords) {
    let df = 0;
    for (const d of docs) if (d.set.has(w)) df += 1;
    idf.set(w, Math.log(1 + (visible.length - df + 0.5) / (df + 0.5)));
  }
  const recall = recallFacts(visible, query, { now, limit: visible.length });
  const rrfById = new Map(recall.map((h) => [h.record.id, h.rrf]));
  const entityHit = new Set(recall.filter((h) => h.arms.entity > 0).map((h) => h.record.id));
  const qLower = query.trim().toLowerCase();
  const qPhrase = qLower.length >= 3
    ? new RegExp(`\b${qLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\b`) : null;
  const scored = visible.map((r, i) => {
    const doc = docs[i];
    let bm25 = 0;
    const norm = 2.2 / (1 + 1.2 * (0.25 + 0.75 * doc.words.length / Math.max(1, avgLen)));
    for (const w of queryWords) {
      if (doc.set.has(w)) bm25 += (idf.get(w) ?? 0) * norm;
    }
    const ageDays = Math.max(0, (now - (r.updatedAt ?? r.createdAt ?? now)) / 86_400_000);
    const recency = 1 / (1 + ageDays / 30);
    // Hindsight slice: 4-arm RRF (lexical/entity/temporal/core)
    // ordering; bm25 kept for the relevance gate below.
    // Exact phrase / rare-token hit must outrank pinned core rows:
    // unique-token recall ranked unrelated preferences first (e2e).
    const exact = qPhrase && qPhrase.test(r.text.toLowerCase()) ? 1000 : 0;
    const rare = queryWords.filter((w) => doc.set.has(w)
      && (idf.get(w) ?? 0) > Math.log(1 + visible.length / 2)).length * 10;
    const score = exact + rare + (rrfById.get(r.id) ?? 0) * 100 + bm25
      + (r.confidence ?? 0.8) * 0.1 + recency * 0.1;
    return { r, score, bm25: bm25 + (entityHit.has(r.id) ? 1 : 0), sig: null as Set<string> | null };
  }).sort((a, b) => b.score - a.score
    || (b.r.updatedAt ?? 0) - (a.r.updatedAt ?? 0) || a.r.id.localeCompare(b.r.id));

  const picked: typeof scored = [];
  let used = 0;
  // Corrections only: supersede scan is O(n x corrections), never O(n^2).
  const corrections = scored.filter((x) => x.r.kind === "correction");
  for (const c of corrections) c.sig = cachedDoc(c.r).sig;
  const sigOf = (item: typeof scored[number]) =>
    (item.sig ??= cachedDoc(item.r).sig);
  // Letta core-block pattern: profile/preference/correction are pinned
  // durable truth; everything else must earn injection by relevance.
  // An unrelated query must never inject 12 random episodes (wrong
  // answers + token waste). Empty query = Live start: core + recent.
  const CORE = new Set(["profile", "preference", "correction"]);
  let corePicked = 0;
  for (const item of scored) {
    const { r } = item;
    if (queryWords.length && item.bm25 <= 0 && !CORE.has(r.kind)) {
      dropped.push({ id: r.id, reason: "irrelevant" }); continue;
    }
    if (queryWords.length && item.bm25 <= 0 && CORE.has(r.kind) && corePicked >= 4) {
      dropped.push({ id: r.id, reason: "limit" }); continue;
    }
    // Conflict gate: a newer correction supersedes an older record it
    // substantially overlaps; the older truth never reaches a model.
    const supersededByCorrection = r.kind !== "correction" && corrections.some((other) =>
      (other.r.updatedAt ?? 0) > (r.updatedAt ?? 0)
      && overlap(sigOf(item), other.sig!) >= 0.45
      && [...sigOf(item)].filter((w) => other.sig!.has(w)).length >= 2);
    if (supersededByCorrection) { dropped.push({ id: r.id, reason: "superseded" }); continue; }
    if (picked.some((p) => overlap(sigOf(item), sigOf(p)) >= 0.82)) {
      dropped.push({ id: r.id, reason: "duplicate" }); continue;
    }
    if (picked.length >= limit) { dropped.push({ id: r.id, reason: "limit" }); continue; }
    const lineLen = r.text.trim().length + r.kind.length + 6;
    if (used + lineLen > budget && picked.length) {
      dropped.push({ id: r.id, reason: "budget" }); continue;
    }
    picked.push(item); used += lineLen;
    if (CORE.has(r.kind)) corePicked += 1;
  }
  // Query present: relevance order is the answer (exact first).
  // Empty query (Live start): stable kind order for cacheable prefix.
  const memories = queryWords.length
    ? picked.map((p) => p.r)
    : picked.map((p) => p.r).sort((a, b) =>
      (KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind))
      || (b.importance ?? 0) - (a.importance ?? 0)
      || (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || a.id.localeCompare(b.id));
  return { memories, dropped };
}

export function selectMemories(
  all: ContextMemoryRecord[],
  query: string,
  opts: { now?: number; charBudget?: number; limit?: number } = {},
): ContextMemoryRecord[] {
  return selectMemoriesDetailed(all, query, opts).memories;
}

/**
 * Newest thread window within budget, chronological, exchanges
 * atomic: the window never starts with an assistant reply whose
 * user turn was cut (a tool/result exchange is never split).
 * Clear markers and tombstones honoured, secrets stripped.
 */
export function visibleThreadMessages(
  all: ContextThreadMessage[], activeChatId?: string,
): ContextThreadMessage[] {
  const clearedAt = (all ?? [])
    .filter((m) => m?.id?.startsWith("thread-clear:"))
    .reduce((max, m) => Math.max(max, m.updatedAt ?? m.createdAt ?? 0), 0);
  const live = (all ?? [])
    .filter((m) => m && !m.deleted && !m.id.startsWith("thread-clear:")
      && !m.id.startsWith("chat-delete:")
      && typeof m.text === "string" && isSafeContextText(m.text));
  const chatId = activeChatId
    || [...live].sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))[0]?.chatId
    || "chat_legacy";
  return live
    .filter((m) => (m.chatId || "chat_legacy") === chatId
      && (chatId !== "chat_legacy" || (m.createdAt ?? 0) > clearedAt))
    .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0)
      || (a.updatedAt ?? 0) - (b.updatedAt ?? 0) || a.id.localeCompare(b.id));
}

export function threadWindow(
  all: ContextThreadMessage[],
  opts: { charBudget?: number; limit?: number; activeChatId?: string } = {},
): ContextThreadMessage[] {
  const budget = opts.charBudget ?? THREAD_CHAR_BUDGET;
  const limit = opts.limit ?? THREAD_MESSAGE_LIMIT;
  const visible = visibleThreadMessages(all, opts.activeChatId);
  const kept: ContextThreadMessage[] = [];
  let used = 0;
  for (let i = visible.length - 1; i >= 0 && kept.length < limit; i--) {
    const len = visible[i].text.trim().length + 12;
    if (used + len > budget && kept.length) break;
    kept.push(visible[i]); used += len;
  }
  kept.reverse();
  while (kept.length && kept[0].role === "assistant") kept.shift();
  return kept;
}

const SALIENT_RE = /\b(decision|decided|open task|todo|to do|remember|prefer|correction|launch|verify|fix|root cause|never|always|only when|deadline|name is|call me)\b/i;
/**
 * Deterministic compaction frontier: older turns outside the recent
 * window become a bounded extractive summary (decisions/open tasks
 * first), raw thread retained. No model call; a summary that is not
 * smaller than its source is discarded.
 */
export function compactionFrontier(
  all: ContextThreadMessage[],
  opts: { activeChatId?: string; threadCharBudget?: number; summaryCharBudget?: number } = {},
): { summaryText: string; frontier: CompactionFrontier } {
  const visible = visibleThreadMessages(all, opts.activeChatId);
  const window = threadWindow(all, {
    charBudget: opts.threadCharBudget, activeChatId: opts.activeChatId,
  });
  const windowIds = new Set(window.map((m) => m.id));
  const older = visible.filter((m) => !windowIds.has(m.id));
  const budget = opts.summaryCharBudget ?? 900;
  const empty: CompactionFrontier = {
    coveredThroughMessageId: "", sourceHash: "", messageCount: 0,
    sourceChars: 0, summaryChars: 0, estimatedTokens: 0,
  };
  if (!older.length) return { summaryText: "", frontier: empty };
  const ranked = older.map((m, i) => ({
    m, i,
    score: (SALIENT_RE.test(m.text) ? 4 : 0) + (m.role === "user" ? 1 : 0)
      + i / Math.max(1, older.length),
  })).sort((a, b) => b.score - a.score || b.i - a.i);
  const chosen: typeof ranked = [];
  let used = 0;
  for (const item of ranked) {
    const line = `- (${item.m.role}) ${item.m.text.replace(/\s+/g, " ").trim().slice(0, 220)}`;
    if (used + line.length > budget && chosen.length) continue;
    chosen.push(item); used += line.length + 1;
    if (chosen.length >= 8) break;
  }
  chosen.sort((a, b) => a.i - b.i);
  const summaryText = chosen
    .map(({ m }) => `- (${m.role}) ${m.text.replace(/\s+/g, " ").trim().slice(0, 220)}`)
    .join("\n").slice(0, budget);
  const sourceChars = older.reduce((n, m) => n + m.text.length, 0);
  if (!summaryText || summaryText.length >= sourceChars) {
    return { summaryText: "", frontier: empty };
  }
  return {
    summaryText,
    frontier: {
      coveredThroughMessageId: older[older.length - 1].id,
      sourceHash: hashText(older.map((m) => `${m.id}:${m.text}`).join("\n")),
      messageCount: older.length,
      sourceChars,
      summaryChars: summaryText.length,
      estimatedTokens: Math.ceil(summaryText.length / 4),
    },
  };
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
  forgotten: string[][] = [],
): string {
  const words = [...new Set((query ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2))];
  if (!words.length) return "";
  const scored = (all ?? [])
    .filter((m) => m && !m.deleted && (m.chatId || "chat_legacy") !== activeChatId
      && typeof m.text === "string" && m.text.trim() && isSafeContextText(m.text)
      // Forget completeness: a forgotten fact must not resurrect
      // through a past-chat snippet (hashed-token overlap gate).
      && !forgotten.some((hashes) => {
        if (!hashes.length) return false;
        const line = new Set(forgottenTokenHashes(m.text));
        const hit = hashes.filter((h) => line.has(h)).length;
        return hit >= 2 && hit / hashes.length >= 0.6;
      }))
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
  stablePrefix: string;
  dynamicSuffix: string;
  combined: string;
  memoryText: string;
  summaryText: string;
  threadText: string;
  memories: ContextMemoryRecord[];
  thread: ContextThreadMessage[];
  fragments: ContextFragment[];
  compaction: CompactionFrontier;
  cacheKey: string;
  stats: {
    memoryCount: number;
    threadCount: number;
    memoryChars: number;
    threadChars: number;
    estimatedTokens: number;
    fragmentTokens: Record<ContextSlot, number>;
    dropped: ContextDrop[];
    dynamicHash: string;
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
  const budgets = LANE_BUDGETS[opts.lane];
  const memoryBudget = opts.memoryCharBudget ?? budgets.memory;
  const threadBudget = opts.threadCharBudget ?? budgets.thread;
  const enabled = opts.memoryEnabled !== false;
  const selected = enabled
    ? selectMemoriesDetailed(opts.records ?? [], opts.query ?? "", {
      now: opts.now, charBudget: memoryBudget,
    })
    : { memories: [], dropped: [] as ContextDrop[] };
  const memories = selected.memories;
  const thread = threadWindow(opts.thread ?? [], {
    charBudget: threadBudget, activeChatId: opts.activeChatId,
  });
  const { summaryText, frontier: compaction } = compactionFrontier(opts.thread ?? [], {
    activeChatId: opts.activeChatId,
    threadCharBudget: threadBudget,
    summaryCharBudget: budgets.summary,
  });
  const pastChatText = relevantPastChatLines(
    opts.thread ?? [], thread[0]?.chatId || opts.activeChatId || "chat_legacy",
    opts.query ?? "", budgets.past,
    (opts.records ?? []).filter((r) => r.deleted && r.forgottenTokens?.length)
      .map((r) => r.forgottenTokens as string[]),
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
  const dynamicSuffix = (summaryText
      ? `\n\nSESSION SUMMARY — older turns in this chat, compacted:\n${summaryText}` : "")
    + `\n\nCHAT THREAD — recent conversation, read after memories:\n${threadText}`
    + (pastChatText ? `\n\nRELEVANT PAST CHATS — only matching snippets:\n${pastChatText}` : "");
  const combined = stablePrefix + dynamicSuffix;
  const fragment = (
    slot: ContextSlot, trust: ContextFragment["trust"],
    retention: ContextFragment["retention"], conflictKey: string,
    contentBudget: number, text: string, sourceIds: string[],
  ): ContextFragment => ({
    slot, trust, retention, conflictKey,
    charBudget: contentBudget + 80, // heading allowance
    usedChars: text.length,
    estimatedTokens: Math.ceil(text.length / 4),
    sourceIds, text,
  });
  const fragments: ContextFragment[] = [
    fragment("law", "system", "pinned", "memory-first-law", MEMORY_FIRST_LAW.length, MEMORY_FIRST_LAW, []),
    fragment("memory", "durable", "budgeted", "saved-memories", memoryBudget, memoryText, memories.map((r) => r.id)),
    fragment("summary", "session", "budgeted", "session-compaction", budgets.summary, summaryText,
      compaction.coveredThroughMessageId ? [compaction.coveredThroughMessageId] : []),
    fragment("thread", "recent", "recent-window", "open-chat", threadBudget, threadText, thread.map((m) => m.id)),
    fragment("past-chats", "retrieved", "matching-only", "past-chats", budgets.past, pastChatText, []),
  ];
  const fragmentTokens = Object.fromEntries(
    fragments.map((f) => [f.slot, f.estimatedTokens]),
  ) as Record<ContextSlot, number>;
  return {
    lane: opts.lane,
    stablePrefix,
    dynamicSuffix,
    combined,
    memoryText,
    summaryText,
    threadText,
    memories,
    thread,
    fragments,
    compaction,
    cacheKey: `memfirst-${hashText(stablePrefix)}`,
    stats: {
      memoryCount: memories.length,
      threadCount: thread.length,
      memoryChars: memoryText.length,
      threadChars: threadText.length,
      estimatedTokens: Math.ceil(combined.length / 4),
      fragmentTokens,
      dropped: selected.dropped,
      dynamicHash: `dyn-${hashText(dynamicSuffix)}`,
    },
  };
}
