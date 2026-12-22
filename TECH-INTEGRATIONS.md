# Tech integrations — verdicts (2026-12-22)

Law: fastest hands + decision, memory first, calm clutter-free UI,
scalable + reliable, free, per-user own quota, never hardcode,
no fallback without approval, screenshot-judge every UI change.

## Adopted now: Gemini Live session resumption + context compression

Root cause: Live WebSocket dies at ~10 min (Google docs) and audio
sessions cap at 15 min without compression. Starfall showed
"Voice chat is ending soon. Tap the voice button to talk again" —
a routine socket rotation broke the conversation and lost context.

Fix: `sessionResumption` + `contextWindowCompression`
(slidingWindow) in every Live setup; latest resumable handle kept
in memory only; on goAway the resume token is prefetched in
parallel with the drain window, then only the socket swaps —
mic, playback, memory-first instruction and context survive.
Unexpected drops resume the same way, bounded to 3 attempts,
then one plain close. Fresh server token per reconnect; the key
never reaches the browser. Zero UI, zero settings, $0.

Speed: token prefetch overlaps goAway drain, so the swap is one
WebSocket handshake, not token-mint + handshake in series.

## Evaluated, trigger-gated (not built prematurely)

| Integration | Free reality | Verdict |
|---|---|---|
| Workers AI embeddings (10k neurons/day) | Binding per home, own quota | Trigger: BM25 recall benchmark proves semantic gap. Query embedding adds a network trip before reply — only on low BM25 confidence. |
| Vectorize (5M stored / 30M queried dims/mo) | Index provisioning per user | Same trigger; DO SQLite vectors first, Vectorize only past cap. |
| Queues (10k ops/day, 24h retention) | Queue + consumer provisioning | DO alarm + cron already retry; trigger: schedule precision/retry pain. |
| Workflows (3k steps/day) | Durable steps | Trigger: multi-hour agent jobs needing step durability. |
| AI Gateway (core free) | Gateway per account, caching/logs | Trigger: text-lane cache hit proof; adds hop + provisioning today. |
| KV / D1 | 100k reads/day, 5GB | DO SQLite vault already; second store = split truth. Rejected. |
| Realtime SFU/TURN (1TB/mo) | WebRTC media | Gemini Live is speech-to-speech WS; SFU adds cascade latency. Rejected. |
| Code Mode / Dynamic Workers | Workers Paid | Best future hands upgrade; trigger: paid decision or free availability. |
| WASM kernels | Measured | Local paths single-digit ms; waits are model/network. Revisit: tracking/embeddings/whisper. |

Already live and not rebuilt: one-shot propose+execute, warm MCP
sessions, learned routes, parallel fan-out, token prewarm on press,
preconnect to Google, AudioWorklet mic, NON_BLOCKING tools,
Browser Run binding, InstaBox hand, BM25 memory + consolidation.
