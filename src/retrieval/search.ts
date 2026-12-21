// Retrieval search: field lists -> weighted RRF -> deterministic rerank
// -> calibrated answer / clarify / abstain.
//
// Abstention is calibrated on lexical features (coverage, exact entity
// match, trigram-only flag, margin, list agreement), never on the fused
// RRF score alone. No evidence means abstain with an explicit empty
// signal — the caller says it does not remember instead of guessing.

import { ALIASES, analyze, foldRoman } from "./analyzer";
import type { Field, RetrievalIndex } from "./index";
import { isCurrent, type LedgerRecord } from "../memory-engine";

export interface SearchOpts {
  limit?: number;
  now?: number;
  includeSuperseded?: boolean;
}

export interface HitFeatures {
  coverage: number;
  exactEntity: boolean;
  trigramOnly: boolean;
  margin: number;
  listAgreement: number;
}

export interface RetrievalHit {
  record: LedgerRecord;
  score: number;
  lists: string[];
  features: HitFeatures;
}

export interface SearchResult {
  hits: RetrievalHit[];
  decision: "answer" | "clarify" | "abstain";
  /** Query content tokens, for caller-side coverage reporting. */
  queryTokens: string[];
}

const DAY = 86_400_000;
const KIND_WEIGHT: Record<string, number> = {
  profile: 1.3, correction: 1.2, preference: 1.15, person: 1.1,
  place: 1.1, routine: 1.0, episode: 0.8,
};

function prior(r: LedgerRecord, now: number): number {
  const ageDays = Math.max(0, (now - Math.max(r.updatedAt, r.lastUsedAt ?? 0)) / DAY);
  const recency = 0.6 + 0.4 * Math.exp(-ageDays / 180);
  const confidence = 0.5 + 0.5 * Math.min(1, Math.max(0, r.confidence ?? 0.8));
  const importance = 0.7 + 0.6 * Math.min(1, Math.max(0, r.importance ?? 0.5));
  const trust = r.tainted ? 0.6
    : r.confirmed === false && (r.trust === "inferred" || r.trust === "tool" || r.trust === "import") ? 0.8
    : r.confirmed ? 1.05 : 1;
  return (KIND_WEIGHT[r.kind] ?? 1) * recency * confidence * importance * trust;
}

interface ListSpec { name: string; field: Field; weight: number; terms: string[] }

export function searchIndex(index: RetrievalIndex, query: string, opts: SearchOpts = {}): SearchResult {
  const now = opts.now ?? Date.now();
  const limit = opts.limit ?? 6;
  const q = analyze(query);
  const eligible = (r: LedgerRecord) =>
    !r.deleted && !r.quarantined && (opts.includeSuperseded ? true : isCurrent(r, now));

  if (!q.exact.length) {
    const hits = [...index.docs.values()]
      .filter((d) => eligible(d.record))
      .map((d) => ({
        record: d.record, score: prior(d.record, now), lists: ["prior"],
        features: { coverage: 0, exactEntity: false, trigramOnly: false, margin: 0, listAgreement: 0 },
      }))
      .sort((a, b) => b.score - a.score || b.record.updatedAt - a.record.updatedAt)
      .slice(0, limit);
    return { hits, decision: hits.length ? "answer" : "abstain", queryTokens: [] };
  }

  const lists: ListSpec[] = [
    { name: "exact", field: "exact", weight: 1.0, terms: q.exact },
    { name: "entity", field: "exactEntity", weight: 1.2, terms: q.exactEntity },
    { name: "roman", field: "roman", weight: 0.7, terms: q.roman },
    { name: "stem", field: "stem", weight: 0.6, terms: q.stem },
    { name: "trigram", field: "trigram", weight: 0.45, terms: q.trigram },
    { name: "kind", field: "kind", weight: 0.3, terms: q.exact },
  ];
  const N = Math.max(1, index.docs.size);
  const [k1, b] = [1.2, 0.75];
  const fused = new Map<string, { score: number; lists: Set<string>; matched: Set<string> }>();

  for (const list of lists) {
    if (!list.terms.length) continue;
    const byTerm = index.postings.get(list.field)!;
    const avg = Math.max(1, index.avgLen.get(list.field) ?? 1);
    const scores = new Map<string, number>();
    for (const term of new Set(list.terms)) {
      const posting = byTerm.get(term);
      if (!posting) continue;
      const df = posting.size;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      for (const [docId, tf] of posting) {
        const doc = index.docs.get(docId);
        if (!doc || !eligible(doc.record)) continue;
        const len = Math.max(1, doc.fields[list.field].length);
        const bm25 = idf * (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (len / avg)));
        scores.set(docId, (scores.get(docId) ?? 0) + bm25);
        if (list.name === "exact" || list.name === "roman" || list.name === "stem") {
          const entry = fused.get(docId) ?? { score: 0, lists: new Set(), matched: new Set() };
          entry.matched.add(term);
          fused.set(docId, entry);
        }
      }
    }
    const ranked = [...scores.entries()].sort((a, b2) => b2[1] - a[1]).slice(0, 50);
    ranked.forEach(([docId], rank) => {
      const entry = fused.get(docId) ?? { score: 0, lists: new Set<string>(), matched: new Set<string>() };
      entry.score += list.weight / (60 + rank + 1);
      entry.lists.add(list.name);
      fused.set(docId, entry);
    });
  }

  const querySet = new Set(q.exact);
  const hits: RetrievalHit[] = [];
  for (const [docId, entry] of fused) {
    const doc = index.docs.get(docId)!;
    const coverage = querySet.size
      ? [...querySet].filter((t) => {
          const forms = new Set([t, foldRoman(t), ...(ALIASES[t] ?? []).map(foldRoman)]);
          return doc.fields.exact.includes(t)
            || doc.fields.stem.includes(t)
            || doc.fields.roman.some((r) => forms.has(r));
        }).length / querySet.size
      : 0;
    const exactEntity = q.exactEntity.some((e) => doc.fields.exactEntity.includes(e));
    const trigramOnly = entry.lists.size === 1 && entry.lists.has("trigram");
    // Deterministic bounded rerank on top of fused RRF.
    let score = entry.score * prior(doc.record, now);
    if (coverage >= 0.99) score *= 1.25;
    if (exactEntity) score *= 1.3;
    if (trigramOnly) score *= 0.6;
    hits.push({
      record: doc.record, score, lists: [...entry.lists],
      features: {
        coverage, exactEntity, trigramOnly, margin: 0,
        listAgreement: entry.lists.size / lists.filter((l) => l.terms.length).length,
      },
    });
  }
  hits.sort((a, b2) => b2.score - a.score || b2.record.updatedAt - a.record.updatedAt);
  const top = hits[0];
  if (top && hits[1]) top.features.margin = top.score / Math.max(1e-9, hits[1].score);

  let decision: SearchResult["decision"] = "abstain";
  if (top) {
    const f = top.features;
    const strong = f.coverage >= 0.5 || f.exactEntity || (f.listAgreement >= 0.5 && !f.trigramOnly);
    const weak = f.trigramOnly || (f.coverage === 0 && !f.exactEntity);
    decision = weak ? "abstain" : strong ? "answer" : "clarify";
    if (decision === "answer" && hits[1] && f.margin < 1.15 && f.coverage < 0.99) {
      decision = "clarify";
    }
  }
  return {
    hits: decision === "abstain" ? [] : hits.slice(0, limit),
    decision,
    queryTokens: q.exact,
  };
}

