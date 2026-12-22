# Starfall scalability — built to grow, free to run

Law (Shifat, 2026-12-22): architecture and systems scalable from
the start. ELI5: every user brings their own house and quota, and
inside each house nothing does whole-house work for a tiny change.

## The big split (users scale)

- Entry Worker stores nothing, runs no user cron. It only
  provisions. Entry load grows with signups/updates, never with
  daily use.
- Each user home = own Cloudflare account: Worker, Static Assets,
  Durable Object SQLite vault, cron, 100k requests/day free quota.
  Shifat bears only his own usage. No shared database to melt.
- No client split, no fallback store, no duplicates: one server
  core, one vault, one Upsy, remote MCP only.

## Inside one home (data scales)

Budgets that shape every design: Workers Free 10ms CPU/request,
100k requests/day, 5 cron triggers/account (Starfall uses 2),
DO SQLite strongly consistent, single owner DO serializes vault
writes (correctness first; reads/writes must stay small).

Rules, enforced by `scripts/test-scalability.mjs`:

1. **Unchanged = no work.** Vault put hashes content; identical
   value rewrites zero chunks. Account PUT with unchanged merge
   skips encrypt/write/profile-sync. Tool-index stamp stays stable
   when cards are unchanged.
2. **Conditional sync.** Client remembers last pushed hash +
   server stamp; unchanged local + unchanged server = one tiny
   `?since=` reply, no whole-vault decrypt/encrypt either side.
   Account meta sidecar (`accounts/<vault>.meta.json`) answers
   freshness without touching ciphertext.
3. **Cron reads only due work.** Due-index per profile
   (`automation-index/<vault>.json`, nextDueAt); idle 5-minute
   tick loads zero full profiles. Legacy profiles backfill once.
4. **Indexed lists.** Vault prefix list is a primary-key range,
   never a scan.
5. **Bounded everything.** Records 500, thread 650 messages,
   schedules 200, connectors 50, tool cards 400, account payload
   768KB, nested discovery max 4 apps, fanout pools bounded,
   deadlines on every external call.
6. **Cache what never changes.** `public/_headers` declares hashed
   `/assets/*` immutable 1 year (applies on Wrangler deploys; direct
   API asset upload serves ETag revalidation instead — verified live
   2026-12-22, still cheap, header pending deploy-tool support); shell fresh; router/discovery/OAuth caches warm;
   AES key derived once per instance.
7. **No hidden churn.** Hidden tab does not interval-sync;
   visible/focus/online catch up. Voice only on tap.
8. **Precompute at build.** Release worker + asset hashes built
   once, never computed on entry. Provision prepares bucket
   assets in parallel; upload sequential only for completion JWT.

## Inversion: what breaks first, prevented first

First principles for everything, not just memory: a cap, queue or
merge that silently drops the wrong row is data loss at scale.

| Failure at scale | Prevention (live) |
|---|---|
| Cap slice drops tombstones → deleted memory/chat/schedule/connector resurrects from stale device | Tombstone-reserved caps (`capTombstoned`) on every synced collection, client + server; memory caps by value (core kinds outlive episodes) |
| Duplicate copies fill the 500 cap → real memories evicted | ADD/UPDATE at every write door (PWA + MCP server), inverted-index optimizer |
| O(n²) pair scan / per-query re-tokenization melts weak phone + 10ms Worker CPU | Inverted index, precomputed token sets, bounded token cache, query-term-only BM25 |
| Irrelevant/stale facts injected → wrong answers, token waste | Core-block pinning + relevance gate; temporal `validUntil` ends facts permanently |
| Junk fields bloat encrypted vault → payload cap → all sync stops | Server whitelist + clamp on every memory record |
| Clock-skewed future timestamp wins merges forever | Server clamps timestamps to now |
| UI clutter grows with features → calm dies | One-line helpers, no duplicate explanations, bare-minimum settings; every element earns its place |
| Cloud-offline: transient tool failure → task lost forever | Bounded retry with backoff (`api/_run-state.ts`, 3 attempts), then visible queue + push |
| Cloud-offline: reminder due in quiet hours held then advanced past → never delivered | Held state keeps due time, delivers after quiet hours |
| Cloud-offline: crash mid-run → "running" blocks forever, or completed work repeats | Claim persisted before execute, profile persisted per schedule, stale running retries bounded |
| Cloud-offline: cron config lost → background silently dead | DO alarm self-re-arms heartbeat first, then runs; arms at executor next-wake |
| Cloud-offline: daily consolidation tick missed → memory never tidies | Overdue stamp checked by 5-min executor (`api/_consolidate.ts`) |
| Cloud-offline: queued confirms invisible → risky work waits forever unseen | Deduped capped queue shown in Schedules ("Needs your yes") + recent cloud runs |

## Known ceilings + trigger to act (no premature rebuild)

| Ceiling | Trigger | Next step |
|---|---|---|
| Account monolith JSON (768KB cap) | payload >~500KB or sync CPU near 10ms | split thread/records into per-chat/per-record vault keys + delta sync by updatedAt |
| Single owner DO serial writes | write latency visible in use | shard vault keys by domain into multiple DOs in same account (still user quota) |
| Cron 5-min poll | schedules need <5min precision | DO alarm per next-due (already armed as insurance) becomes primary |
| Entry provisioning CPU | provision near CPU limit | stream assets, smaller worker bundle, split entry routes |
| Client bundle (~600KB index) | weak-phone first paint suffers | route-level lazy chunks (Settings already lazy), drop deps |
| Tool cards 400 cap | user tools exceed cap | paged index + server-side retrieval by intent |
| Public signup | custom domain verified | promote OAuth client public (one-way), prove second account |

## Verify

`npm run verify` (check + tests incl. scalability guards + build),
`npm run cf:cpu` for route CPU proxy, then live-verify owner +
entry after deploy. Benefit: growth costs the grower, not Shifat;
idle homes cost ~nothing. Cost: $0.
