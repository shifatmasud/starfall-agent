# Platform evaluation — is anything better than Cloudflare for Starfall?

Date: 2026-12-22. Law: scalability & reliability first, first
principles + inversion, free, quota split (each user brings own
quota), zero-click provisioning, no card, no client split.

## First principles: what Starfall actually needs

1. Per-user home provisioned into the USER's own account by OAuth
   consent alone (zero-click, no token paste, no GitHub clone).
2. In that one account, free forever, no card: static PWA +
   server API + strongly-consistent storage + secrets + cron.
3. Growth costs the grower: Shifat's quota never pooled.
4. Reliability: no pause-on-idle, no shutdown date, no
   non-commercial clause that kills a future product, exportable data.

Inversion — what kills us: pooled quota (Shifat pays for everyone),
pause/sunset (homes die), card gate (signup dies), token paste
(zero-click dies), split stores (sync/conflict bugs), vendor
lock-in with no export.

## Verdict

**Cloudflare stays the home. Nothing else passes all four.**
Upstash and InstaBox are better *hands*, not better homes.
Biggest ROI = hybrid: Cloudflare home + Upstash/InstaBox as
optional remote MCP connectors per user (their own free tiers).

## Why each alternative fails as the home

| Platform | Free limits (verified 2026-12-22) | Fatal flaw for quota-split home |
|---|---|---|
| Cloudflare Workers Free | 100k req/day, 10ms CPU/req, DO SQLite 5M rows read/100k written/day, 5GB, 5 cron/account, static assets free/unlimited | 10ms CPU is tight (mitigated: unchanged=no work, due-index cron, bounded everything). Public OAuth needs verified domain (is-a.dev pending). |
| Upstash | Redis 500K cmds/mo 250MB; QStash 1,000 msg/day; Vector 10K queries/day 1GB; Workflow 1,000 steps/day; Box 10 concurrent, 5 CPU-hrs/mo | No app hosting/PWA/API home at all — data + queue + sandbox parts only. No OAuth provisioning into user account for a full app. Using it as home = pooled quota on Shifat or token paste per user. |
| InstaBox | Free 1 machine 4vCPU/8GiB, 20GiB disk, 5 snapshots, 100GiB egress/mo, pauses 30min idle, run cap 120→480min, 3 starts/min | A computer, not a home: pauses idle (24/7 schedules/memory die), 1 machine, "free until we figure it out" policy risk, no per-user OAuth provisioning of Starfall itself. Perfect Computer hand; free plan usable now. |
| Vercel Hobby | 1M invocations/mo, 4 CPU-hrs/mo, 100GB transfer, cron once/day, 300s functions | Non-commercial only; cron daily kills 5-min schedules; no native DB (partners pooled or per-user token); deploy = GitHub clone (violates no-GitHub law); 100 deploys/day already bit us. |
| Deno Deploy | 1M req/mo, 10 CPU-hrs/mo, KV 1GiB | Sunset April 2027 after joining Cloudflare. Reliability-first = never build home on dying platform. |
| Supabase Free | 500MB DB, 50k MAU, 5GB egress, 500k edge invocations, 2 projects | Pauses after 1 week inactivity (memory/schedules die quietly), no backups free, no PWA hosting, provisioning per user not zero-click OAuth home. |
| Oracle Always Free | 2 OCPU/12GB ARM, 200GB storage, 10TB egress | Card required at signup, capacity often unavailable, idle reclaim, VM ops burden, no OAuth zero-click per-user provisioning. Generous but signup+reliability fail. |
| Render/Railway/Fly free | Sleep/spin-down or credits | Pause-on-idle + pooled quota. Same inversion failures. |

## The unique Cloudflare moat

Self-managed OAuth clients (launched 2026-06-03) let a third-party
app, after user consent, deploy Workers into that user's account
with scoped permissions (`account-settings.read` +
`workers-scripts.admin`). That single capability is the quota
split. No competitor offers consent-based provisioning of a full
app (compute+storage+cron+secrets+static) into the user's own
free account. Vercel integrations exist but need marketplace
listing, project mapping, GitHub deploy flow, and still no DB/cron
parity; Upstash/InstaBox have no equivalent at all.

## Biggest-ROI hybrid (implement when triggers hit, not before)

1. **Now:** Cloudflare home only. Finish is-a.dev domain → public
   OAuth → second-account proof. Cost $0.
2. **Computer hand:** InstaBox MCP connector preset after
   free plan usable now (support confirmed 2026-12-22; partnership/
credits still pending, never claimed). User's own free machine =
   their quota, shell/browser/desktop Starfall lacks. Cost $0.
3. **Memory vector hand (evidence-gated):** Upstash Vector free
   (10K queries/day) or Voyage tokens already claimed, only if
   BM25 recall benchmarks prove semantic gap. Per-user own key via
   existing Bearer connector — never pooled. Cost $0.
4. **Queue hand (trigger: cron precision/retry pain):** Upstash
   QStash free 1,000 msg/day per user for schedule delivery retries.
   Only if DO alarm + cron proves insufficient. Cost $0.
5. **Never:** pooled Upstash/Supabase/Vercel on Shifat's account
   for user data. That re-creates the exact quota/reliability
   failure quota-split was built to kill.

## Benefit / cost / limits

Benefit: keep the only zero-click quota-split home that exists;
add best-in-class hands (InstaBox computer, Upstash vector/queue)
on each user's own free quota when proven needed.
Cost: $0. No migration, no rewrite, no new lock-in.
Limits, honest: Cloudflare 10ms CPU ceiling remains the design
budget; public signup still waits domain verification; InstaBox
free policy can change ("free until we figure it out") so it must
stay a replaceable connector, never the memory home; Upstash free
caps are per-account so pooled use would saturate fast — per-user
keys only.
