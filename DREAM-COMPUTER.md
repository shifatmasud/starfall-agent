# Dream computer — 1 tap, scalable, 24/7

Date: 2026-12-22. Law: scalability & reliability first, first
principles + inversion, free per-user quota, clutter-free calm UI.

## Dream, decomposed (first principles)

1. **1-tap self-hosting** — consent once; home appears in the user's
   own account. No token paste, no GitHub clone, no card.
2. **Scalable architecture** — growth costs the grower; idle costs
   ~nothing; unchanged = no work.
3. **24/7 cloud micro-VM / Chromium** — agent can browse and compute
   while the user's phone is off; state survives sleep.

Inversion — what kills the dream: pooled quota (Shifat pays),
pause-forever homes (schedules/memory die), card gates (signup
dies), token paste (1-tap dies), fake shell/browser claims (trust
dies), always-on burn (free quota dies in hours).

## Verified reality (2026-12-22)

| Piece | Free truth | Verdict |
|---|---|---|
| Cloudflare home (Workers+DO SQLite+cron+assets) | 100k req/day, 10ms CPU, 5GB DO SQLite, 5 cron | Only 1-tap quota-split home. Keep. |
| Cloudflare Browser Run | 10 browser-min/day, 3 concurrent, 60s idle (keep_alive ≤20min), native binding, no token | Real Chromium, wake-on-demand. Not 24/7-open; 24/7-available. |
| Cloudflare Containers | No free tier; Workers Paid $5/mo | Micro-VM exists, but paid. Trigger-gated upgrade, never default. |
| InstaBox free | 1 machine 4vCPU/8GiB/20GiB, pauses 30min idle, run cap 120→480min, MCP hosted | Best free micro-VM hand. Wake-on-use, not 24/7-open. Free plan usable now via hosted MCP + API key. |
| Upstash Box free | 10 concurrent, 5 CPU-hrs/mo, 1h idle pause | Burst compute hand. 5 CPU-hrs ≠ resident VM. |
| Browserbase/Steel/etc free | ~1 browser-hr/mo or one-time credit | Token paste + tiny quota. Reject. |
| Oracle Always Free | Generous VM, card + capacity + reclaim | Signup/reliability fail. Reject. |

**Honest conclusion:** no free platform gives a truly always-open
24/7 micro-VM per user with 1-tap provisioning. Anyone claiming it
is pooling quota, pausing quietly, or burning a trial. The closest
reliable shape is **24/7-available, wake-on-demand**: home, memory,
schedules and workspace never sleep (Cloudflare); Chromium and
micro-VM sleep when idle and wake on the task, state intact.

## Implemented now (highest ROI, safe)

- Native `BROWSER` binding in `wrangler.jsonc` and in 1-tap
  provisioning metadata (`api/_provision.ts`): every new/updated
  home gets Chromium automatically, on the user's own free quota.
- `api/computer.ts` uses `env.BROWSER.quickAction()` (markdown read
  + screenshot). Token path deleted — no fallback, no paste.
- Persistent workspace/snapshots/export in DO SQLite vault;
  schedules/memory 24/7 in the home; browser minutes spent only
  during tasks (idle = zero burn).
- Mock e2e: binding read+screenshot, plain 503 without binding,
  provision metadata carries the binding. `npm run verify`.

## Roadmap with triggers (build only when trigger fires)

1. **Interactive Chromium** (click/type/login takeover): trigger =
   read/screenshot tasks prove demand. Path: Browser Run Sessions
   via `@cloudflare/puppeteer`, session held in owner DO, 60s idle
   close, spoken-yes for submit/send/pay, human tap for
   login/CAPTCHA. Budget guard: stop at free minutes, plain message.
2. **Micro-VM hand**: done: free plan usable now via hosted MCP preset.
   Path: MCP preset, user's own free machine, wake-on-use,
   workspace syncs back to DO vault (home stays source of truth).
3. **Burst compute hand**: trigger = tasks exceeding Worker CPU.
   Path: Upstash Box per-user key via Bearer connector; never pooled.
4. **Always-open VM**: trigger = user chooses paid. Path:
   Cloudflare Containers (same home, $5) or InstaBox paid
   auto-suspend off. One tap upgrade, same data, no migration.
5. **Public 1-tap**: trigger = is-a.dev merge → domain verification
   → public OAuth → second-account proof.

## Benefit / cost / limits

Benefit: dream's reliable 90% today — 1-tap home, scalable quota
split, Chromium in every home, 24/7 memory/schedules/workspace.
Cost: $0. Limits: browser 10 min/day free; VM sleeps idle on every
free plan; interactive click/type and InstaBox hand are
trigger-gated above, never faked.
