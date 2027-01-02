// Cloud sync vs realtime (2026-12-23): sync ran every minute and on
// every change even mid-Live, then applied memory/prefs/connectors/
// thread back into the live session (re-renders, connector reconnects,
// declaration refresh + system note, whole-vault PUT on a weak phone).
// Realtime lane wins: sync defers while Live connects/is live, a round
// that finishes mid-talk never applies, and one drain runs after talk.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  SYNC_AFTER_LIVE_MS, shouldDeferSyncForRealtime, syncDrainAfterLive,
  createSyncFence, projectionChanged,
} from "../src/sync-realtime.ts";

// Defer while connecting and while live; never when off.
assert.equal(shouldDeferSyncForRealtime("connecting"), true);
assert.equal(shouldDeferSyncForRealtime("live"), true);
assert.equal(shouldDeferSyncForRealtime("off"), false);
assert.equal(shouldDeferSyncForRealtime(undefined), false);

// Drain only on the live/connecting -> off edge, once, after a short
// quiet delay so the final transcript lands locally first.
assert.equal(syncDrainAfterLive("live", "off"), true);
assert.equal(syncDrainAfterLive("connecting", "off"), true);
assert.equal(syncDrainAfterLive("off", "off"), false);
assert.equal(syncDrainAfterLive("off", "live"), false);
assert.equal(syncDrainAfterLive("live", "live"), false);
assert.ok(SYNC_AFTER_LIVE_MS >= 500 && SYNC_AFTER_LIVE_MS <= 3_000);

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
// Single choke point: runAutoSync defers before taking the lock or
// touching the network, whatever triggered it (interval/change/focus).
assert.match(app, /shouldDeferSyncForRealtime\(liveStateRef\.current\)/);
// A round already in flight when talk starts must not apply its
// snapshot into the live session; it re-queues for after talk.
assert.match(app, /syncDeferredRef\.current = true/);
// Talk ending drains the persisted queue exactly once.
assert.match(app, /syncDrainAfterLive\(/);
// Voice asking for sync mid-talk gets the honest queued answer,
// never a fake "up to date".
assert.match(app, /right after (we finish|talk)/);

// Memoh pattern: runtime fence + projection gate. A local mutation
// during a sync round makes its snapshot stale: drop + re-merge,
// never apply over newer realtime state. Unchanged projections
// must not re-render/reconnect.
const fence = createSyncFence();
const captured = fence.capture();
assert.equal(fence.isStale(captured), false);
fence.bump();
assert.equal(fence.isStale(captured), true);
assert.equal(fence.isStale(fence.capture()), false);
assert.equal(projectionChanged("a", "a"), false);
assert.equal(projectionChanged("a", "b"), true);
assert.equal(projectionChanged("", "b"), true);
assert.match(app, /syncFenceRef\.current\.bump\(\)/);
assert.match(app, /syncFenceRef\.current\.isStale\(/);
assert.match(app, /projectionChanged\(prefsSigRef\.current/);

// Deadlines (audit 2027-01-02): a hung account/cloud sync fetch wedged
// the whole engine (running flag never cleared, pause never reached
// the server, no retry). Every sync fetch carries a deadline, the
// automation upload cannot hang on serviceWorker.ready, and a silent
// upload failure throws so the queue retries instead of marking the
// job done while the server executor keeps running a paused schedule.
const memorySrc = readFileSync(new URL("../src/memory.ts", import.meta.url), "utf8");
assert.doesNotMatch(memorySrc, /await fetch\(/, "memory sync fetches must carry deadlines");
assert.match(app, /withTimeout\(swReady, 3_000/);
assert.doesNotMatch(app, /await navigator\.serviceWorker\?\.ready/);
assert.match(app, /Silent auto-upload must fail loudly/);
const autoSyncSrc = readFileSync(new URL("../src/auto-sync.ts", import.meta.url), "utf8");
assert.doesNotMatch(autoSyncSrc, /await navigator\.serviceWorker\?\.ready/);

console.log("test-sync-realtime: ok");
