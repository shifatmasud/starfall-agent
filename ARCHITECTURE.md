# Starfall architecture — module map (DX)

Rule: small pure modules, one token source, App.tsx is composition only.

**Full server side — architecture law (2026-12-22):** signed in,
backend/memory/schedules/chat/history/MCP discovery/routing/
execution/Gemini key/tool index all live server-side tied to Cloudflare
OAuth (`api/_dispatch.ts` is the one routing/discovery/execution
core, shared by cron and `/api/connector?action=dispatch|choose`).
Browser is a thin shell only: mic, speaker, render, input, cache —
no client-side agent logic, secrets, fallback or duplicates for
signed-in work. Background schedules/agents run with the machine
off and browser closed. Zero guest: signed out shows only the sign-in gate. Render-local app
actions (theme/settings screens) are the only browser execution.
**Remote MCP servers only — no local MCP:** public HTTPS only;
localhost/private URLs rejected in UI, client and server. Auth is
prefilled `Authorization: Bearer` key, arbitrary custom headers
(`src/mcp-headers.ts`, one shared parser), or OAuth
(`src/oauth-discovery.ts`, parallel + cached) — quiet choice.
Keys/headers encrypted in the profile store, never returned,
logged or indexed.

**Memory-first context law (2026-12-22):** any model must read
memories first on the chat thread. `src/context-assembly.ts` is the
one assembler for Live voice, flash text, Decision background and
scheduled/background agents: relevant saved memories (corrections
win, relevance/importance/recency, capped, secrets/private URLs
stripped) → newest thread window (exchanges atomic, clear markers
honoured) → current request last. Stable prefix (law + memories)
is cacheable; dynamic thread goes last. Signed-in text/Decision/
cron/dispatch assemble server-side from the account vault and
ignore client-sent context; Live setup uses the same
assembler over the server-assembled context. No duplicate memory system.
Memoh patterns adapted (never AGPL code): typed fragments
(slot/trust/conflict/retention/budget/source ids), correction
supersession + duplicate/budget drop reasons, BM25-style retrieval,
deterministic compaction frontier (extractive session summary +
covered-through id/source hash, raw thread retained), stable-prefix
cache key + dynamic hash + per-fragment token telemetry, and
Extract-Decide-Apply formation planning with provenance in
`src/memory-optimizer.ts`. Planned only: LLM compaction summaries,
embeddings/pgvector, provider cache-hit telemetry.
**Live vs planned:** this file describes the repository. Hosted live
follows `main` only after deployment + live verification; do not call
in-repo/planned work live before that proof.

**Quota isolation (2026-12-22):** private Cloudflare Free home,
owner account pinned (`api/_owner.ts`); only Shifat is the user now.

**Hosting law (2026-12-22, supersedes all earlier hosts):**
Cloudflare Free only — no Netlify, no Vercel, no GitHub login.
One Worker + Static Assets, Durable Object SQLite vault
(`api/_store.ts`, binding `OWNER`), native Browser Run binding,
Cron Triggers (`*/5` + daily) and the Durable Object alarm.
Entry Worker provisions each user's own home on their quota;
see QUOTA-SPLIT.md. Public signup is not open yet: the OAuth
client stays private until domain verification and public
promotion complete.

New code goes in the module that owns the concern — never grow App.tsx.

## Tokens (single source)
- `src/theme.ts` — exact Shade-DS Theme.tsx mirror: color/space/radius/
  time/type/opacity/height, custom 1px borders (`getBorder1px`), CSS var
  injection (`getShadeCssVars`, incl. layout `--z-*` / `--page-gutter`).
- `src/motion.ts` — springs/eases; durations only from theme Time tokens.
- `src/tokens.ts` — facade: import tokens from here in new code.
- Guard: `npm run check` fails on hex/plain-border outside theme.ts.

## Pure logic (mock-tested, no DOM/network)
- `src/route.ts` hash routing · `src/labels.ts` plain-words labels
- `src/mcp-state.ts` connector state merges · `src/connecting.ts` deadlines
- `src/oauth-pending.ts` / `src/oauth-refresh.ts` sign-in survival
- `src/app-tools.ts` LLM app-control catalog · `src/dispatcher.ts` deterministic dispatch · `src/tool-router.ts` zero-token tool routing · `src/memory-optimizer.ts` background memory classification
- `src/toasts.ts` calm stacked bottom-center status/activity popups
  (dedupe/cap/classify; Activity history stays complete, progress and
  conversation never pop up) · `src/components/ToastStack.tsx` render
- `src/storage-keys.ts` every localStorage key (values frozen forever)
- `src/thread.ts` persistent chats per account: every message carries
  chatId, sessions derived for sidebar Recents/search/open/delete,
  active chat syncs last-write-wins, Cloudflare account vault + per-login
  local cache, tombstone/chat-delete/legacy-clear merge, secrets
  refused, relevant past-chat snippets for memory-first context ·
  `scripts/test-thread.mjs` mocks
- `src/edge.ts` edge cases: connectivity notices, stale-chunk crash
  recovery (one guarded auto-reload), plain-words errors, storage
  that never throws · `src/components/ErrorBoundary.tsx` calm crash
  screen (never a blank page, raw errors never shown)

## Runtime modules
- `src/live.ts` Gemini Live 1 hears/replies/calls tools · `src/live-tools.ts` compact declarations · `src/tool-index.ts` cloud tool index/retrieval · `src/tool-args.ts` typed-argument planner/validation · `src/live-config.ts` model/voice defaults (Live 1, Nika) · `src/gemini.ts` Live/text/background-classifier client
- `src/voice-ready.ts` voice/text contract: voice only on
  voice-button tap (no auto-ready); typed text routes live /
  typed-pipeline / demo and never opens Live for conversation
  (server text lane `/api/gemini?action=text-reply`)
- `src/background-live.ts` background listening: AudioWorklet mic capture
  (audio thread, unthrottled), media-element output + Media Session
  controls, wake-lock reacquisition, auto-resume. Honest limit: no web
  API guarantees screen-off mic; OS may suspend background pages, closing
  tab/browser stops Live. SW reload defers while Live is active.
- `src/mcp.ts` remote MCP client · `src/mcp-oauth.ts` OAuth + refresh · `src/mcp-headers.ts` Bearer/custom headers · `src/pool.ts` bounded fanout
- `api/_dispatch.ts` server routing/discovery/execution core · `api/_mcp-call.ts` server MCP executor (header injection)
- `src/context-assembly.ts` memory-first context (all model lanes) · `src/memory.ts` memory/schedules/cloud · `src/memory-optimizer.ts` background dedupe/importance (Decision only ambiguous pairs) · `src/voice-ready.ts` voice tap-only/text routing · `src/upsy-apps.ts` nested Upsy app discovery · `src/schedule.ts` recurrence
- `src/auto-sync.ts` 24/7 sync queue · `src/byok.ts` encrypted vault
- `src/attachments.ts` files · `src/pwa.ts` SW/install · `src/ui-sounds.ts`

## UI
- `src/App.tsx` composition + state orchestration (shrinking; extract first)
- `src/components/primitives.tsx` AccordionBody/MoreDisclosure/LabelSlot/SwitchRow
- `src/components/SettingsView.tsx` lazy chunk (off home path)
- `src/components/core/` exact Shade-DS clones (Button variants untouched)
- `src/styles.css` + `styles.settings.css` — token vars only, no raw values

Scalability law + ceilings/triggers: `SCALABILITY.md`.

## Verify before push
`npm run verify` (= check + test + build), then live-verify bundle.
CI workflow is prepared locally; pushing it needs GitHub `workflow`
permission on the Upsy GitHub connection.
Edge rules: offline/online speaks once in the toast stack; a crash
shows the calm Reload screen; storage failures degrade, never throw.
Motion rules: page = blur fade only; accordion = height only, opaque;
click/drag = gentle spring; appear/depart = easeOutBack/easeInBack.
Notifications: stacked temporary popups bottom center, never eye-catchy
(no color/icon/sound/shadow); ongoing Listening/Connecting/Working is
one sticky popup in the same stack on the Hello homepage only (never
chat/Settings), pinned nearest the composer and leaving when the
state ends or a thread begins — no top status label. Demo-voice
status is that popup, never a chat message.
Confirm bars, form validation, and the sync code stay contextual.
