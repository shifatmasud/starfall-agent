// Background memory optimization — Decision 2 in its proven lane.
//
// Shifat (2026-12-22): Decision 2 may help memory/background work,
// never tool discovery/routing/calling. This module is classification
// only: importance, duplicate/update/keep, compaction trigger. It
// never generates memory text, never retrieves for a reply, and never
// blocks saving/recalling. Deterministic rules run first at zero
// tokens; Decision is asked only about genuinely ambiguous duplicate
// pairs, batched async with strict caps, and any failure leaves
// memory exactly as it was. Server-side ledger (PR #32 direction)
// can reuse these pure rules behind api/server endpoints later.
import type { MemoryKind, MemoryRecord } from "./memory.ts";
import { memoryTokens, tokenSimilarity } from "./memory-policy.ts";

export interface MemoryPair {
  older: MemoryRecord;
  newer: MemoryRecord;
  similarity: number;
  verdict: "duplicate" | "ambiguous" | "distinct";
}

export interface MemoryOptimization {
  records: MemoryRecord[];
  removedDuplicates: number;
  /** Facts expired >30d ago, tombstoned (meditate prune). */
  prunedExpired: number;
  ambiguousPairs: MemoryPair[];
  compactionNeeded: boolean;
  reason: string;
}

const KIND_WEIGHT: Record<MemoryKind, number> = {
  profile: 1, correction: 0.95, preference: 0.9, routine: 0.8,
  person: 0.75, place: 0.7, episode: 0.45,
};

export function memorySimilarity(a: string, b: string): number {
  return tokenSimilarity(memoryTokens(a), memoryTokens(b));
}

/** Deterministic importance: kind + confidence + recency + source. */
export function memoryImportance(r: MemoryRecord, now = Date.now()): number {
  const ageDays = Math.max(0, (now - r.updatedAt) / 86_400_000);
  const recency = Math.exp(-ageDays / 180);
  const source = r.source === "you said" ? 1 : r.source === "starfall" ? 0.85 : 0.75;
  return Math.min(1, KIND_WEIGHT[r.kind] * 0.55
    + Math.min(1, Math.max(0, r.confidence)) * 0.2
    + recency * 0.15 + source * 0.1);
}

export function findMemoryPairs(records: MemoryRecord[]): MemoryPair[] {
  const visible = records.filter((r) => !r.deleted && r.text.trim()
    && !(r.validUntil !== undefined && r.validUntil <= Date.now()));
  // Inverted index, never O(n^2) tokenization (measured 423ms at 500
  // records before; weak phones + 10ms Worker CPU cannot afford it).
  // Token sets computed once; candidate pairs share >=1 token, exact
  // duplicates also bucket by normalized text so a token shared by
  // every record cannot hide them.
  const sets = visible.map((r) => memoryTokens(r.text));
  const postings = new Map<string, number[]>();
  sets.forEach((set, i) => {
    for (const w of set) {
      const list = postings.get(w);
      if (list) list.push(i); else postings.set(w, [i]);
    }
  });
  const candidates = new Set<string>();
  const addPair = (i: number, j: number) => {
    if (i !== j) candidates.add(i < j ? `${i}:${j}` : `${j}:${i}`);
  };
  for (const list of postings.values()) {
    if (list.length > 120) continue; // ubiquitous token: no signal
    for (let a = 0; a < list.length; a += 1) {
      for (let b = a + 1; b < list.length; b += 1) addPair(list[a], list[b]);
    }
  }
  const exact = new Map<string, number[]>();
  visible.forEach((r, i) => {
    const key = r.text.trim().toLowerCase();
    const list = exact.get(key);
    if (list) list.push(i); else exact.set(key, [i]);
  });
  for (const list of exact.values()) {
    for (let a = 1; a < list.length; a += 1) addPair(list[0], list[a]);
  }
  const pairs: MemoryPair[] = [];
  for (const key of candidates) {
    const [i, j] = key.split(":").map(Number);
    const a = visible[i]; const b = visible[j];
    if (a.kind !== b.kind && a.kind !== "correction" && b.kind !== "correction") continue;
    const similarity = tokenSimilarity(sets[i], sets[j]);
    if (similarity < 0.4) continue;
    const [older, newer] = a.updatedAt <= b.updatedAt ? [a, b] : [b, a];
    pairs.push({
      older, newer, similarity,
      verdict: similarity >= 0.82 ? "duplicate" : "ambiguous",
    });
  }
  return pairs.sort((x, y) => y.similarity - x.similarity).slice(0, 200);
}

/**
 * Zero-token pass: exact/near duplicates tombstone the older copy
 * (newer/correction wins), importance is stamped for summary order,
 * compaction trigger is measured. Ambiguous pairs are returned for
 * optional background classification — never auto-deleted here.
 */
export function optimizeMemoryDeterministic(
  records: MemoryRecord[],
  now = Date.now(),
): MemoryOptimization {
  const pairs = findMemoryPairs(records);
  const duplicateOlder = new Set(
    pairs.filter((p) => p.verdict === "duplicate").map((p) => p.older.id));
  // Meditate prune (brainmaxxing pattern, MIT): a lean memory beats a
  // bloated one. Facts whose validity ended >30 days ago are already
  // invisible everywhere; tombstone them so they stop syncing and
  // counting against the record cap forever. 30-day grace keeps a
  // just-expired fact recoverable; live facts are never pruned here.
  const expired = new Set(records.filter((r) => !r.deleted
    && r.validUntil !== undefined && r.validUntil <= now - 30 * 86_400_000)
    .map((r) => r.id));
  const next = records.map((r) => {
    if (r.deleted) return r;
    const importance = Math.round(memoryImportance(r, now) * 1000) / 1000;
    if (duplicateOlder.has(r.id) || expired.has(r.id)) {
      return { ...r, deleted: true, text: "", updatedAt: now, importance };
    }
    return r.importance === importance ? r : { ...r, importance };
  });
  const visible = next.filter((r) => !r.deleted);
  const chars = visible.reduce((sum, r) => sum + r.text.length, 0);
  const ambiguousPairs = pairs.filter((p) => p.verdict === "ambiguous"
    && !duplicateOlder.has(p.older.id) && !duplicateOlder.has(p.newer.id));
  const compactionNeeded = visible.length >= 350 || chars >= 60_000
    || ambiguousPairs.length >= 12;
  return {
    records: next,
    removedDuplicates: duplicateOlder.size,
    prunedExpired: expired.size,
    ambiguousPairs,
    compactionNeeded,
    reason: compactionNeeded
      ? `${visible.length} memories, ${chars} chars, ${ambiguousPairs.length} ambiguous pairs`
      : "within budget",
  };
}

export type DuplicateClassifier = (
  pairs: MemoryPair[],
) => Promise<Map<string, "duplicate" | "update" | "keep_both">>;

/**
 * Optional background classification for ambiguous pairs only.
 * Caps: at most 8 pairs, caller batches/debounces, failure = keep.
 * Only a high-confidence duplicate/update tombstones the older copy;
 * the newer text is never rewritten by a classifier.
 */
export async function classifyAmbiguousMemories(
  records: MemoryRecord[],
  pairs: MemoryPair[],
  classify: DuplicateClassifier,
  now = Date.now(),
): Promise<{ records: MemoryRecord[]; removed: number; classified: number }> {
  const batch = pairs.slice(0, 8);
  if (!batch.length) return { records, removed: 0, classified: 0 };
  let verdicts: Map<string, "duplicate" | "update" | "keep_both">;
  try {
    verdicts = await classify(batch);
  } catch {
    return { records, removed: 0, classified: 0 };
  }
  const remove = new Set<string>();
  for (const pair of batch) {
    const verdict = verdicts.get(`${pair.older.id}:${pair.newer.id}`);
    if (verdict === "duplicate" || verdict === "update") remove.add(pair.older.id);
  }
  return {
    records: records.map((r) => remove.has(r.id) && !r.deleted
      ? { ...r, deleted: true, text: "", updatedAt: now }
      : r),
    removed: remove.size,
    classified: batch.length,
  };
}

/** Schedule/notification risk is deterministic; no model needed. */
export function scheduleRisk(actionText: string, trusted: boolean): "safe" | "confirm" {
  if (trusted) return "safe";
  return /\b(send|delete|pay|buy|transfer|post|publish|remove|reply|type)\b/i.test(actionText)
    ? "confirm" : "safe";
}

// Extract -> Decide -> Apply (Memoh pattern, deterministic first):
// form-after-chat candidates are capped, decided against existing
// memories, and carry source-message/chat provenance. Applying a
// plan never rewrites text with a classifier; UPDATE tombstones the
// older record only through the existing optimizer path.
export interface MemoryCandidate {
  kind: MemoryKind;
  text: string;
  sourceMessageId?: string;
  sourceChatId?: string;
  action?: "ADD" | "UPDATE" | "DELETE" | "KEEP";
}
export interface MemoryFormationDecision {
  action: "ADD" | "UPDATE" | "DELETE" | "KEEP";
  kind: MemoryKind;
  text: string;
  targetId?: string;
  similarity: number;
  provenance: { sourceMessageId?: string; sourceChatId?: string; extractedAt: number };
}
export function planMemoryFormation(
  existing: MemoryRecord[],
  candidates: MemoryCandidate[],
  now = Date.now(),
): { decisions: MemoryFormationDecision[]; caps: { extracted: number; decisions: number } } {
  const extracted = (candidates ?? []).filter((c) => c?.text?.trim()).slice(0, 10);
  const visible = existing.filter((r) => !r.deleted && r.text.trim());
  const decisions: MemoryFormationDecision[] = [];
  for (const candidate of extracted) {
    const text = candidate.text.replace(/\s+/g, " ").trim().slice(0, 500);
    const provenance = {
      sourceMessageId: candidate.sourceMessageId,
      sourceChatId: candidate.sourceChatId,
      extractedAt: now,
    };
    const exact = visible.find((r) => r.kind === candidate.kind
      && r.text.trim().toLowerCase() === text.toLowerCase());
    if (exact && candidate.action !== "DELETE") {
      decisions.push({ action: "KEEP", kind: candidate.kind, text, targetId: exact.id, similarity: 1, provenance });
      continue;
    }
    let best: MemoryRecord | undefined; let bestSim = 0;
    for (const r of visible) {
      if (r.kind !== candidate.kind && r.kind !== "correction" && candidate.kind !== "correction") continue;
      const sim = memorySimilarity(r.text, text);
      if (sim > bestSim) { bestSim = sim; best = r; }
    }
    if (candidate.action === "DELETE" && best && bestSim >= 0.4) {
      decisions.push({ action: "DELETE", kind: candidate.kind, text, targetId: best.id, similarity: bestSim, provenance });
    } else if (best && bestSim >= 0.4) {
      decisions.push({ action: "UPDATE", kind: candidate.kind, text, targetId: best.id, similarity: bestSim, provenance });
    } else {
      decisions.push({ action: "ADD", kind: candidate.kind, text, similarity: bestSim, provenance });
    }
    if (decisions.length >= 20) break;
  }
  return { decisions, caps: { extracted: extracted.length, decisions: decisions.length } };
}
