# Benson speed study — what transfers to Starfall + pods

Source: https://github.com/kenveroworks/benson (MIT, patterns only, no code copied), studied 2026-12-23.

## ELI5: why Benson feels fast
Not one trick. Five small waits removed:
1. **Overlap** — streaming recognition + "Speculative Open-Mic Overlap": work starts before you finish speaking.
2. **Deterministic $0 lane** — open app/site (exact-host tab reuse), scroll, dictation, routines (`shortcuts.md`) never touch a model.
3. **Smaller eyes** — adaptive screenshot 1024px routine / 1280px detail; accessibility-tree BFS grounding + 2x zoom crop instead of full-screen vision every step; OCR snap.
4. **Warm + persistent** — voice model kept loaded, WebSocket transport with REST fallback, deterministic prompt caching, faster static-screen + Turn-1 pipeline.
5. **Escalate only when stuck** — cheap fast model default, deep model opt-in on hard/stalled turns.

## Already in Starfall (do not rebuild)
Gemini Live streaming, deterministic router (clear = execute, ambiguous = clarify), saved-memory macros, one-trip propose/route/plan/execute, warm MCP session cache, voice-tap prewarm, route cache, parallel fan-out, compact tool declarations, spoken-yes gates, undo-style confirm queue.

## Apply next, ranked ROI
1. **Pods: one-trip `observe`** (DroidPod/WinPod/BrowserPod) — tree + screenshot + status in ONE call, screenshot downscaled routine vs detail, unchanged-screen hash so agent skips re-vision. Biggest win: pod speed is round trips + image size, not model. Tree-first grounding (Benson AX BFS) before screenshot.
2. **Pods: act-and-observe batch** — click/type/scroll + wait + observe in one call; agent loop 3 trips → 1. Keep trust gates per action inside batch.
3. **Starfall: safe speculation** — on partial Live transcript, pre-route + prewarm chosen MCP session only (reversible, invisible); never execute before final words + gates. Benson overlap without wrong-action risk.
4. **Starfall: static-context reuse** — unchanged connectors/memory prefix already cached; extend hash-skip to computer/browser screenshots fed to model.
5. **Routines parity** — macros exist; add exact-host tab/app reuse hint to router for BrowserPod/WinPod open actions.

## Reject
Local voice models (Earlybird/Parakeet/ANE) — Starfall is cloud-home, weak-phone target; Gemini Live already streams. Native Swift/.NET rewrite — negative ROI. Local click model 2B — no GPU on target devices. Haiku-as-brain — Gemini free brain locked; Benson itself notes Gemini misses clicks via custom endpoints, so keep tree-first grounding to compensate.
