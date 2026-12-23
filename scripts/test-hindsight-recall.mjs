import assert from "node:assert";
import { toTypedFact, extractEntities, recallFacts, rrfFuse } from "../api/_hindsight-recall.ts";
import { selectMemories } from "../src/context-assembly.ts";
const now = Date.UTC(2026, 11, 23);
// typed facts + attribution (poisoning guard: source preserved)
const f = toTypedFact({ id: "1", kind: "preference", text: "Shifat prefers quiet UI in Starfall", source: "user" });
assert.equal(f.factKind, "world"); assert.equal(f.source, "user");
assert.equal(toTypedFact({ id: "2", kind: "episode", text: "Agent merged PR" }).factKind, "experience");
assert.equal(toTypedFact({ id: "3", kind: "observation", text: "Belief" }).factKind, "observation");
assert.ok(extractEntities("Shifat uses Starfall with Jehad123-lab").includes("starfall"));
// RRF math
const fused = rrfFuse([["a", "b"], ["b", "c"]]);
assert.equal(fused[0].id, "b"); // in both arms wins
// entity arm: query mentions Jehad, fact about Jehad+Starfall surfaces even without query words overlap beyond entity
const records = [
  { id: "a", kind: "person", text: "Jehad123-lab contributes to Starfall server slices", updatedAt: now },
  { id: "b", kind: "episode", text: "Bought rice at the market yesterday morning", updatedAt: now },
  { id: "c", kind: "preference", text: "Prefers quiet calm interfaces always", updatedAt: now },
  { id: "d", kind: "episode", text: "Starfall deploy finished and Sentry stayed quiet", updatedAt: now },
];
const hits = recallFacts(records, "What did Jehad123-lab do?", { now });
assert.equal(hits[0].record.id, "a");
assert.ok(hits[0].arms.entity >= 1 && hits[0].rrf > 0);
// lexical arm still exact
assert.equal(recallFacts(records, "rice market", { now })[0].record.id, "b");
// integration: selectMemories uses RRF ordering, core still pinned, irrelevant gated
const sel = selectMemories(records, "Jehad123-lab Starfall", { now });
assert.ok(sel.some((r) => r.id === "a")); assert.ok(!sel.some((r) => r.id === "b"));
// forget: deleted never recalled
assert.ok(!recallFacts([{ ...records[0], deleted: true }], "Jehad123-lab", { now }).length);
console.log("hindsight recall ok");
