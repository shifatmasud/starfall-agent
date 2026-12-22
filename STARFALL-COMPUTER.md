# Starfall Computer — blueprint (learned from Memoh, 2026-12-22)

> Historical design. Superseded 2026-12-22: Computer = Durable Object SQLite workspace + native Browser Run + remote MCP hands (InstaBox free preset). No shell, no Vercel Sandbox. See DREAM-COMPUTER.md.

Status: v1 built 2026-12-22 (Shifat: "Build if its 0$"). Internet ON
(01:19 Dhaka override) with private/metadata subnets denied; built-in
cloud browser (Chromium Lite in the same Sandbox, persistent profile +
encrypted session state). Session-based compute, persistent files.
Live state is reported per deploy; Vercel daily limit may leave it
pushed-not-live until the morning manual deploy.

## Chromium Lite preinstall + ultra-low cost (2026-12-22 01:28–01:30 Dhaka)
Hard rules from Shifat: no live install for necessary stuff; go lite;
cost ultra minimized. Implementation:
- Template sandbox `starfall-computer-template-v1` is provisioned by
  cron (and before a new account sandbox is created): its `onCreate`
  seed preinstalls pinned chrome-headless-shell 159.0.8154.112
  (SHA-256 verified, ~132 MB zip vs ~209 MB full Chrome) + pinned
  agent-browser 0.45.1 + Python/git/curl/unzip + Chromium system libs.
  Stopping the template snapshots the preinstall; account sandboxes
  `Sandbox.fork` from it. First browser use has zero install step.
- Runtime only checks the ready marker; missing = plain "still being
  prepared" failure, never a silent download/install in a user task.
- Lite base image `vercel/sandbox/node:24` (Ubuntu + Node 24): the
  smallest compatible managed image. Universal adds Python + 4 coding
  agents we do not need; bare ubuntu lacks Node; Arch is rolling,
  amd64-only, no Node/Python, higher maintenance risk — rejected.
- 1 vCPU / 2 GB per session (was 2), sessions stop promptly in
  `finally` (snapshot, no idle burn), keep-last-snapshot = 1, output/
  screenshot/workspace caps, 30 req/min rate limit, Hobby hard cap:
  quota exhaustion pauses with a plain message, never bills.
- Quota math (Hobby: 5 active CPU-hrs, 420 GB-hrs memory, 5,000
  creations/mo): a typical browser task is ~5–15 s wall at 1 vCPU,
  roughly 3–8 active CPU-seconds, so the free CPU budget covers on
  the order of 2,000+ browser tasks/month; memory at 2 GB covers
  ~210 session-hours. Template seeding (~26 s measured locally for
  download+verify+unpack) happens once per template version, not
  per user or per task.
- Long compute inside free quotas: jobs run as bounded 30 s chunks;
  every chunk checkpoints files to the encrypted workspace and stops
  the sandbox (snapshot, zero idle CPU/memory burn), then the next
  chunk resumes from the same files. A 1-hour CPU-bound job is ~120
  chunks and ~1 active CPU-hour — five such jobs/month fit the free
  CPU budget, and active CPU is what limits first (memory at 2 GB
  and 5,000 creations are far behind). At the limit it pauses plainly
  with progress saved; Hobby cannot bill overage.
- Persistence must: files, snapshots, tool manifest, browser
  session state (cookies/storage, encrypted) and long-job checkpoints
  live in the per-account Blob vault; installed tools and the browser
  profile live in the persistent sandbox snapshot (keep-last-1).
  Stopping compute never loses work; resume continues from the same
  files/state on any device signed into the same GitHub account.
  Mock proof: stop→serialize→resume test in `scripts/test-computer.mjs`;
  real signed-in sandbox proof still owed after deploy.

## Why (Shifat, 2026-12-22 01:10 Dhaka)
"Agents should have cloud computers. Don't know how. Learn"
https://github.com/felinics/Memoh

## Memoh lesson, in one line
Persistence is the product: each agent gets an isolated workspace (files,
terminal, browser, memory, schedules, tools) and yesterday's work is still
there after it stops. Temporary code execution is not a computer.

## What Starfall already has
- Full server side on Vercel, GitHub OAuth account, Blob vault (memory,
  schedules, chat, connectors, Gemini key), one Upsy connector, pods.
- Vercel Sandbox internal runner: signed-in only, confirm-first, network
  deny-all, no secrets, non-persistent, 60s cap. Ephemeral by design.

## Starfall Computer v1 (build this, test-first with mocks)
Built-in internal hand beside `internal_run_code` — NOT a new default
connector, no duplicates, defaults stay Upsy + pods + custom only.

1. Per-GitHub-account workspace record in the existing encrypted Blob vault:
   file-tree metadata, snapshot list, installed-tool manifest, last-run state.
2. Ephemeral Sandbox execution with the workspace archive restored from Blob
   before the run and saved back after — files persist, compute does not.
3. Decision 2 tools: `computer_list_files`, `computer_read_file`,
   `computer_write_file`, `computer_run`, `computer_snapshot`,
   `computer_export`. Delete / reset / restore = spoken yes first.
4. Internet ON (Shifat override 2026-12-22 01:19 Dhaka); private/
   localhost/metadata subnets denied at the sandbox firewall, browser
   URLs validated server-side (SSRF defense in depth). No secrets/env
   passed in. Output truncated, rate-limited, plain free-limit message
   when Hobby quota pauses creation ($0, never upgrade to fix).
   Cloud browser: open/read/screenshot/click/type; login/CAPTCHA/
   password = person's own tap (takeover), submit/send/delete/pay =
   spoken yes. Not a default connector; BrowserPod unchanged.
5. Seeded workspace identity on first boot: small instructions + memory
   notes scaffold, so the computer feels owned from minute one.
6. UI: one quiet "Computer" status (running/stopped, snapshot, export) —
   no dashboard noise. Everyone is loud, Starfall is quiet.

## Proof task (done means this, verified live)
"Clone, build and test a small project, stop, come back tomorrow, continue
from the same files." Plus screenshot audit phone + desktop, mocks first,
then the real signed-in path. Never claim it works from this browser alone.

## Never copy from Memoh
- No Memoh code: AGPL-3.0 vs Starfall MIT. Patterns only.
- No privileged containerd host, no curl-pipe installer, no default admin.
- No multi-bot / channel sprawl, no desktop/VNC first (expensive, noisy,
  weak-phone hostile). Terminal/files first.
- No duplicate of Upsy's credential/app job.

## Open route choice for Shifat
A) Build v1 on Vercel Sandbox + Blob now (after deploy gate): $0, ours,
   persistence is archive/restore, 60s runs.
B) Wait for InstaBox reply (pitch sent 2026-12-21, cloud computers for
   agents, ambassador credits at least $100/mo if accepted): real persistent
   machine, but depends on their answer and terms.
Recommendation: A first — it proves the quiet computer with what we own;
InstaBox becomes an upgrade path, not a blocker. No duplicate pitch.

Benefit: Starfall gets its own cloud computer while staying quiet.
Cost so far: $0. Nothing posted.
