# Starfall

![Starfall logo](public/og.png)

**Everyone is loud. Starfall is quiet. The quietest way to get things done.**

Starfall is a humane, voice-first agent and installable PWA. Tap the
voice button and talk, or type — voice is never required for text.
It answers in plain English, acts through remote MCP hands, remembers
what helps, and keeps schedules running in your own cloud home even
when your phone and browser are closed — even with your machine off.

- Private home (owner): https://starfall.shifatmasud.workers.dev
- Entry (quota-split provisioning): https://starfall-entry.shifatmasud.workers.dev
- License: MIT

> Honest status (2026-12-22): the owner home and entry above are live
> on Cloudflare Free and verified after deploy. Public signup is **not**
> open yet — the Cloudflare OAuth client is still private while domain
> verification for public promotion is in flight (see
> [QUOTA-SPLIT.md](QUOTA-SPLIT.md)). Do not claim public signup until
> that verification, public promotion, and a real second-account
> provisioning proof are done.

## Formula

**Gemini Live + deterministic tool router + MCP + Cloudflare OAuth +
Cloudflare Free = Starfall**

Google is the brain, Cloudflare is the home. Gemini Live hears,
replies, and calls tools. A deterministic server-side router (zero
model calls, zero routing tokens) chooses long-tail tools across
top-level, nested Upsy-app, and custom remote MCP tools; clear
winners execute in one server trip, ambiguous requests clarify
instead of guessing, and risky actions (send, delete, pay) always
wait for a spoken yes. Gemini Decision classification runs only in
the background (memory duplicate/importance, event conditions) —
never in tool discovery, routing, calling, or gating. Default
voice: **Nika**. Voice starts only when you tap the voice button;
long sessions resume underneath via session resumption and context
compression instead of dying at the connection rotation.

Typed replies use Gemini Flash by default. Optionally, Settings →
AI key → **Continue with ChatGPT** lets a ChatGPT Plus or Pro plan
answer typed replies, memory-first like Gemini, with no API key.
OpenAI's open-source plan-usage flow does not include the Free plan,
so Free cannot share usage; voice stays Gemini Live either way.
There is no silent fallback between providers.

## Architecture — full server side, Cloudflare Free only

No Netlify, no Vercel, no GitHub login, no shell, no client fallback,
no duplicates, no cloud toggle, no guest mode. Signed out, you see
one quiet sign-in screen and nothing else loads.

- **Home:** one Cloudflare Worker + Static Assets per user, on that
  user's own Cloudflare Free quota. The entry Worker stores nothing;
  on Cloudflare sign-in it provisions or updates the user's own home
  (Worker, assets, Durable Object, Browser Run binding, crons) with a
  one-time consent token that is used once and discarded. Users never
  manually host anything.
- **Store:** the owner Durable Object's SQLite database is the
  encrypted vault — memory, chats and past chats, schedules,
  connectors and their secrets, AI keys, preferences, and the
  Computer workspace. No R2, D1, or KV: one strongly consistent
  store, chunked values, atomic overwrites. Secrets are AES-GCM
  encrypted server-side and never returned, logged, or indexed.
  That is server-side encryption, not end-to-end — plainly, so 24/7
  schedules can run.
- **Browser is a thin shell:** microphone, speaker, screen, typing,
  rendering, first-paint cache. Backend, memory, schedules, chat
  history, MCP discovery/routing/execution, keys, and OAuth all live
  server-side.
- **Computer:** persistent encrypted workspace + native Cloudflare
  Browser Run Chromium (read/screenshot, 10 browser-min/day free,
  sleeps idle) in every provisioned home + remote MCP hands.
  InstaBox's free plan is a default connector preset (hosted MCP,
  your own API key pasted once; the free machine pauses after
  30 minutes idle — a cloud hand, not a 24/7 home). No shell by
  design, and no fake click/type/run success.
- **Connectors:** remote HTTPS MCP only — no local MCP. Upsy, InstaBox,
  and pods by default, plus any custom remote server by link with a
  prefilled `Authorization: Bearer` key field, arbitrary custom
  headers, or OAuth. Upsy is hardened to never disconnect: refresh
  before expiry, single-flight token rotation, cloud keepalive,
  no-wipe grant merges, and bounded auto-reconnect.
- **Free limits, plainly:** 100k requests/day, 10ms CPU per request
  (network wait excluded), Durable Object SQLite quotas, 5 crons per
  account, Browser Run 10 min/day. Design answers: deterministic
  routing, warm MCP sessions (one trip per warm call), learned
  routes for repeat commands, parallel fan-out for independent
  actions, smart result compaction, unchanged-sync skips, and a
  due-index so idle cron ticks load nothing. See
  [SCALABILITY.md](SCALABILITY.md).

First principles plus inversion, scalability and reliability first —
for everything. Memory is the most important thing; see below.

## Memory — most important, on by default

Persistent memory and 24/7 scheduling are on by default in every
home; there are no cloud/memory toggles to manage. New users start
with blank memory in their own home — nothing about any other user
is hardcoded or shared.

**Memory-first law:** every model lane — Gemini Live voice, typed
text, background classification, scheduled/background agents — reads
relevant saved memories first, then the chat thread, then the
current request, before answering, acting, or classifying. One
server assembler builds typed fragments (law → memory → summary →
thread → past chats) with trust, conflict, retention, and per-lane
budgets. Retrieval is BM25-style with kind/importance/confidence/
recency weighting; a pinned core block (profile, preferences,
corrections) is always present and everything else must earn
injection by relevance. Corrections supersede older facts
temporally — ended facts never inject again, history is kept.
Duplicates update at the write door instead of filling the cap.
Caps evict by value with tombstones reserved, so deleted memories,
chats, schedules, and connectors cannot resurrect from a stale
device. A deterministic compaction frontier summarizes older turns
(decisions and open tasks first, raw chats retained), and a daily
cloud consolidation tidies memory even when the app is closed.
Patterns were studied from Memoh, Mem0, Letta, Zep/Graphiti, and
Cognee — patterns only, no AGPL code; see
[MEMOH-CONTEXT-MEMORY.md](MEMOH-CONTEXT-MEMORY.md). Embeddings and
graph memory are trigger-gated on measured recall gaps, not added
on speculation.

Past chats live server-side in the encrypted vault: Recents grouped
by time, search by title or message, open to continue, delete
everywhere. Sync is automatic — there is no Sync button.

## Cloud-offline — the cloud keeps working

Offline means cloud: schedules, reminders, memory tidy, and queued
confirmations survive the app closing, the phone turning off,
transient tool failures (bounded retry with backoff), crashes
mid-run, and quiet hours (a night reminder delivers in the
morning instead of vanishing). Risky or ambiguous cloud work waits
calmly in Schedules as “Needs your yes” — never run silently, never
duplicated. Typed messages written offline queue on-device once and
drain in order on reconnect.

## Fastest hands and decisions

Hands and decision-making fastest means greatest UX, so the surface
stays calm while the inside is a speed demon: one-shot tool
propose/route/plan/execute in a single server trip, MCP handshakes
prewarmed on voice-tap intent and kept warm per isolate, nested
Upsy-app discovery only for relevant apps (cached, parallel),
learned routes that skip re-discovery for repeat commands, parallel
execution of independent actions, and result compaction that keeps
the head, the salient lines, and the tail within budget. Voice
token minting starts on press intent; voice itself still starts
only on tap. WASM was measured and rejected for now — the waits are
model and network time, local paths already cost single-digit
milliseconds; see [WASM-EVALUATION.md](WASM-EVALUATION.md). Google
ADK and Antigravity were likewise evaluated as runtimes and
rejected for a free per-user Worker home; their best patterns
(typed tools, declarative generative UI, multimodal parts) were
adopted instead — see [ADK-GENUI-MULTIMODAL.md](ADK-GENUI-MULTIMODAL.md)
and [HARNESS-REFERENCES.md](HARNESS-REFERENCES.md).

## Input and output

- Paste or drop screenshots and files into the composer; share
  text/links to Starfall or open `?ask=…` to prefill the composer —
  prefill only, never auto-send.
- Images, audio, video, and PDF attachments ride the typed lane as
  bounded multimodal input on your own key.
- Tool results land in chat as real media: image, video, audio, and
  file output render inline (bounded, https-only links, never
  autoplay), so “send me a screenshot” actually sends it. Media
  bytes stay in session; past chats keep a quiet meta chip so the
  vault stays small.
- The model can show one calm generative card (fixed catalog,
  Shade-DS rendered, primary action first) when a choice is clearer
  than sentences. No code crosses the trust boundary.
- Saved-memory macros expand typed phrases
  (`Macro "morning": check mail and schedules`) — exact phrase only,
  one expansion, no recursion.
- Zero-click avatar: provider photo, then public GitHub avatar,
  then Gravatar, then initials — generic for every signed-in user.

## UI — quiet, clutter-free, Shade-DS exact

Cleaner usable interface is the better interface: reduce cognitive
load and interaction cost, no duplicates, every element earns its
place or is removed. The sidebar is bare minimum — Connectors,
Memory, Schedules, AI key, Account (Sound and Theme live in
Account). Settings expose only essential selectors: Gemini/ChatGPT
model, voice, thinking/reasoning, creativity, reply length.

**UI is clean, API is full control.** Every Starfall API route is
catalogued and exposed to the agent model for fine-grained control
of the whole PWA, with safe gates: reads are free, state changes
park for a spoken yes, destructive actions confirm, and secrets,
cron internals, and unknown routes are refused plainly.

All frontend design comes from
[Shade-DS](https://github.com/shifatmasud/Shade-DS): Theme.tsx
tokens for color, type (Inter), spacing, radius, motion, and
borders — custom 1px borders only, never plain CSS borders. Exact
components and sub-components with their dependencies, never
near-equivalents: Button (Primary top/left first, then Secondary,
Tertiary, Destructive last), Accordion (height-only), SegmentedTab,
monochrome Toggle, Select with its premium following hover pill
(also learned for sidebar/settings rows), Input, TextArea,
AnimatedCopyIcon, SuccessLayer, StateLayer, RippleLayer, and the
sound service. Page transitions are blur-fade only; motion is
gentle, never snappy or slow; hover state layers grow and shrink in
exactly 300ms. The logo lockup is “Starfall” only, Label L, star
1.5 : text 1 against cap-height/baseline-trimmed text, center-center
at any size. See [HUMAN-UX.md](HUMAN-UX.md).

## Deploy your own home (Cloudflare Free, $0)

1. Create a Cloudflare OAuth client (private to start), redirect
   `https://<your-worker>/api/auth/callback`, scope
   `account-settings.read` only for sign-in. Provisioning consent
   additionally requests `workers-scripts.admin`; the token is used
   once and discarded, with PKCE and no shared client secret in
   user homes.
2. Set secrets with `wrangler secret put` — never commit values:
   `AUTH_SECRET`, `CRON_SECRET`, `CLOUDFLARE_OAUTH_CLIENT_ID`,
   `CLOUDFLARE_OAUTH_CLIENT_SECRET`,
   `STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID`, `STARFALL_OWNER_EMAIL`.
   Optional: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
   for web push. Browser Run uses the native `BROWSER` binding in
   `wrangler.jsonc` — no token.
3. No bucket to create: the vault is the owner Durable Object's
   SQLite database, provisioned by the migration in
   `wrangler.jsonc`, with Static Assets, the Browser Run binding,
   and crons `*/5 * * * *` plus daily.
4. Build and deploy, then verify live before claiming done:

```bash
npm install
npm run verify     # private-pattern guard + full test suite + build
npm run cf:deploy  # build + wrangler deploy
```

Verify `/api/auth/me`, the connector owner gate, sign-in, greeting,
Recents, and Connectors on the deployed Worker, phone and desktop.

Bring your own free Gemini key from
[AI Studio](https://aistudio.google.com/apikey) and paste it in the
UI only — never in chat or code. It is stored encrypted server-side
in your home. **Free tier is $0, but Google may use free-tier data
to improve its products; a paid key does not.** Say that plainly
wherever privacy is claimed. No secrets or private endpoints belong
in this repo; `scripts/check-private.mjs` fails the build on
private-URL and secret patterns.

## Starfall as an MCP server

Settings → MCP shows the guide in-app. Auth is **OAuth 2.1 or an API
key, only as `Authorization: Bearer`** — no sync code, no cookie auth.
OAuth discovery lives at `/.well-known/oauth-protected-resource` and
`/.well-known/oauth-authorization-server` (dynamic registration, PKCE
S256, refresh rotation). API keys are created/revoked in Settings,
shown once, stored hashed.

Tools give other agents full platform access — more than the UI:
memory recall/list/remember/forget, past chats, schedules,
speak/confirm, connectors, run Starfall's agent with its hands, ask
its models, computer files/browser, account/AI controls, and the
full API catalog + call. Secrets are never returned or accepted;
destructive calls need `confirmed:true`; cron/auth internals refused.

## Honest limits

- Public signup is not open yet (domain verification + public OAuth
  promotion + second-account proof pending). Self-hosting your own
  home from this repo works today.
- Browser Run free is 10 browser-min/day; every free cloud machine
  pauses when idle. Starfall is 24/7-available, not 24/7-open.
- ChatGPT plan usage needs Plus or Pro; Free cannot share usage.
- Live voice/text need the browser open for mic, speaker, and
  input; schedules and background agents run server-side without it.
- Account memory is server-side encrypted, not end-to-end, so cloud
  automation can run.
- Image generation is not added yet; media output renders what tools
  return.

## Docs

- [ARCHITECTURE.md](ARCHITECTURE.md) — module map and architecture law
- [QUOTA-SPLIT.md](QUOTA-SPLIT.md) — entry, provisioning, public-signup blocker
- [SCALABILITY.md](SCALABILITY.md) — budgets, rules, ceiling triggers
- [PLATFORM-EVALUATION.md](PLATFORM-EVALUATION.md) — why Cloudflare is the home
- [DREAM-COMPUTER.md](DREAM-COMPUTER.md) — 1-tap self-hosting + browser/VM roadmap
- [MEMOH-CONTEXT-MEMORY.md](MEMOH-CONTEXT-MEMORY.md) — memory/context blueprint
- [HUMAN-UX.md](HUMAN-UX.md) — UX and cognitive laws mapped to Starfall
- [HARNESS-REFERENCES.md](HARNESS-REFERENCES.md) — top OSS agent-harness patterns
- [ADK-GENUI-MULTIMODAL.md](ADK-GENUI-MULTIMODAL.md) — ADK/Antigravity/gen-UI verdicts
- [TECH-INTEGRATIONS.md](TECH-INTEGRATIONS.md) — integration verdicts and triggers
- [WASM-EVALUATION.md](WASM-EVALUATION.md) — measured WASM verdict
- [UPSY-INTEGRATION.md](UPSY-INTEGRATION.md) — Upsy connector notes

The loud ones want your attention. Starfall wants to give it back.

## Credits

Ongoing-status Thinking Orb adapted from
[thinking-orbs](https://libraries.dev/orbs) by Jakub Antalik
(Libraries.dev), MIT licensed, with Shade-DS ink/theme/reduced-motion
adaptation. Design system:
[Shade-DS](https://github.com/shifatmasud/Shade-DS).

## Deployment

Pushes to `main` auto-deploy both Cloudflare Workers via Workers Builds: `starfall` (owner home) and `starfall-entry` (entry).

