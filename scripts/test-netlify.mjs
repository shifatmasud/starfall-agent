// Temporary Netlify host (Shifat 2026-12-22): deploy on Netlify until
// a great stable version passes his e2e tests, then final Vercel.
// Guards: store selection, broker return origins, one-function router
// coverage, honest Computer limit, netlify.toml shape. No network.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { storeKind, storeConfigured, isNetlify, isTemporaryHost } from "../api/_store.ts";
import { validBrokerReturnOrigin } from "../api/_broker.ts";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// Store selection: Netlify runtime or forced env picks Netlify Blobs;
// Vercel token picks Vercel Blob; nothing configured fails closed.
assert.equal(storeKind({ STARFALL_STORE: "netlify" }), "netlify");
assert.equal(storeKind({ NETLIFY: "true" }), "netlify");
assert.equal(storeKind({ NETLIFY_BLOBS_CONTEXT: "x" }), "netlify");
assert.equal(storeKind({ BLOB_READ_WRITE_TOKEN: "t" }), "vercel");
assert.equal(storeKind({ STARFALL_STORE: "vercel" }), null);
assert.equal(storeKind({}), null);
assert.equal(storeConfigured({ STARFALL_STORE: "netlify" }), true);
assert.equal(isNetlify({ STARFALL_STORE: "netlify" }), true);
assert.equal(storeKind({ STARFALL_STORE: "local" }), "local");
assert.equal(isTemporaryHost({ STARFALL_STORE: "local" }), true);
assert.equal(isTemporaryHost({ STARFALL_STORE: "netlify" }), true);
assert.equal(isTemporaryHost({ BLOB_READ_WRITE_TOKEN: "t" }), false);
assert.equal(isNetlify({ BLOB_READ_WRITE_TOKEN: "t" }), false);

// Broker may return identity to the temporary Netlify host and to
// Vercel copies, never to arbitrary origins.
assert.equal(validBrokerReturnOrigin("https://starfall-test.netlify.app"),
  "https://starfall-test.netlify.app");
assert.equal(validBrokerReturnOrigin("https://starfall-agent.vercel.app"),
  "https://starfall-agent.vercel.app");
assert.equal(validBrokerReturnOrigin("https://evil.example.com"), null);
assert.equal(validBrokerReturnOrigin("http://starfall-test.netlify.app"), null);
assert.equal(validBrokerReturnOrigin("https://a.b.netlify.app"), null);

// One Netlify function routes every public /api/* surface to the same
// handlers Vercel runs; rewrites mirror vercel.json.
const router = read("../netlify/functions/api.mts");
for (const name of ["account", "auth", "automation", "computer", "connector",
  "cron", "gemini", "mcp", "mcp-server", "memory", "push-key", "upsy"]) {
  assert.ok(router.includes(`api/${name}.ts`), `router imports api/${name}.ts`);
}
assert.match(router, /path: "\/api\/\*"/);
assert.match(router, /__route/);
for (const sub of ["decide", "sandbox", "run"]) {
  assert.ok(router.includes(`"${sub}"`), `router rewrites ${sub}`);
}

// Scheduled functions mirror Vercel cron cadence, secret stays server-side.
assert.match(read("../netlify/functions/cron-run.mts"), /schedule: "\*\/5 \* \* \* \*"/);
assert.match(read("../netlify/functions/cron-health.mts"), /schedule: "0 3 \* \* \*"/);

// Computer/Sandbox are Vercel-only and say so plainly on Netlify.
assert.match(read("../api/computer.ts"), /isTemporaryHost\(\)/);
assert.match(read("../api/computer.ts"), /temporary test host has no cloud computer/);
assert.match(read("../api/_sandbox.ts"), /temporary test host has no sandbox/);

// netlify.toml: same build/publish, functions dir, store forced,
// SPA shell fallback, service-worker header preserved.
const toml = read("../netlify.toml");
assert.match(toml, /command = "npm run build"/);
assert.match(toml, /publish = "dist"/);
assert.match(toml, /functions = "netlify\/functions"/);
assert.match(toml, /STARFALL_STORE = "netlify"/);
assert.match(toml, /Service-Worker-Allowed/);

// No handler imports Vercel Blob directly anymore; the adapter owns it.
for (const f of ["../api/_account.ts", "../api/_cloud.ts", "../api/memory.ts",
  "../api/mcp-server.ts", "../api/computer.ts", "../api/cron.ts"]) {
  assert.ok(!read(f).includes("@vercel/blob"), `${f} must use api/_store.ts`);
}
assert.match(read("../api/_store.ts"), /consistency: "strong"/);

console.log("netlify temporary host: all passed");
