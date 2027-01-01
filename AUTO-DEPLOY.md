# Auto-deploy: GitHub main → Cloudflare

Push to `main` must deploy both Workers. No manual deploy, no API token
in GitHub secrets: Cloudflare Workers Builds connects the repo once in
the dashboard (GitHub app authorization), then every push to `main`
builds and deploys.

## One-time dashboard connect (per Worker)

Cloudflare dashboard → Workers & Pages → select Worker → Settings →
Builds → Connect → GitHub → `shifatmasud/starfall-agent`.

| Setting | `starfall` (owner) | `starfall-entry` |
| --- | --- | --- |
| Production branch | `main` | `main` |
| Build command | `npm run build` | `npm run build` |
| Deploy command | `npx wrangler deploy` | `npx wrangler deploy --config wrangler.entry.jsonc` |
| Root directory | `/` | `/` |

## Why this is safe

- `keep_vars: true` in both wrangler configs: dashboard vars/secrets
  (OAuth client, owner pin, `STARFALL_MODE`) survive every deploy.
- Entry config pins `STARFALL_MODE=entry` and has no cron triggers,
  so entry can never become an owner home or run user jobs.
- One link for all: `STARFALL_ENTRY_URL=https://starfall.page` on
  both Workers. Code also canonicalizes the legacy
  `https://start.starfall.page` value to starfall.page wherever an
  entry URL is handed out, so a stale dashboard var cannot split
  the door again.
- CI (`.github/workflows/ci.yml`) still runs `npm run verify` on push;
  Workers Builds only builds + deploys.
- Free plan: Workers Builds included; no card, no token to leak/rotate.

## Verify after connect

1. Push a trivial commit to `main`.
2. Both Workers show a new deployment from that commit in Builds.
3. `https://starfall.page/api/auth/me` reports mode owner and the
   new release; `https://start.starfall.page/` redirects to
   starfall.page, its `/api/auth/me` still reports mode entry, and
   entry `/mcp` stays 403.
