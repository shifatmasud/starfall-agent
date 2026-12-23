# Sentry — reliability layer

Org: https://starfall.sentry.io (Sentry for Open Source, sponsored, $0).
Wired 2026-12-23. No extra settings for Shifat, nothing in the UI.

## Why a lite client, not @sentry/cloudflare

The SDK adds bundle weight plus per-request init/tracing CPU against
the Workers Free 10ms budget. `api/_sentry.ts` is a zero-dependency
envelope client: one small JSON POST, fire-and-forget via `waitUntil`,
only when something actually broke. Healthy requests pay ~nothing
(one route-name match + a status check).

## What is captured

- Unhandled throws in `fetch` → plain 500 to the user (never a raw
  Cloudflare error page) + one scrubbed event.
- Handler responses with status ≥ 500. 4xx (auth, entry-only) is
  expected traffic and stays silent.
- Scheduled cron throws / 5xx, plus a check-in per run
  (`starfall-cron-5m`, `starfall-cron-daily`) with monitor config, so
  Sentry auto-creates the monitors and alerts on a *missed* run —
  the failure mode error events alone can never see.
- Durable Object alarm executor throws (tagged `cron: alarm`).
- Tags: route template (`/api/memory`, `/mcp`, …), method, status,
  cron. Environment: `owner` vs `entry`. Release:
  `SENTRY_RELEASE`, falling back to `STARFALL_RELEASE_VERSION`.
- In-isolate guard: same fingerprint at most once/minute, hard
  ceiling 30 events/minute — a crash loop cannot flood quota or CPU.

## Privacy law

Event carries error type, scrubbed message (Bearer/tokens/secrets/
emails/JWTs/hex/query strings redacted, 300-char cap), stack
function + file basename + line, route/method/status/release/env.
Never request bodies, headers, cookies, user identity, chat, memory,
typed text, or connector secrets. No tracing, no replay, no PII.

## DSN handling (the one setup step)

`SENTRY_DSN` is a Worker **secret** on Shifat's owner + entry Workers
only — never in the repo, never in chat. Provisioning sets an explicit
secret list (`AUTH_SECRET`, `CRON_SECRET`, `HANDOFF_SECRET`), so user
homes never receive a DSN and report nothing anywhere; without a DSN
the client is a silent no-op.

Set it once per Worker (dashboard → Worker → Settings → Variables and
Secrets, or `wrangler secret put SENTRY_DSN`). The DSN comes from
Sentry → project → Settings → Client Keys. One project is enough;
owner/entry split by environment tag.

## Alerts to enable in Sentry (one-time, dashboard)

- New issue in environment `entry` → provisioning/OAuth loop broken.
- New issue in environment `owner` → live home broken.
- Cron monitors `starfall-cron-5m` / `starfall-cron-daily` missed or
  error check-in → schedules/consolidation dead.
- Regression (resolved issue reappears in a new release).

## Proof

`scripts/test-sentry.mjs` (in `npm test`): DSN parsing, scrubbing
leak checks, envelope shape, dedupe, 5xx-only, entry/owner split,
check-in payload, send-failure never throws, no-DSN no-op.
