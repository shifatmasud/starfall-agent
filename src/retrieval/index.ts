// In-memory inverted index over decrypted Ledger records.
//
// Why not a persistent encrypted sharded index in IndexedDB? Double-check
// against the actual code: memory is capped at 500 records x 500 chars,
// stored as one AES-GCM blob, decrypted once and cached in memory
// (memory.ts). The wrapping key is a non-extractable AES-GCM CryptoKey
// (byok.ts) — it cannot derive HMAC/HKDF subkeys for shard ids. A
// persistent index would duplicate plaintext-derived data at rest, need a
// new key hierarchy and migration/outbox machinery, and buy nothing at
// this corpus size: building this index from decrypted records is
// sub-millisecond-to-milliseconds and queries touch only posting lists.
// Scale gate: revisit a persistent encrypted index only if the record cap
// rises past ~50k chunks or profiling shows a p95 miss. Until then the
// safest index is the one that never touches disk: no plaintext terms in
// IndexedDB, nothing to leak, rebuild is free, rollback is dropping it.

import { analyze, type Analyzed } from "./analyzer";
import type { LedgerRecord } from "../memory-engine";
import { searchIndex, type SearchOpts, type SearchResult } from "./search";

export type Field = "exact" | "stem" | "roman" | "trigram" | "exactEntity" | "kind";

export interface IndexedDoc {
  record: LedgerRecord;
  fields: Record<Field, string[]>;
  /** Parent id for chunked records; memory records are their own parent. */
  parentId: string;
}

const FIELDS: Field[] = ["exact", "stem", "roman", "trigram", "exactEntity", "kind"];

export class RetrievalIndex {
  generation = 0;
  docs = new Map<string, IndexedDoc>();
  /** field -> term -> docId -> term frequency */
  postings = new Map<Field, Map<string, Map<string, number>>>();
  avgLen = new Map<Field, number>();

  constructor(records: LedgerRecord[] = []) {
    for (const f of FIELDS) this.postings.set(f, new Map());
    for (const r of records) this.add(r, false);
    this.recomputeAvg();
    this.generation = 1;
  }

  /** Cheap content fingerprint for cache invalidation. */
  get fingerprint(): string {
    return recordsFingerprint([...this.docs.values()].map((d) => d.record));
  }

  private add(record: LedgerRecord, bump = true): void {
    this.remove(record.id, false);
    const a: Analyzed = analyze(record.text);
    const fields: Record<Field, string[]> = {
      exact: a.exact, stem: a.stem, roman: a.roman, trigram: a.trigram,
      exactEntity: a.exactEntity, kind: [record.kind],
    };
    this.docs.set(record.id, { record, fields, parentId: record.id });
    for (const f of FIELDS) {
      const byTerm = this.postings.get(f)!;
      const tf = new Map<string, number>();
      for (const t of fields[f]) tf.set(t, (tf.get(t) ?? 0) + 1);
      for (const [term, count] of tf) {
        let posting = byTerm.get(term);
        if (!posting) { posting = new Map(); byTerm.set(term, posting); }
        posting.set(record.id, count);
      }
    }
    if (bump) { this.recomputeAvg(); this.generation++; }
  }

  upsert(record: LedgerRecord): void { this.add(record); }

  remove(id: string, bump = true): void {
    const doc = this.docs.get(id);
    if (!doc) return;
    for (const f of FIELDS) {
      const byTerm = this.postings.get(f)!;
      for (const term of new Set(doc.fields[f])) {
        const posting = byTerm.get(term);
        if (!posting) continue;
        posting.delete(id);
        if (!posting.size) byTerm.delete(term);
      }
    }
    this.docs.delete(id);
    if (bump) { this.recomputeAvg(); this.generation++; }
  }

  private recomputeAvg(): void {
    for (const f of FIELDS) {
      let total = 0;
      for (const d of this.docs.values()) total += d.fields[f].length;
      this.avgLen.set(f, this.docs.size ? total / this.docs.size : 1);
    }
  }

  search(query: string, opts: SearchOpts = {}): SearchResult {
    return searchIndex(this, query, opts);
  }

  /** Structural dump for the no-plaintext test: counts and hashes only. */
  debugDump(): string {
    const parts: string[] = [`docs=${this.docs.size}`, `gen=${this.generation}`];
    for (const f of FIELDS) parts.push(`${f}:terms=${this.postings.get(f)!.size}`);
    return parts.join(" ");
  }
}

/** Convenience: build a throwaway index (small corpora, tests, eval). */
export function searchRecords(
  records: LedgerRecord[], query: string, opts: SearchOpts = {},
): SearchResult {
  return new RetrievalIndex(records).search(query, opts);
}

/** Fingerprint without building an index, for cache checks. */
export function recordsFingerprint(records: LedgerRecord[]): string {
  let h = 2166136261;
  for (const r of records) {
    const s = `${r.id}:${r.updatedAt}:${r.text.length}:${r.deleted ? 1 : 0}:${r.supersededBy ?? ""};`;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  }
  return `${records.length}:${(h >>> 0).toString(36)}`;
}
