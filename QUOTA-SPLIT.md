# Quota split — their Cloudflare quota, not Shifat's

Locked 2026-12-22: "We need split. Their cloudflare quota. Not mine."

## Model

- **One link for all (2027-01-01): https://starfall.page.** The
  signed-out gate is identical on every host: Create my Starfall
  (primary) + Sign in with Cloudflare (secondary). The owner signs
  in to their home there; a new person creates their own home and
  lands signed in there. Plain sign-in sessions only the deployment
  owner — anyone else is sent to Create, never a broken shell.
- **Legacy door:** `start.starfall.page` (`STARFALL_MODE=entry`)
  redirects pages to starfall.page and keeps only its auth API
  alive for old Update links and in-flight OAuth callbacks. It
  stores no user data and runs no user cron.
- **Each user gets their own Starfall** (`STARFALL_MODE=owner`) in
  their own Cloudflare account: their Worker, Static Assets, Durable
  Object SQLite vault, Cron Triggers, workers.dev URL — all on their
  free quota (100k requests/day, 10ms CPU, DO storage).
- Shifat's deployment is just his own owner-mode copy. Private owner
  mode now; public entry only when he says so.

## One-click flow

1. Tap "Create my Starfall" on https://starfall.page.
2. Cloudflare OAuth consent, scopes
   `account-settings.read workers-scripts.admin` (verified live
   2026-12-22: Edit cannot create a new script, Admin can; PKCE
   public client, no client secret anywhere)
   (no `offline_access` — no refresh token exists to store).
3. Entry server uses the access token once (`api/_provision.ts`):
   assets-upload-session → upload asset buckets → PUT Worker script
   (DO SQLite migration, ASSETS/OWNER bindings, fresh AUTH/CRON
   secrets generated per user, owner pinned to their account/email)
   → enable workers.dev → set cron schedules.
4. Token discarded. Redirect to `https://starfall.<their-subdomain>.workers.dev`.
5. Updates: re-consent once per update, or user redeploys; entry
   never holds a standing token.

## Why not the Deploy Button

Cloudflare's Deploy to Cloudflare button clones into the user's
GitHub/GitLab — Shifat ruled out GitHub login, so OAuth API
provisioning is the route. It also avoids a repo fork per user.

## Live proof (2026-12-22)

- Entry live: https://starfall-entry.shifatmasud.workers.dev
  (mode=entry, data APIs 403 entry-only, no user cron); public
  legacy door https://start.starfall.page redirects to the one link.
- Full journey in Upsy browser: Create my Starfall -> Cloudflare
  consent (2 permissions) -> provision/update own home -> one-time
  handoff -> signed in "Hello, Shifat!" on
  https://starfall.shifatmasud.workers.dev. Owner data/secrets
  preserved (keep_bindings; only HANDOFF_SECRET rotates).
- Release precomputed at build: dist/release/{worker.js,manifest.json}
  served by entry; hashes never computed on entry.
- Failure paths: bad handoff 400, entry data API 403, owner anon
  connector 403, provision failure returns plain retry page.

## Remaining proof (exact)

- OAuth client is Public + Verified (2026-12-25), so anyone can
  consent with their own Cloudflare account. A true second-account
  end-to-end signup is still the owed proof (2027-01-01 test-account
  creation was stopped by Cloudflare's sign-up human check).
- Fresh-account workers.dev subdomain creation is implemented
  (email-derived candidates plus an account-derived suffix) but
  unproven on a truly fresh account.
- Provisioned homes carry no OAuth client: Sign in there routes to
  the entry Create/handoff instead of a 503. Cron/subdomain-enable
  failure after the home exists is a partial setup shown plainly on
  the handoff page, never a failed provision.
- Cron limit: 5 triggers/account free; Starfall uses 2.

## Benefit / cost

Benefit: Shifat bears only his own usage; users own their data and
quota; no shared-vault mixing. Cost: $0; one consent tap per user.
