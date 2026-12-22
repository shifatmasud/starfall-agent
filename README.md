# Starfall Agent

![Starfall logo](https://starfall-agent.vercel.app/og.png?v=203f24eb)

**Everyone is loud. Starfall is quiet. The quietest way to get things done.**

Live: https://starfall-agent.vercel.app · Repo: https://github.com/shifatmasud/starfall-agent

> Status honesty: this README describes the repository architecture.
> The hosted live site follows `main` after deployment; a change is
> only called live after the deployed bundle/endpoints are verified.
> Planned or in-repo work is labelled as such below, never as live.

(Old https://starfall-voice.vercel.app kept as alias if Vercel domain alias remains.)

Starfall Agent is a **humane voice agent** and an installable **PWA**. Voice
alone is sufficient; eye/mouth helpers are optional and deferred.
Talk or type in English, and it answers in plain English while it helps.

## Why use Starfall now

**Everyone is loud. Starfall is quiet. The quietest way to get
things done.**

Every other agent wants your attention — dashboards to watch,
notifications to clear, settings to manage, noise to babysit.
Starfall is designed to disappear. You speak, it acts, it tells you
plainly when it is done, and then it leaves you alone. Quiet
interface, quiet sounds, status that never grabs your eyes, and no
setup homework: it decides the small things by itself and asks only
when an action is risky — send, delete, pay always wait for your
spoken yes, never run silently.

Quiet does not mean weak. Gemini Live 1 hears you, replies like a
person and calls tools, while a deterministic server-side router chooses
long-tail tools from discovered connectors; execution runs through MCP — Upsy for your apps and memory, DroidPod / WinPod /
BrowserPod as hands on your own devices, or any custom MCP connector
you add by link. Sign in with GitHub and memory, schedules and chat
history live in your cloud account by default, so reminders and 24/7
jobs keep running even when your machine is off — it works hardest
while you rest. It is a lite installable PWA built for weak Android
phones, open source (MIT), and bring-your-own-key: a free Gemini key
from AI Studio starts it at $0 (Google may use free-tier data to
improve its products; a paid key does not).

That is the deal, plainly: **the loud ones want your attention.
Starfall wants to give it back — live today at
https://starfall-agent.vercel.app.** Honest limits are listed below;
nothing here needs a flagship phone, a paid plan, or your whole
screen in someone else's cloud.

## Formula

**Gemini Live 1 + deterministic tool router + MCP SDK + GitHub OAuth +
Vercel = Starfall**

Exact sequence: you ask → Live 1 hears and replies → declared tools
are called natively, long-tail tools are chosen by the deterministic
server router over top-level, nested Upsy-app and custom MCP tools →
Live 1 calls the chosen tool with typed arguments → the executor
validates and runs it through MCP → the result returns to Live.
Gemini Decision 2 is not in tool discovery/routing/calling; it only
classifies in the background (memory duplicates/importance, event
conditions), never blocking an action. GitHub OAuth carries your
account, and Vercel hosts the cloud memory, tool index, 24/7
scheduling and relay. Default voice: **Nika**.

## Two lanes, in parallel

```
YOU ASK ──► GEMINI LIVE 1 hears + replies (never blocks)
                    │ propose_action / native core call
                    ▼
              SERVER ROUTER chooses the tool (zero model tokens)
                    │ from discovered top-level/nested/custom tools
                    ▼
              chosen schema injected to Live 1
                    │ Live emits execute_chosen / native call
                    │ with typed arguments
                    ▼
              EXECUTOR validates schema · permissions · spoken yes
                    └──► MCP: Upsy · DroidPod · WinPod · BrowserPod
                         any MCP server · memory · scheduling
                         └──► compact result ──► Live speaks it
```

- **Gemini Live 1 (`gemini-live-1`) hears, talks and calls tools.** It
  replies like a person, shows transcripts, and can be interrupted
  mid-sentence. Frequent safe tools are declared natively with compact
  typed schemas, so Live calls them directly. For everything else it
  proposes the intent, the server router chooses, the chosen schema is
  injected back, and Live emits `execute_chosen` with typed arguments.
  Default voice is **Nika**; say "voice Kore" or any preset name to
  change it — your pick is remembered.
- **Gemini Decision 2 (`gemini-decision-2`) is background-only.** Per
  Google's docs it is classification (choice/noul/score, zero output
  tokens, no function calling), so it cannot discover tools or invent
  arguments. Starfall removed it from tool routing entirely; it only
  classifies ambiguous memory duplicates and event conditions in the
  background, capped and async, never delaying saving or acting.
- **Ultra cost-efficient, super fast:** Live never carries all MCP
  schemas (compact declarations ≈591 tokens vs ≈11,400 for all 96
  Upsy schemas, estimate); server routing costs zero model tokens and
  never sends the full
  catalog; results back to Live are bounded; retries are capped.
  The executor validates typed arguments against the full MCP schema
  before anything runs — missing required values are repaired from
  your words or clarified with one plain question, and raw connector
  errors never reach speech.
- **Latency trail:** the activity feed timestamps heard → decided →
  tool started → done → spoken, so parallelism is visible, not claimed.
- **Starfall operates itself:** Starfall's own internal tools
  (`src/app-tools.ts`) ride the same lanes — every screen, theme,
  sounds, name, voice, memory/schedule switch, connector and
  permission, Upsy, account, AI-key screen, install and notifications.
  Risky changes ask for a spoken yes first. The only steps needing
  your own tap are identity sign-in, pasting a secret key, and browser
  permission prompts.
- **Voice only when you tap the voice button:** no auto-ready, no
  listening on load, reload or return from background. Tap Talk to
  speak; tap again to stop. If the microphone is blocked, Starfall
  says so plainly and typing keeps working.
- **Text never needs voice:** typed messages run the same tool
  pipeline with no Live session and no microphone — actions go
  through the router/executor, conversation answers in a server-side
  text lane (`/api/gemini?action=text-reply`, your own key), and
  attached images ride the typed message too.
- **Honest limits:** if server routing is ambiguous, Starfall asks
  plainly instead of guessing. Risky tools
  never run on a guess. Guests (no GitHub sign-in) get a labelled demo only;
  the real index, routing and execution need the GitHub account.
  No-key demo mode uses a labelled local matcher, safe tools only.

**Implemented now vs planned, plainly:** implemented — Live native
core calls, deterministic server routing over top-level + nested
Upsy-app + custom MCP tools, two-level Upsy app discovery with cached
catalog/tools, compact capability summary so Live knows custom/Upsy
app tools exist behind `propose_action`, typed text without the voice
button or a Live session, voice only on voice-button tap (no
auto-ready), background memory
dedupe/importance with Decision 2 only for ambiguous duplicate pairs,
and Decision 2 event-condition classification. Planned, not live —
server-side ledger memory redesign (PR #32 direction), session
compaction frontier, embeddings/vector retrieval, and any Neon/Postgres
move; encrypted Blob remains canonical until measured need proves it.

**Full server side — no client-side agent logic:** signed in with
GitHub, backend, memory, schedules, chat, history, MCP discovery,
routing, execution, the Gemini key and the tool index all live on
Starfall's server (your own Vercel copy) tied to your GitHub OAuth
identity. The browser is a thin shell only: microphone, speaker,
rendering, input and cache. Background schedules and agents keep
running with your machine off and browser closed — machine off
changes nothing. Guest mode is a labelled demo until sign-in.

**Remote MCP servers only — no local MCP:** every connector is a
public HTTPS MCP server. Localhost and private-address connectors
are rejected plainly. Connect with the prefilled
`Authorization: Bearer` field (paste your key only, no OAuth
needed), arbitrary custom headers (one `Name: value` per line,
e.g. `x-api-key: …`), or **Sign in with OAuth** where the server
offers it — a quiet choice, auto-detected after an auth answer.
Keys and headers are stored encrypted on your server, never
returned to the browser, never logged, never in the tool index.

**Connectors, unified:** Upsy + your pods are the only defaults, listed
with instructions and links — [Upsy](https://upsy.ai) ·
[DroidPod](https://github.com/HyunSeob/droidpod) (Android) ·
[WinPod](https://github.com/shifatmasud/winpod) (Windows) ·
[BrowserPod](https://github.com/shifatmasud/browserpod) (browser).
No other preset connectors; anything else is a **custom connector** you
add by remote HTTPS link. **Upsy is one connector, server-side only** — one
Connect tap, OAuth on Starfall's server, token never in the browser;
the same grant powers the live app and the 24/7 executor, machine on
or off. Pods need their machine on.

**Backend is server cloud, GitHub OAuth identity:** signed in, memory,
schedules, chat history, connectors (stored encrypted, called through
the server) and the Gemini key (background classification runs server-side, Live
voice gets a single-use ephemeral token minted server-side) all live
on Vercel per account — the browser is a thin voice/UI shell with a
local cache. Guest mode is demo/local until sign-in. Private MCP
addresses and tokens never appear in this repo.

**Connect your own Vercel — hosting is the only shared thing:**
every GitHub account that wants Vercel features (Sandbox computer +
browser, Blob memory/vault, cron/24/7, server functions) connects
their **own** Vercel account by deploying their own free copy below;
the hosted instance only hosts the PWA shell. This includes the
hosted owner, whose cloud runs on his own Vercel project. a deployment runs on one
person's Vercel project, so its Sandbox CPU, Blob storage, function
time and cron would all spend that owner's free quota. Per-account
budgets would still spend it, so Starfall does the honest thing:
**server cloud on a deployment is owner-only** (cloud computer,
browser, memory, chat sync, connectors, Upsy, Decision, 24/7 cron).
The hosted instance therefore serves its owner; everyone else gets
the quiet PWA locally and can **deploy their own free copy** to their
own Vercel project — one tap, no Vercel token ever given to Starfall,
no secret paste to us:

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fshifatmasud%2Fstarfall-agent&project-name=starfall-agent&repository-name=starfall-agent&stores=%5B%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D)

The deploy clones this repo into your GitHub and creates the project
in **your** Vercel account, so quota isolation is physical, not a
promise: your Sandbox/Blob/cron usage counts against your project,
never the hosted owner's. Owner is detected automatically from the
repo owner (`VERCEL_GIT_REPO_OWNER`); override with
`STARFALL_OWNER_GITHUB_LOGIN` or the stronger
`STARFALL_OWNER_GITHUB_ID` if you deploy without Git. Setup is one click: deploy, open your Starfall, sign in. The private
Blob store is created automatically, sign-in is brokered by the
hosted instance (identity only, short-lived signed assertion), and
there is no GitHub OAuth app to create and nothing to copy — no env
form, no secret paste. Only a custom domain needs your own GitHub
OAuth app (`GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, callback
`https://YOUR-DOMAIN/api/auth/callback`), because the broker only
returns to `*.vercel.app` deployments. No Vercel account yet? The hosted PWA still
works locally on your device with your own Gemini key and your own
pods/connectors where they allow direct browser access — it just
never spends the hosted owner's cloud quota.

**Vercel features used (ROI only):** Fluid Compute for the I/O-heavy
server functions, private Blob for the per-account vault, Vercel Cron
as the daily backup trigger (GitHub Actions calls the same executor
every 5 minutes on Hobby), and Vercel Sandbox as **Starfall Computer**:
a built-in internal hand (not a default connector) with a persistent
per-account workspace — files, snapshots and export, encrypted in Blob
and restored into the sandbox per run — plus a built-in cloud browser
(Chromium Lite: pinned chrome-headless-shell + agent-browser,
**preinstalled in a template sandbox snapshot before first use** on
the lite `vercel/sandbox/node:24` image at 1 vCPU, persistent profile,
encrypted session state). No live install during a user task, ever:
runtime only checks the preinstall and fails plainly if it is missing.
Internet is on; private/localhost/metadata networks are denied at the
sandbox firewall and browser URLs are validated server-side. No
secrets or environment are passed in; delete/reset/restore and
submit/send/delete/pay ask for a spoken yes, and passwords/CAPTCHAs
are always the person's own tap. Compute is session-based, files
persist; Hobby quota exhaustion pauses it with no charge. Vercel Workflows is deliberately not layered on yet: this
plain Vite + Functions app has no supported Workflow framework
integration, and the Blob-backed executor is already idempotent, so a
second durable engine would duplicate schedule execution.

Built to kill OpenAI Skydive where it cannot go: weak Android phones,
anyone who cannot pay premium plans, and anyone who does not want
their whole desktop streamed to the cloud. (Skydive reached Windows
on 18 Dec 2026 — it is strong, and expensive.)

## UX — reduce cognitive load & interaction cost

One main action: **Talk**. First screen is status in plain words, three
tappable example phrases, and the big Talk button — no setup wall.
Everything else is progressive disclosure: Connectors / Memory / Schedules /
Key / Recent are collapsed sections, voice settings and advanced fields
hide behind "more", jargon is translated ("connectors", "fast brain" =
background classifier, detail on tap), touch targets are 44px+, inputs 48px/16px
for weak phones. Defaults do the work: GitHub sign-in turns memory +
24/7 on, schedules are cloud by default, pairing auto-detects tools
with safe permissions on (look + tap; type/send/delete off), paste an
address and pairing starts. Voice creates memories/schedules; undo
replaces confirm dialogs where safe; confirm is only for risky
send/delete/pay. Choices (voice, thinking) are remembered.

First-screen elements (390×844): ~24 visible blocks/controls before
(all cards open, orb, pills, voice/thinking, jargon) → 11 after
(name, status, 3 examples, Talk, type, Send, 2 setup steps; sections
collapsed below). Hierarchy: Talk → status → Connectors → Memory/Schedules
→ one More area (voice settings, key, how it works, recent, builder
formula). Decorative orb/tagline/nav removed.
Tap counts (before → after): first talk 1 → 1 (but no setup wall or
jargon to read first); pair pod ~6 decisions (address, token, headers,
proxy, scopes, tools, pair) → paste + 1 tap; create schedule form
fields → say it / tap example (1); sign in + sync code + opt-ins
(~6 steps) → 1 tap, defaults on.

## Why this wins

- **Real voice, humane:** barge-in, natural turn-taking, 2,000+ preset
  voices, transcripts shown, short confirmations, never robotic.
- **Deterministic router:** local, zero-token tool choice over every
  discovered connector; ambiguous requests clarify instead of guessing.
- **$0 to start:** bring your own free Gemini key from AI Studio.
  Live paid tier is about **$0.005/min in + $0.018/min out**; the free
  tier covers starting. No key = labelled demo mode at $0.
- **Weak devices welcome:** lite installable PWA, MCP SDK lazy-loads
  on first pairing, no camera by default, no desktop streaming.
- **Background listening:** Live keeps listening on another tab or with
  the browser minimized, on phone and PC — AudioWorklet mic capture,
  media-session controls, wake-lock reacquisition, auto-resume. Honest
  limit: closing the tab/browser stops it, and some phones (especially
  iOS) may still suspend a background page; installed-PWA Chrome on
  Android and desktop Chrome/Edge are strongest.
- **Trust control:** allowlist + scopes first, router chooses,
  destructive send/delete/pay needs your spoken yes — never silent.

## Memory — cloud persistent portable (Vercel), ON by default

**Persistent memory is on by default for the deployment owner.**
Signing in auto-provisions your account vault in Vercel Blob — no
sync-code step, no opt-in wall. Opt-out toggles (Memory / Cloud
memory) and delete-account-data live in the Memory card. Local/demo
users also start with memory + scheduling on, on-device, and cloud
joins at sign-in. Existing users migrate to default-on unless they
explicitly turn it off.

Starfall remembers what helps: profile, preferences, routines, people,
places, approved summaries, corrections. See, edit, forget, export or
import anytime. Secrets are refused. Chats persist per account in the same
Vercel vault and auto-sync across devices. The sidebar is familiar:
New chat starts fresh, past chats stay in Recents grouped by time,
search finds them by title or message, opening one continues it, and
deleting one removes it everywhere. Guests keep chats on this device
only until sign-in adopts them. Models read memories first, then the
open chat, plus only relevant past-chat snippets.

Honest encryption trade-off: account memory is AES-GCM encrypted at
rest in the private Vercel Blob store with a server key
(`AUTH_SECRET`-derived), so the Starfall server can sync your devices
and run 24/7 schedules. **That is server-side encryption, not
end-to-end.** Sync is automatic 24/7 — there is no Sync button:
changes, reconnects, tab focus, a one-minute background pull, and
service-worker background sync all drain a persisted offline queue
with backoff retries. Memory, schedules, account settings and
connector configs merge last-write-wins (tombstones included) on
both client and server, so two devices syncing at once keep the
union. The optional sync code adds a separate end-to-end
encrypted copy (`/api/memory` ciphertext) only your devices can read,
and joins devices without an account. Optional extra sync through
your own MCP memory server. Local IndexedDB cache keeps recall
instant/offline. Background optimization dedupes and ranks memories.

**Memory-first law (2026-12-22):** every model reads saved memories
first, then the chat thread, then the current request — Gemini Live
voice, typed text, Decision background classification, and
scheduled/background agents alike. One assembler
(`src/context-assembly.ts`) retrieves relevant memories
(corrections/profile/preferences first, capped, secrets stripped),
then the newest thread window with exchanges kept whole. Signed-in
assembly runs server-side from the account vault; guest/demo uses
the same order over device-local memory. The familiar persistent
thread stays visible and re-readable, Shade-DS styled.
Memoh patterns adapted (patterns only, never AGPL code): typed
context fragments (law/memory/session-summary/thread/past-chats)
with trust, conflict, retention and per-lane budgets; a newer
correction supersedes conflicting older memory in context;
BM25-style retrieval; a deterministic compaction frontier keeps
decisions/open tasks from older turns in a bounded session summary
(raw chats retained); stable-prefix/dynamic hashes and per-fragment
token telemetry; form-after-chat Extract-Decide-Apply planning with
source chat/message provenance, deterministic first. Planned, not
live: LLM-written compaction summaries, embeddings/pgvector, and
provider cache-hit telemetry until usage metadata proves them.

## Scheduling + 24/7 cloud automation

Say "every weekday 9am open WhatsApp", "tomorrow 7pm remind me to
call home", or set event schedules that poll a paired read tool
(new mail, notifications, calendar).

- **24/7 scheduling is ON by default for the deployment owner** —
  auto-provisioned at login, every schedule is cloud by default, and
  the Vercel executor runs due time/date + event schedules every
  ~5 minutes (GitHub Actions OIDC cron + Vercel daily backup) even
  when the app or phone is closed. Opt out with the "24/7 scheduling"
  toggle, pause-all, or per-schedule "24/7 cloud off". Web Push
  notifies you — push still needs your browser permission; without
  it schedules still run, you just get no push. The same deterministic
  router runs server-side; ambiguous or risky steps queue a push
  confirm — reminders push,
  read-only tools may run, risky steps queue a push confirm and
  never run silently. Quiet hours 21:30–06:30 hold reminders.
  Idempotency keys and run history included. MCP tokens for cloud
  runs are AES-GCM encrypted at rest in your Vercel store, never
  logged or returned. On device, local timers also run while open.
- Honest limit: ~5-minute granularity, push needs notification
  permission, and a closed browser still cannot speak — it pushes.

## GitHub OAuth + Starfall Agent as MCP host

Sign in with GitHub (`read:user` only, state + PKCE, httpOnly signed
session, access token discarded after profile read) and, on your own
deployment, persistent memory + 24/7 scheduling turn on by default —
auto-provisioned per-account vault + executor profile in Vercel Blob,
isolated by GitHub account id, no sync code required. Toggles are
opt-out; export and delete-account-data are in the Memory card.

Starfall Agent is also an MCP server at `/api/mcp-server` (memory
recall/remember, schedule create/list, speak/confirm queue), so other
agents can use Starfall Agent with just the GitHub session, or with
the optional sync code for the end-to-end copy. MCP SDK client +
host, both ways.

## BYOK + privacy

- One free Gemini key powers Live + background classification. Paste it in the UI
  only — encrypted on-device, sent only to Google, ephemeral token
  tried first so the key stays out of the voice connection address.
- **Free Gemini key: $0, but Google may use free-tier data to improve
  its products. Paid key: Google does not use that data to improve
  its products.**
- Mic audio streams only while a session is open. Camera is never
  asked for in this version. No secrets in the repo; a guard script
  (`scripts/check-private.mjs`) fails the build on private-URL or
  secret patterns.
- **Files (composer `+`):** pick up to **5 files** from your device
  (**10 MB max each, 20 MB total** — images, audio, `.txt`, `.md`,
  `.csv`, `.json`, `.pdf`, `.doc`, `.docx`). Files stay on your
  device and are never uploaded to Starfall or saved to memory/cloud:
  text files are read locally (capped at 20,000 chars each), images
  are downscaled to max 1024px JPEG and sent only to Gemini Live (your
  own key) when a Live session is open, and audio/Word/PDF files show
  by name/size with an honest note that contents were not read on
  device. Only file names/count appear in activity logs.

## Install + test

1. Open https://starfall-agent.vercel.app on your phone, install it.
2. Get a free key at https://aistudio.google.com/apikey — paste in
   the UI only, never in chat.
3. Pair DroidPod (its HTTPS MCP address + token), tap **Talk to
   Starfall**, say one safe thing: "What can you do?" then one real
   phone action. Watch the activity feed latency trail.
4. On your own deployment, sign in with GitHub — persistent memory
   + 24/7 scheduling are already on by default. Set a test reminder, allow notifications
   if you want push. Optional: generate a sync code for the extra
   end-to-end encrypted copy.

```bash
npm install
npm run dev        # demo mode works immediately
npm run build      # production build (includes private-pattern guard)
```

Deploy: import the repo to Vercel. HTTPS is required for install,
mic, push, and service worker. One-click deploys need no env at all. The hosted instance itself
sets GitHub OAuth `GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`
(callback `https://starfall-agent.vercel.app/api/auth/callback`) and
brokers identity for deployed copies; optional env: `AUTH_SECRET`,
`CRON_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`,
`VAPID_SUBJECT`, `STARFALL_AUTH_BROKER=off` to disable brokering.
The Deploy Button above provisions and links the private Blob store
automatically; only a manual import needs its Blob token connected
separately.

## Temporary Netlify test host (until stable, then Vercel)

While Vercel's Hobby daily deployment limit blocks shipping, Starfall
can run on Netlify for e2e testing; the final stable deployment
returns to Vercel. Same build, same `/api/*` URLs: one Netlify
Function (`netlify/functions/api.mts`) dispatches to the exact
handlers Vercel runs, the encrypted vault lives in Netlify Blobs
(strong consistency, same keys/ciphertext shapes via
`api/_store.ts`), and scheduled functions mirror the cron cadence.
Guest text/voice with a device key, Recents and memory work
immediately. Honest limits on the temporary host: Computer/Sandbox
are Vercel-only and answer plainly unavailable; GitHub sign-in needs
either this site's own GitHub OAuth app
(`GITHUB_CLIENT_ID`/`GITHUB_CLIENT_SECRET`, callback
`https://<site>.netlify.app/api/auth/callback`) or the hosted broker
redeployed with the `*.netlify.app` return-origin allowlist. Set
`AUTH_SECRET` (and optionally `CRON_SECRET`, VAPID keys) in Netlify
env; never commit secrets. Deploy: import this repo in Netlify —
`netlify.toml` carries build/publish/functions/headers.

## Honest limits

- First real Live session + DroidPod pairing are the live test — the
  shapes are docs-verified, failures surface plainly, never fake success.
- Live sessions are time-boxed by Google (~10 min); tap talk to reconnect.
- PWA cannot tap other apps alone — pods do that. No screen-off listening;
  24/7 cloud pushes instead of speaking.
- Cloud automation granularity is ~5 minutes; event polling is
  best-effort. Background classification needs a saved Gemini key.
- Account memory is server-side encrypted (not end-to-end) so 24/7
  can run; use the optional sync code for an end-to-end copy, or
  turn cloud memory off.

## Roadmap

1. Eye/mouth intent helpers as optional secondary signals.
2. Session resumption + context compression for long Live sessions.
3. Full 2,000+ voice browser via the Voices API.
