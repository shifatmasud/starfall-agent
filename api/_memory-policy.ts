// Canonical memory policy — shared client + server (src/memory-policy.ts
// re-exports; no drift). First principles + inversion (2026-12-22):
// memory is the product, so prevent the failures that lose it at scale
// before adding features:
//   1. Cap eviction must never drop tombstones first — a forgotten
//      memory resurrects from a stale device. Core truth (profile /
//      correction / preference) outlives old episodes.
//   2. Junk fields must never bloat the encrypted vault — one bloated
//      record can push the account payload over its cap and silently
//      stop ALL sync. Whitelist + clamp every field, server-side too.
//   3. A clock-skewed future timestamp must not win merges forever.
//   4. Facts change (Zep temporal pattern): validUntil/supersededBy
//      end a fact's life without deleting its history.
// Patterns only, no code copied: Memoh (AGPL) fragment/formation,
// Mem0 (Apache-2.0) ADD/UPDATE at write, Letta (Apache-2.0) core
// blocks, Zep/Graphiti (Apache-2.0) temporal validity, Cognee
// (Apache-2.0) entity/graph rejected for now (infra > recall gain).

export const MEMORY_KIND_IDS = [
  "profile", "preference", "routine", "person", "place", "episode", "correction",
] as const;
export type MemoryKindId = (typeof MEMORY_KIND_IDS)[number];

const KIND_VALUE: Record<string, number> = {
  correction: 6, profile: 5, preference: 4, routine: 3,
  person: 2.5, place: 2, episode: 1,
};
const SOURCES = new Set(["you said", "starfall", "imported", "synced"]);

export interface PolicyRecord {
  id: string;
  kind: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  source: string;
  confidence: number;
  importance?: number;
  deleted?: boolean;
  deviceId?: string;
  cloud?: boolean;
  sourceMessageId?: string;
  sourceChatId?: string;
  /** Temporal validity: fact stops being true at validUntil. */
  validFrom?: number;
  validUntil?: number;
  supersededBy?: string;
  forgottenTokens?: string[];
}

const num = (v: unknown, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const clamp01 = (v: unknown, fallback: number) =>
  Math.min(1, Math.max(0, num(v, fallback)));

/** Whitelist + clamp one record. Returns null for unusable rows. */
export function sanitizeMemoryRecord(
  raw: unknown, now = Date.now(),
): PolicyRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = String(r.id ?? "").slice(0, 100);
  if (!id || typeof r.text !== "string") return null;
  const kind = (MEMORY_KIND_IDS as readonly string[]).includes(String(r.kind))
    ? String(r.kind) : "preference";
  // Future timestamps clamp to now: a skewed device cannot win every
  // merge forever, and a correction written later still supersedes.
  const createdAt = Math.min(now, Math.max(0, num(r.createdAt, now)));
  const updatedAt = Math.min(now, Math.max(createdAt, num(r.updatedAt, createdAt)));
  const out: PolicyRecord = {
    id, kind,
    text: r.deleted ? "" : r.text.replace(/\s+/g, " ").trim().slice(0, 500),
    createdAt, updatedAt,
    source: SOURCES.has(String(r.source)) ? String(r.source) : "synced",
    confidence: clamp01(r.confidence, 0.8),
  };
  if (r.importance !== undefined) out.importance = clamp01(r.importance, 0.5);
  if (r.deleted) out.deleted = true;
  if (typeof r.deviceId === "string" && r.deviceId) out.deviceId = r.deviceId.slice(0, 80);
  if (typeof r.cloud === "boolean") out.cloud = r.cloud;
  if (typeof r.sourceMessageId === "string" && r.sourceMessageId) {
    out.sourceMessageId = r.sourceMessageId.slice(0, 100);
  }
  if (typeof r.sourceChatId === "string" && r.sourceChatId) {
    out.sourceChatId = r.sourceChatId.slice(0, 100);
  }
  if (r.validFrom !== undefined) out.validFrom = Math.max(0, num(r.validFrom));
  if (r.validUntil !== undefined) out.validUntil = Math.max(0, num(r.validUntil));
  if (typeof r.supersededBy === "string" && r.supersededBy) {
    out.supersededBy = r.supersededBy.slice(0, 100);
  }
  if (Array.isArray(r.forgottenTokens)) {
    out.forgottenTokens = r.forgottenTokens
      .filter((t): t is string => typeof t === "string" && /^[0-9a-f]{8}$/.test(t))
      .slice(0, 40);
  }
  return out;
}

/**
 * Generic tombstone-safe cap for every synced collection (memory,
 * thread, schedules, connectors): newest tombstones/markers are
 * reserved first, remaining slots go to newest live rows. Output
 * stays newest-first. This is the anti-resurrection law.
 */
export function capTombstoned<T extends { id?: unknown; updatedAt?: unknown; createdAt?: unknown; deleted?: unknown }>(
  rows: T[], cap: number, tombstoneReserve = Math.ceil(cap / 5),
): T[] {
  if (rows.length <= cap) return rows;
  const at = (r: T) => num(r.updatedAt ?? r.createdAt);
  const isMarker = (r: T) => Boolean(r.deleted)
    || String(r.id ?? "").startsWith("chat-delete:")
    || String(r.id ?? "").startsWith("thread-clear:");
  const markers = rows.filter(isMarker).sort((a, b) => at(b) - at(a));
  const live = rows.filter((r) => !isMarker(r)).sort((a, b) => at(b) - at(a));
  const keepMarkers = markers.slice(0, Math.min(tombstoneReserve, cap));
  const kept = [...keepMarkers, ...live.slice(0, cap - keepMarkers.length)];
  // If live rows underfill, spend leftover slots on more markers.
  if (kept.length < cap) kept.push(...markers.slice(keepMarkers.length, keepMarkers.length + (cap - kept.length)));
  return kept.sort((a, b) => at(b) - at(a));
}

/**
 * Memory cap by value, not arrival order: tombstones reserved,
 * then core kinds + importance + confidence + recency win slots.
 * An old profile fact must outlive 480 fresh episodes.
 */
export function capMemoryRecords<T extends PolicyRecord>(records: T[], cap = 500): T[] {
  if (records.length <= cap) return records;
  const tombstones = records.filter((r) => r.deleted)
    .sort((a, b) => b.updatedAt - a.updatedAt);
  const live = records.filter((r) => !r.deleted);
  const reserve = Math.min(tombstones.length, Math.ceil(cap / 5));
  const value = (r: T) => (KIND_VALUE[r.kind] ?? 1) * 10
    + (r.importance ?? 0.5) * 4 + (r.confidence ?? 0.8) * 2
    + Math.max(0, 2 - (Date.now() - r.updatedAt) / (180 * 86_400_000));
  const keptLive = [...live].sort((a, b) => value(b) - value(a)
    || b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
    .slice(0, cap - reserve);
  const kept = [...tombstones.slice(0, reserve), ...keptLive];
  if (kept.length < cap) kept.push(...tombstones.slice(reserve, reserve + (cap - kept.length)));
  return kept.sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id));
}

/** Light stemmer: voices/replying/preferences match voice/reply/preference. */
export function stemWord(word: string): string {
  let w = word.toLowerCase();
  if (w.length > 5 && w.endsWith("ing")) w = w.slice(0, -3);
  else if (w.length > 4 && w.endsWith("ies")) w = `${w.slice(0, -3)}y`;
  else if (w.length > 4 && w.endsWith("es")) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) w = w.slice(0, -1);
  if (w.length > 4 && w.endsWith("ed")) w = w.slice(0, -2);
  return w;
}

export function memoryTokens(text: string): Set<string> {
  return new Set(text.toLowerCase()
    .split(/[^a-z0-9\u0980-\u09FF]+/)
    .filter((w) => w.length > 2)
    .map(stemWord));
}

/** Jaccard over precomputed token sets — never re-tokenize per pair. */
export function tokenSimilarity(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  let hit = 0;
  for (const w of small) if (big.has(w)) hit += 1;
  return hit / (a.size + b.size - hit);
}

/** Hashed stem tokens of a forgotten fact: enough to stop past-chat
 * snippets resurrecting it, without keeping the fact itself. */
export function forgottenTokenHashes(text: string): string[] {
  return [...memoryTokens(text)].slice(0, 40).map((w) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < w.length; i++) { h ^= w.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(16).padStart(8, "0");
  });
}

const KIND_IMPORTANCE: Record<string, number> = {
  profile: 1, correction: 0.95, preference: 0.9, routine: 0.8,
  person: 0.75, place: 0.7, episode: 0.45,
};

/**
 * Daily background consolidation (Muse memory-job pattern): runs
 * server-side even when the PWA never opens. Deterministic only —
 * sanitize, near-duplicate tombstone (newer wins), importance stamp,
 * value cap. Idempotent: unchanged input reports changed=false so
 * the vault is not rewritten daily for nothing.
 */
export function consolidateRecords(
  input: unknown[], now = Date.now(),
): { records: PolicyRecord[]; removedDuplicates: number; prunedExpired: number; changed: boolean } {
  const clean = (input ?? [])
    .map((r) => sanitizeMemoryRecord(r, now))
    .filter((r): r is PolicyRecord => r !== null);
  const visible = clean.filter((r) => !r.deleted && r.text
    && !(r.validUntil !== undefined && r.validUntil <= now));
  const sets = visible.map((r) => memoryTokens(r.text));
  const postings = new Map<string, number[]>();
  sets.forEach((set, i) => {
    for (const w of set) {
      const list = postings.get(w);
      if (list) list.push(i); else postings.set(w, [i]);
    }
  });
  const remove = new Set<string>();
  const seenPair = new Set<string>();
  for (const list of postings.values()) {
    if (list.length > 120) continue;
    for (let a = 0; a < list.length; a += 1) {
      for (let b = a + 1; b < list.length; b += 1) {
        const key = `${list[a]}:${list[b]}`;
        if (seenPair.has(key)) continue;
        seenPair.add(key);
        const x = visible[list[a]]; const y = visible[list[b]];
        if (x.kind !== y.kind && x.kind !== "correction" && y.kind !== "correction") continue;
        if (tokenSimilarity(sets[list[a]], sets[list[b]]) < 0.82) continue;
        remove.add(x.updatedAt <= y.updatedAt ? x.id : y.id);
      }
    }
  }
  let prunedExpired = 0;
  const next = clean.map((r) => {
    if (r.deleted) return r;
    const ageDays = Math.max(0, (now - r.updatedAt) / 86_400_000);
    const importance = Math.round(Math.min(1,
      (KIND_IMPORTANCE[r.kind] ?? 0.6) * 0.55 + r.confidence * 0.2
      + Math.exp(-ageDays / 180) * 0.15
      + (r.source === "you said" ? 0.1 : 0.085)) * 1000) / 1000;
    // Meditate prune (brainmaxxing pattern, MIT): facts expired
    // >30d ago are invisible already; tombstone so they stop
    // syncing/counting. Grace period; live facts never pruned.
    const expired = r.validUntil !== undefined
      && r.validUntil <= now - 30 * 86_400_000;
    if (expired) prunedExpired += 1;
    if (remove.has(r.id) || expired) {
      return { ...r, deleted: true, text: "", updatedAt: now, importance,
        forgottenTokens: forgottenTokenHashes(r.text) };
    }
    return r.importance === importance ? r : { ...r, importance };
  });
  const records = capMemoryRecords(next, 500);
  return {
    records,
    removedDuplicates: remove.size,
    prunedExpired,
    changed: JSON.stringify(records) !== JSON.stringify(input),
  };
}
