// Hindsight patterns (MIT, patterns only — never its Python/Postgres
// stack) mapped to Starfall's encrypted DO vault, $0:
//  - Typed facts: world (told) / experience (agent did) /
//    observation (belief w/ evidence) / mental_model (curated page).
//    Speaker attribution (`source`) is preserved — a web page can
//    never write a world fact about the user (poisoning guard).
//  - Recall arms fused with Reciprocal Rank Fusion 1/(60+rank):
//    lexical BM25 (the FTS5 arm — in-memory over decrypted records,
//    because a plaintext FTS5 table in the DO would break the
//    encrypted-vault promise), entity graph (shared-entity hops),
//    temporal (validity + recency), core kind weight.
//  - Pure arithmetic, deterministic, zero model tokens, microseconds.
import { stemWord } from "./_memory-policy.js";

export type FactKind = "world" | "experience" | "observation" | "mental_model";
export interface TypedFact {
  id: string; factKind: FactKind; text: string;
  entities: string[]; validFrom?: number; validUntil?: number;
  source: string; evidenceIds: string[];
}
interface Rec {
  id: string; kind: string; text: string; deleted?: boolean;
  createdAt?: number; updatedAt?: number; validFrom?: number;
  validUntil?: number; importance?: number; confidence?: number;
  source?: string; evidenceIds?: string[]; entities?: string[];
}
const FACT_KIND: Record<string, FactKind> = {
  correction: "world", profile: "world", preference: "world",
  routine: "world", person: "world", place: "world",
  episode: "experience", observation: "observation",
  mental_model: "mental_model",
};
export function extractEntities(text: string): string[] {
  const out = new Set<string>();
  for (const m of text.matchAll(/\b[A-Z][A-Za-z0-9]+(?:[- ][A-Z][A-Za-z0-9]+)*\b/g)) {
    const e = m[0].toLowerCase().trim();
    if (e.length > 2 && !/^(the|this|that|when|what)$/.test(e)) out.add(e);
    for (const part of e.split(/[- ]/)) if (part.length > 2) out.add(part);
  }
  for (const m of text.matchAll(/@?([a-z0-9]+(?:-[a-z0-9]+)+)/gi)) out.add(m[1].toLowerCase());
  return [...out];
}
export function toTypedFact(r: Rec): TypedFact {
  return {
    id: r.id, factKind: FACT_KIND[r.kind] ?? "world", text: r.text,
    entities: r.entities?.length ? r.entities.map((e) => e.toLowerCase()) : extractEntities(r.text),
    validFrom: r.validFrom, validUntil: r.validUntil,
    source: r.source ?? (r.kind === "episode" ? "agent" : "user"),
    evidenceIds: r.evidenceIds ?? [],
  };
}
export function rrfFuse(arms: string[][]): { id: string; rrf: number }[] {
  const score = new Map<string, number>();
  for (const arm of arms) arm.forEach((id, i) =>
    score.set(id, (score.get(id) ?? 0) + 1 / (60 + i + 1)));
  return [...score].map(([id, rrf]) => ({ id, rrf }))
    .sort((a, b) => b.rrf - a.rrf || a.id.localeCompare(b.id));
}
// Warm-isolate caches keyed id+updatedAt+length: re-extracting
// entities/tokenizing 500 records per query breaks Workers Free CPU.
const factCache = new Map<string, TypedFact>();
const docCache = new Map<string, Set<string>>();
const cacheKey = (r: Rec) => `${r.id}|${r.updatedAt ?? 0}|${r.text.length}|${r.text.slice(0, 32)}`;
function cachedFact(r: Rec): TypedFact {
  const k = cacheKey(r); const hit = factCache.get(k); if (hit) return hit;
  const f = toTypedFact(r);
  if (factCache.size >= 2000) factCache.clear();
  factCache.set(k, f); return f;
}
function cachedDocSet(r: Rec): Set<string> {
  const k = cacheKey(r); const hit = docCache.get(k); if (hit) return hit;
  const d = new Set(words(`${r.kind} ${r.text}`));
  if (docCache.size >= 2000) docCache.clear();
  docCache.set(k, d); return d;
}
const words = (t: string) => [...new Set(t.toLowerCase()
  .split(/[^a-z0-9\u0980-\u09FF]+/).filter((w) => w.length > 2).map(stemWord))];
const KIND_W: Record<string, number> = {
  correction: 3, profile: 2.4, preference: 2, routine: 1.2, person: 1.1, place: 1, episode: 0.6,
  observation: 2.2, mental_model: 2.6,
};
export interface RecallHit<R extends Rec = Rec> {
  record: R; fact: TypedFact; rrf: number;
  arms: { lexical: number; entity: number; temporal: number; core: number };
}
/** 4-arm RRF recall over visible, currently-valid records. */
export function recallFacts<R extends Rec>(
  all: R[], query: string, opts: { now?: number; limit?: number } = {},
): RecallHit<R>[] {
  const now = opts.now ?? Date.now();
  const visible = (all ?? []).filter((r) => r && !r.deleted
    && !(r.validUntil !== undefined && r.validUntil <= now)
    && !(r.validFrom !== undefined && r.validFrom > now));
  const facts = visible.map(cachedFact);
  const qWords = words(query);
  const entitySet = new Set(facts.flatMap((f) => f.entities));
  const qEntities = new Set([...extractEntities(query),
    ...qWords.filter((w) => entitySet.has(w))]);
  const docs = visible.map((r) => cachedDocSet(r));
  const avgLen = docs.reduce((n, d) => n + d.size, 0) / Math.max(1, docs.length);
  const idf = new Map(qWords.map((w) => {
    let df = 0; for (const d of docs) if (d.has(w)) df += 1;
    return [w, Math.log(1 + (visible.length - df + 0.5) / (df + 0.5))] as const;
  }));
  const lexical = visible.map((r, i) => {
    let bm25 = 0;
    const norm = 2.2 / (1 + 1.2 * (0.25 + 0.75 * docs[i].size / Math.max(1, avgLen)));
    for (const w of qWords) if (docs[i].has(w)) bm25 += (idf.get(w) ?? 0) * norm;
    return { id: r.id, s: bm25 };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.id.localeCompare(b.id));
  // Entity graph: direct shared entity, then 1-hop co-entity facts.
  const direct = new Set(facts.filter((f) =>
    f.entities.some((e) => qEntities.has(e))).map((f) => f.id));
  const coEntities = new Set(facts.filter((f) => direct.has(f.id))
    .flatMap((f) => f.entities));
  const entity = facts.map((f) => ({
    id: f.id,
    s: direct.has(f.id) ? 2 : f.entities.some((e) => coEntities.has(e)) ? 1 : 0,
  })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s || a.id.localeCompare(b.id));
  const temporal = [...visible].sort((a, b) =>
    (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0)
    || a.id.localeCompare(b.id)).map((r) => ({ id: r.id }));
  const core = [...visible].sort((a, b) =>
    (KIND_W[b.kind] ?? 0.8) + (b.importance ?? 0.5) - ((KIND_W[a.kind] ?? 0.8) + (a.importance ?? 0.5))
    || a.id.localeCompare(b.id)).map((r) => ({ id: r.id }));
  const arms = [lexical.slice(0,64), entity.slice(0,64), temporal.slice(0,64), core.slice(0,64)];
  const rankMaps = arms.map((a) => new Map(a.map((x, i) => [x.id, i + 1])));
  const rank = (i: number, id: string) => rankMaps[i].get(id) ?? 0;
  const lexicalIds = new Set(lexical.map((x) => x.id));
  const entityIds = new Set(entity.map((x) => x.id));
  const byId = new Map(visible.map((r, i) => [r.id, { r, f: facts[i] }]));
  return rrfFuse(arms.map((a) => a.map((x) => x.id)))
    .filter(({ id }) => qWords.length === 0 || lexicalIds.has(id)
      || entityIds.has(id)
      || ["profile", "preference", "correction", "mental_model", "observation"]
        .includes(byId.get(id)!.r.kind))
    .slice(0, opts.limit ?? 50)
    .map(({ id, rrf }) => ({
      record: byId.get(id)!.r, fact: byId.get(id)!.f, rrf,
      arms: { lexical: rank(0, id), entity: rank(1, id), temporal: rank(2, id), core: rank(3, id) },
    }));
}
