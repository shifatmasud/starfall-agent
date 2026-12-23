import assert from "node:assert";
import { parseDsn, scrubText, routeName, captureException, captureHttpError, captureCheckIn, resetSentryStateForTest } from "../api/_sentry.ts";

const DSN = "https://abc123publickey@o123.ingest.sentry.io/456";
assert.deepEqual(parseDsn(DSN), { origin: "https://o123.ingest.sentry.io", publicKey: "abc123publickey", projectId: "456" });
assert.equal(parseDsn(""), null);
assert.equal(parseDsn("not a dsn"), null);
assert.equal(parseDsn("http://key@host/1"), null); // https only

const dirty = "fail Bearer sk-live-1234567890abcdef token=supersecretvalue user shifat@example.com GET https://x.dev/api/memory?code=abc123 jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.signaturepart hex deadbeefdeadbeefdeadbeefdeadbeef";
const clean = scrubText(dirty);
for (const leak of ["sk-live", "supersecretvalue", "shifat@example.com", "code=abc123", "eyJhbGci", "deadbeefdeadbeef"]) assert.ok(!clean.includes(leak), `leaked ${leak}: ${clean}`);

assert.equal(routeName("/api/memory"), "/api/memory");
assert.equal(routeName("/api/auth/callback"), "/api/auth");
assert.equal(routeName("/mcp"), "/mcp");
assert.equal(routeName("/assets/index-abc123.js"), "/assets");
assert.equal(routeName("/"), "/");

function mockFetch(calls) {
  return async (url, init) => { calls.push({ url, init }); return new Response("{}", { status: 200 }); };
}
function envelope(calls) {
  assert.equal(calls.length, 1);
  const [head, item, payload] = calls[0].init.body.split("\n");
  return { url: calls[0].url, headers: calls[0].init.headers, head: JSON.parse(head), item: JSON.parse(item), payload: JSON.parse(payload) };
}

// No DSN = no-op (provisioned user homes stay silent).
resetSentryStateForTest();
let calls = [];
assert.equal(await captureException({}, new Error("boom"), { route: "/api/memory", method: "GET" }, mockFetch(calls)), false);
assert.equal(calls.length, 0);

// Exception envelope: scrubbed, tagged, no request/body/cookies/user.
resetSentryStateForTest(); calls = [];
const err = new Error("vault open failed Bearer abcdef1234567890 for shifat@example.com");
err.stack = "Error: x\n    at openVault (/worker/api/_store.ts:10:5)\n    at handler (/worker/api/memory.ts:20:3)";
const env = { SENTRY_DSN: DSN, STARFALL_MODE: "owner", STARFALL_RELEASE_VERSION: "abc123def456" };
assert.equal(await captureException(env, err, { route: "/api/memory", method: "PUT", status: 500 }, mockFetch(calls)), true);
let e = envelope(calls);
assert.equal(e.url, "https://o123.ingest.sentry.io/api/456/envelope/");
assert.ok(e.headers["X-Sentry-Auth"].includes("sentry_key=abc123publickey"));
assert.equal(e.item.type, "event");
assert.equal(e.payload.environment, "owner");
assert.equal(e.payload.release, "abc123def456");
assert.equal(e.payload.tags.route, "/api/memory");
assert.equal(e.payload.tags.method, "PUT");
assert.ok(!JSON.stringify(e.payload).includes("abcdef1234567890"));
assert.ok(!JSON.stringify(e.payload).includes("shifat@example.com"));
assert.equal(e.payload.request, undefined);
assert.equal(e.payload.user, undefined);
assert.equal(e.payload.exception.values[0].type, "Error");
const frames = e.payload.exception.values[0].stacktrace.frames;
assert.equal(frames.at(-1).filename, "_store.ts");
assert.ok(!JSON.stringify(frames).includes("/worker/"));

// Dedupe: same fingerprint inside a minute is dropped.
calls = [];
assert.equal(await captureException(env, err, { route: "/api/memory", method: "PUT" }, mockFetch(calls)), false);
assert.equal(calls.length, 0);

// 5xx synthetic event; 4xx ignored.
resetSentryStateForTest(); calls = [];
assert.equal(await captureHttpError(env, { route: "/api/cron", method: "POST", status: 503 }, mockFetch(calls)), true);
e = envelope(calls);
assert.equal(e.payload.tags.status, "503");
resetSentryStateForTest(); calls = [];
assert.equal(await captureHttpError(env, { route: "/api/cron", method: "POST", status: 401 }, mockFetch(calls)), false);
assert.equal(calls.length, 0);

// Entry environment split.
resetSentryStateForTest(); calls = [];
await captureException({ ...env, STARFALL_MODE: "entry" }, new Error("provision failed"), { route: "/api/auth", method: "GET" }, mockFetch(calls));
assert.equal(envelope(calls).payload.environment, "entry");

// Cron check-in with monitor config (auto-creates the monitor).
resetSentryStateForTest(); calls = [];
assert.equal(await captureCheckIn(env, { slug: "starfall-cron-5m", schedule: "*/5 * * * *", status: "ok", durationMs: 1234 }, mockFetch(calls)), true);
e = envelope(calls);
assert.equal(e.item.type, "check_in");
assert.equal(e.payload.monitor_slug, "starfall-cron-5m");
assert.equal(e.payload.status, "ok");
assert.equal(e.payload.monitor_config.schedule.value, "*/5 * * * *");
assert.ok(e.payload.check_in_id);

// Send failure never throws into the request path.
resetSentryStateForTest();
assert.equal(await captureException(env, new Error("x"), { route: "/api/memory" }, async () => { throw new Error("network down"); }), false);

console.log("sentry ok");
