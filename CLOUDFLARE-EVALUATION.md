# Cloudflare for everything — evaluation (2026-12-22)

> Historical evaluation. Superseded 2026-12-22: Cloudflare Free is the only home (Worker + Durable Object SQLite, no R2). See README.md and PLATFORM-EVALUATION.md.

> Update 2026-12-22: object-storage activation demanded a card/PayPal
> even at $0, so the vault moved to the owner Durable Object's SQLite
> database only — no bucket, no fallback. Storage verdicts below that
> name the bucket are superseded by that decision.

Private direction: only Shifat is the user now; public path later.
Question: replace Vercel-final + Netlify-temp with Cloudflare for
everything, including one Cloudflare OAuth login instead of GitHub?

## Verdict

Cloudflare is the best single-cloud home **if Workers Paid ($5/mo) is
acceptable**. It is not a $0 everything-home: Free has 10 ms CPU per
invocation (auth/JSON routes typically need 10–20 ms) and no
Containers/Sandbox, so Computer cannot run free there. Vercel Hobby
remains the only $0 home with a real sandbox (5 active CPU-hrs/mo),
but its 100-deploys/day limit and 12-function cap already bit us.
Netlify temp works now; keep it until a Cloudflare spike proves CPU.

## What maps cleanly

- PWA: Workers Static Assets (free unlimited static, 20k files Free /
  100k Paid, 25 MiB/file). dist is 1.4 MB — trivial.
- API: handlers are already Web-standard Request/Response (Netlify
  router proves it). One Worker dispatching /api/*, nodejs_compat for
  process.env/Buffer/node:crypto (broker). web-push + @vercel/sandbox
  are the only non-portable imports.
- Vault: R2 (strong consistency, 10 GB + 1M Class A + 10M Class B
  free/mo, free egress) replaces Blob adapter 1:1, same keys/ciphertext.
  Or per-user SQLite Durable Object (strong/transactional, alarms for
  schedules, 5 GB free) — better long-term: schedules become DO alarms,
  no cron scan. KV is eventual (60 s+) — never for vault/auth.
- Cron: 5 triggers Free / 1,000 Paid; one tick scanning due jobs, or
  DO alarms per user (cleaner). Queues free 10k ops/day for async work.
- MCP dispatch / Upsy / Gemini: plain fetch; network wait does not
  count as CPU. Free subrequest cap 50/invocation fits dispatch
  (nested discovery max 4 apps parallel); Paid 10,000.
- Browser: Browser Run free 10 min/day; Paid 10 hrs/mo incl, then
  $0.09/hr — cheaper/simpler than Chromium-in-Sandbox for browsing.
- Computer: Containers + Sandbox SDK 1.0 GA but Workers Paid only,
  disk ephemeral (sleep = fresh disk), beta snapshots 20 GB/30-day,
  currently unpriced. Persistence = sync workspace to R2 (same pattern
  as today's Blob checkpoint), never trust local disk.
- Deploys: Workers Builds 3,000 build-min/mo Free, 500 Pages builds/mo
  Free — no 100/day wall like Vercel Hobby.

## One Cloudflare OAuth login instead of GitHub — yes, and it is better

Self-managed OAuth clients launched 2026-06-03. Authorization Code
(+refresh, PKCE), account-settings.read identity scopes, API scopes
like workers-platform.read/write, account selection on consent,
optional scopes, revoke anytime.
- Private client (default): only members of Shifat's account — perfect
  for private direction now, no domain verification.
- Public client later: any Cloudflare user; needs logo/client URL +
  DNS TXT domain verification; promotion is one-way.
- Own-quota solved properly: consent grants scopes on the user's own
  account, so Starfall can provision/deploy into their account
  (Workers/D1/R2/DO via API) — no broker, no deploy-own-copy homework,
  nobody spends Shifat's quota. Deploy-to-Cloudflare button also
  auto-provisions D1/KV/R2/DO/Queues from wrangler config.
- Access alternative: Cloudflare Access with Cloudflare as IdP
  (default for new Zero Trust orgs, restrict-to-account-members) gates
  the private host with zero app code; but app-level OAuth is the
  product login. Access = private gate, OAuth = product identity.
- UX: Sign in with Cloudflare → pick account → Authorize (2–3 taps).
  GitHub login can stay as fallback identity; Cloudflare becomes the
  quota/provisioning identity.

## Costs

- $0: Static + Workers Free + R2/DO/D1/KV free tiers + Browser Run
  10 min/day. Risk: 10 ms CPU on auth/vault/dispatch routes; no Computer.
- $5/mo Workers Paid: 10M requests + 30M CPU-ms incl, 5-min CPU max,
  Containers incl. 375 vCPU-min + 25 GiB-hrs + 200 GB-hrs disk,
  Browser Run 10 hrs incl. One user (Shifat) fits inside included
  usage with huge headroom; overage is usage-based, spending limit
  available (excludes $5 base).
- Scale: each public user on own account/quota via OAuth provisioning;
  Shifat pays only his $5. Hosted-shared model would bill per usage —
  avoid; own-account is the architecture.

## Migration effort (est.)

1. Spike (half day): wrangler + Worker entry reusing Netlify router,
   R2 store adapter, nodejs_compat; measure CPU ms on auth callback,
   vault sync (768 KB), dispatch, cron tick. Gate: Free viable only
   if p95 < 10 ms — expect Paid needed.
2. Auth: Cloudflare OAuth private client, session cookie, owner gate
   becomes account-id gate; keep GitHub as optional identity link.
3. Storage: R2 adapter first (1:1), then per-user DO SQLite + alarms
   replacing cron scan; D1 only if cross-user SQL ever needed.
4. Computer: Sandbox SDK 1.0 container (Chromium Lite image), R2
   workspace sync/checkpoint, Browser Run for pure browsing.
5. Public: promote OAuth client public (domain TXT), Deploy button,
   provisioning flow with least scopes, optional scopes for Computer.

Risks: $5/mo recurring (Shifat has $0 rule — his call), snapshot
pricing at GA unknown, Sandbox 0.x EOL 2026-12-31 (use 1.0), R2 price
rise 2027, 128 MB isolate, 6 simultaneous header-waiting connections.

## Recommendation

Do the spike on Free now (private, $0, no Vercel change), keep Netlify
temp for e2e. If CPU proves Paid is required — likely — decision for
Shifat: $5/mo Cloudflare-everything (one cloud, one OAuth, Computer
included) vs $0 Vercel-final (sandbox free, deploy/function walls,
broker complexity). Do not enable Vercel auto-deploy either way until
he asks.

Sources: developers.cloudflare.com workers/platform/pricing,
workers/platform/limits, d1/platform/pricing, kv/platform/pricing,
r2/pricing, durable-objects/platform/pricing, queues/platform/pricing,
containers/platform/pricing, sandbox/sdk, browser-run/pricing,
fundamentals/oauth/create-an-oauth-client,
fundamentals/oauth/authorizing-an-application,
changelog/post/2026-06-03-public-oauth-clients,
workers/tutorials/deploy-button (Deploy to Cloudflare buttons).
