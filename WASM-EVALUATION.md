# WASM evaluation — will it make Starfall faster?

Question (Shifat, 2026-12-22): will WASM help speed, hands,
decision making, memory? Verdict: **not now — measured, not
guessed.** The waits a person feels are model generation and
network trips to hands (100s of ms). Every local compute path
WASM could accelerate already costs single-digit ms in JS, and
the one heavy loop got faster by removing repeated JS work.

## Measured (2026-12-22, Node proxy, warm)

| Path | Before | After JS fix | WASM would save |
|---|---|---|---|
| Tool routing, 400 tools (`api/_tool-router.ts`) | p50 0.53ms | p50 0.38ms | <0.4ms of a model+network wait |
| Memory select, 500 records (`api/_context-assembly.ts`) | p50 3.41ms, p95 7.87ms | p50 1.95ms, p95 3.24ms | ~1–2ms CPU, invisible beside vault+model |
| Mic PCM + base64, 4096-sample chunk | p50 0.09ms | unchanged | nothing; chunk is ~85ms of audio |

Memory select was the only real CPU risk (Workers Free = 10ms
CPU/request; network wait does not count). Root cause was not
arithmetic density: per-doc term-frequency scans over already
deduped token sets, an IDF logarithm recomputed per doc, and
duplicate/conflict sets re-tokenized per query. Fix: cache each
doc once (words + Set + significant set + safety), Set lookups,
IDF once per query term, overlap over the smaller set. Scores
are numerically identical (tf was always 0/1); memory tests pass.

## Why WASM loses here (inversion)

- **Hands:** latency is MCP/network trips and the hand itself.
  WASM cannot shorten a phone tap or an API round-trip. The wins
  were one-shot propose and warm MCP sessions (1 trip, not 3).
- **Decision:** latency is Gemini Live generation. Local routing
  is 0.4ms; even 10× faster is unfeelable.
- **Memory:** data is strings/sets in JS. Marshaling 500 docs
  into WASM linear memory per query costs what the arithmetic
  saves, unless a numeric index is prebuilt and kept resident —
  new state, new invalidation bugs, for ~2ms.
- **Provisioning:** quota-split uploads ONE `worker.js` module
  into each user's own Cloudflare account (`api/_provision.ts`,
  `main_module: "worker.js"`). A `.wasm` module means multi-module
  upload, release-manifest changes, and a new failure mode in
  every user's home — against scalability/reliability first.
- **Weak phone:** client WASM adds download + compile on a Galaxy
  M02s-class device to save 0.09ms of PCM work per chunk.
- **No fallback rule:** a WASM load failure would need a JS
  fallback to be safe; Shifat banned fallbacks. One proven path.

Cloudflare does support imported WASM modules in Workers, inside
the same 10ms Free CPU and 128MB isolate memory — it is a tool
for dense numeric kernels, not a general speed switch.

## Trigger to revisit (evidence-gated)

Adopt WASM only when a measured kernel dominates: on-device
eye/mouth tracking (MediaPipe WASM already deferred in
`deferred/tracking.ts`, loaded only if enabled), local
embeddings/whisper, image/video processing, or memory records
growing far past the 500 cap with a resident numeric index.
Until then: JS, cached, bounded — calm and reliable.

Benefit: memory CPU ~43% lower p50, no new dependency, no
provisioning risk. Cost: $0.
