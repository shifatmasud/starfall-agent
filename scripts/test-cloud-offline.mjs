// Cloud-offline reliability: background work with app closed/phone off
// must not silently die. Inversion cases:
// 1) transient failure -> bounded retry with backoff, not lost forever
// 2) quiet-hours held reminder -> delivered after quiet, not dropped
// 3) crash mid-run ("running" stuck) -> retryable, not blocked forever
// 4) DO alarm self-re-arms (cron config loss != background death)
// 5) profile persisted per schedule (crash != duplicate/lost runs)
// 6) confirm queue deduped, capped, and VISIBLE in Schedules UI
// 7) memory consolidation runs when overdue, not only daily cron
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const rs = await import("../api/_run-state.ts");
const now = 1_800_000_000_000;

// Fresh due run runs.
assert.equal(rs.decideRun(undefined, now).action, "run");
// Terminal states never re-run (idempotency).
assert.equal(rs.decideRun("ran:upsy/tool via server-dispatch", now).action, "skip");
assert.equal(rs.decideRun("reminder-pushed", now).action, "skip");
assert.equal(rs.decideRun("failed", now).action, "skip", "legacy failed is terminal");
// Failed attempt 1: wait for backoff, then retry; attempt 3 is final.
const f1 = rs.encodeRunState("failed", 1, now);
assert.equal(rs.decideRun(f1, now + 60_000).action, "wait");
assert.ok(rs.decideRun(f1, now + 60_000).wakeAt > now + 60_000);
assert.equal(rs.decideRun(f1, now + rs.backoffMs(1)).action, "run");
const f3 = rs.encodeRunState("failed", rs.MAX_ATTEMPTS, now);
assert.equal(rs.decideRun(f3, now + 86_400_000).action, "skip", "attempts exhausted");
// Running fresh = another tick owns it; stale running = crash, retry.
const r1 = rs.encodeRunState("running", 1, now);
assert.equal(rs.decideRun(r1, now + 60_000).action, "wait");
assert.equal(rs.decideRun(r1, now + rs.STALE_RUNNING_MS + 1).action, "run");
// Held reminder: waits in quiet hours, runs after.
const h1 = rs.encodeRunState("held", 0, now);
assert.equal(rs.decideRun(h1, now + 60_000, { quiet: true }).action, "wait");
assert.equal(rs.decideRun(h1, now + 60_000, { quiet: false }).action, "run");
// Wake clamp: never past, never absurdly far (heartbeat ceiling).
assert.ok(rs.clampWake(now - 5, now) > now);
assert.ok(rs.clampWake(now + 86_400_000, now) <= now + rs.HEARTBEAT_MS);

const run = read("../api/cron/_run.ts");
assert.match(run, /decideRun/, "executor uses run-state decisions");
assert.match(run, /MAX_ATTEMPTS/, "bounded retries");
assert.doesNotMatch(run, /if \(profile\.runs\[runKey\]\) continue;/, "old skip-forever gone");
assert.match(run, /await writeProfile\(vault, profile\)/, "persist per schedule");
assert.match(run, /confirmQueue.*some|some\(.*confirmQueue|dedupeConfirm/s, "confirm queue deduped");
assert.match(run, /nextWakeAt/, "executor reports next wake");
assert.match(run, /consolidateIfOverdue/, "consolidation overdue check in executor");

const worker = read("../cloudflare/worker.ts");
assert.match(worker, /setAlarm\(Date\.now\(\) \+ HEARTBEAT|re-?arm/i, "alarm self-re-arms heartbeat");
assert.match(worker, /nextWakeAt/, "worker arms alarm at next wake");

const app = read("../src/App.tsx");
assert.match(app, /Needs your yes/, "confirm queue visible in UI");
assert.match(app, /\/api\/automation\?mode=github/, "UI reads cloud automation state");
assert.match(app, /confirmDone/, "UI can clear queued confirm");
// Confirm-clear honesty (audit 2027-01-02): Dismiss/Allow must not
// vanish the row silently when the server clear fails or hangs —
// deadline on the POST, row restored on Dismiss failure, honest words.
assert.ok(!app.includes('void fetch("/api/automation?mode=github"'), "confirm clear/read unbounded");
assert.ok(app.includes("could not dismiss that just now"), "dismiss failure honest");
assert.ok(!app.includes('void fetch("/api/computer", { credentials: "same-origin" })'), "computer status unbounded");
assert.ok(!app.includes('fetch("/api/chatgpt")'), "chatgpt status unbounded");

// Sync bookkeeping writes (audit 2027-01-02): the pendingSync flag
// saves inside/after the sync catch must not throw out as an
// unhandled rejection on a full/busy device — queue + retry timer
// are the real retry path.
assert.ok(!/applyMemory\(await saveMemorySettings\(\{ \.\.\.cur\.settings, pendingSync/.test(app),
  "pendingSync bookkeeping save cannot escape unhandled");
assert.match(app, /pendingSync: true \}\)\s*\n\s*\.then\(applyMemory\)\.catch/,
  "pendingSync set is caught");
assert.match(app, /pendingSync: false \}\)\s*\n\s*\.then\(applyMemory\)\.catch/,
  "pendingSync clear is caught");

console.log("cloud-offline: all passed");
