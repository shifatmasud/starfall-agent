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

export interface MemoryPair {
  older: MemoryRecord;
  newer: MemoryRecord;
  similarity: number;
  verdict: "duplicate" | "ambiguous" | "distinct";
}

export interface MemoryOptimization {
  records: MemoryRecord[];
  removedDuplicates: number;
  ambiguousPairs: MemoryPair[];
  compactionNeeded: boolean;
  reason: string;
}

const KIND_WEIGHT: Record<MemoryKind, number> = {
  profile: 1, correction: 0.95, preference: 0.9, routine: 0.8,
  person: 0.75, place: 0.7, episode: 0.45,
};

function tokens(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/)
    .filter((w) => w.length > 2));
}

export function memorySimilarity(a: string, b: string): number {
  const x = tokens(a); const y = tokens(b);
  if (!x.size || !y.size) return 0;
  let hit = 0;
  for (const w of x) if (y.has(w)) hit += 1;
  return hit / new Set([...x, ...y]).size;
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
  const visible = records.filter((r) => !r.deleted && r.text.trim());
  const pairs: MemoryPair[] = [];
  for (let i = 0; i < visible.length; i += 1) {
    for (let j = i + 1; j < visible.length; j += 1) {
      const a = visible[i]; const b = visible[j];
      if (a.kind !== b.kind && a.kind !== "correction" && b.kind !== "correction") continue;
      const similarity = memorySimilarity(a.text, b.text);
      if (similarity < 0.4) continue;
      const [older, newer] = a.updatedAt <= b.updatedAt ? [a, b] : [b, a];
      pairs.push({
        older, newer, similarity,
        verdict: similarity >= 0.82 ? "duplicate" : "ambiguous",
      });
    }
  }
  return pairs.sort((x, y) => y.similarity - x.similarity);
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
  const next = records.map((r) => {
    if (r.deleted) return r;
    const importance = Math.round(memoryImportance(r, now) * 1000) / 1000;
    if (duplicateOlder.has(r.id)) {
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
