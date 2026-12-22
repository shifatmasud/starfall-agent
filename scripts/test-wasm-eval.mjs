// WASM verdict guard (2026-12-22): no WASM in the hot paths until a
// measured kernel dominates. Hands/decision waits are network/model;
// routing/memory/PCM are single-digit ms in JS. A .wasm module would
// also break single-module quota-split provisioning. See
// WASM-EVALUATION.md for measurements and revisit triggers.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const doc = readFileSync(new URL("../WASM-EVALUATION.md", import.meta.url), "utf8");
assert.match(doc, /not now — measured/, "verdict recorded");
assert.match(doc, /Trigger to revisit/, "revisit trigger recorded");

for (const dir of ["../api/", "../src/", "../cloudflare/"]) {
  for (const f of readdirSync(new URL(dir, import.meta.url))) {
    if (!/\.(ts|tsx)$/.test(f)) continue;
    const src = readFileSync(new URL(dir + f, import.meta.url), "utf8");
    assert.doesNotMatch(src, /WebAssembly\.|\.wasm["']/, `${dir}${f} stays WASM-free`);
  }
}
// Provisioning stays single-module (one worker.js per user home).
const provision = readFileSync(new URL("../api/_provision.ts", import.meta.url), "utf8");
assert.match(provision, /main_module: "worker\.js"/, "single-module provisioning");
// Memory hot loop keeps the cached-doc design (no per-doc scans).
const ctx = readFileSync(new URL("../api/_context-assembly.ts", import.meta.url), "utf8");
assert.match(ctx, /cachedDoc/, "cached doc design");
assert.doesNotMatch(ctx, /for \(const x of doc\)/, "no per-doc term scan");
console.log("wasm-eval: all passed");
