// Backend all server cloud, GitHub OAuth (Shifat 2026-12-21):
// memory, schedules, chat history, MCP, Gemini key — one server home.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// Server endpoints exist for every backend piece.
for (const f of ["../api/upsy.ts", "../api/gemini.ts", "../api/connector.ts",
  "../api/_decide.ts", "../api/account.ts", "../api/automation.ts", "../api/cron/_run.ts"]) {
  assert.equal(existsSync(new URL(f, import.meta.url)), true, f);
}
// Account payload carries memory + schedules + thread + connectors.
const account = read("../api/account.ts");
for (const field of ["records", "schedules", "thread", "connectors"]) {
  assert.ok(account.includes(field), `account ${field}`);
}
// Gemini key: stored encrypted server-side, ephemeral Live token minted
// server-side, Decision runs server-side with the stored key.
const gemini = read("../api/gemini.ts");
assert.match(gemini, /encryptSecret\(key\)/);
assert.match(gemini, /live-token/);
assert.ok(!/json\(\{[^}]*key:/.test(gemini), "key never returned");
assert.match(read("../api/_decide.ts"), /byokEnc/);
// MCP: generic connectors proxied with stored credential, Upsy canonical.
assert.match(read("../api/connector.ts"), /decryptSecret\(server\.tokenEnc\)/);
assert.match(read("../api/upsy.ts"), /freshUpsyAccess/);
// Browser: no Upsy secret names, key sentinel instead of key for Decision.
const app = read("../src/App.tsx");
assert.ok(!/upsy-api-key|upsy-oauth-token/.test(app.replace(/removeSecret\("upsy-[^"]+"\)/g, "")),
  "only legacy purge may name old client secrets");
assert.match(read("../src/gemini.ts"), /SERVER_KEY/);
assert.match(read("../src/mcp.ts"), /serverSide/);

// Vercel ROI features: Fluid + Blob + Cron already server path; Sandbox
// is an internal signed-in code runner, never a default connector.
const vercel = JSON.parse(read("../vercel.json"));
assert.equal(vercel.fluid, true);
assert.equal(vercel.functions["api/**/*.ts"].maxDuration, 300);
// Daily executor backup + daily Chromium Lite template pre-provision.
assert.deepEqual(vercel.crons, [
  { path: "/api/cron/run", schedule: "0 3 * * *" },
  { path: "/api/cron", schedule: "30 3 * * *" },
]);
assert.match(read("../.github/workflows/starfall-cron.yml"), /\*\/5 \* \* \* \*/);
assert.match(read("../api/_account.ts"), /_store\.js/); // vault via adapter: Vercel Blob final, Netlify Blobs temporary
assert.match(read("../api/_store.ts"), /@vercel\/blob/);
assert.match(read("../api/_store.ts"), /@netlify\/blobs/);
assert.equal(existsSync(new URL("../api/_sandbox.ts", import.meta.url)), true);
const sandbox = read("../api/_sandbox.ts");
assert.match(sandbox, /readSession/);
assert.match(sandbox, /networkPolicy: "deny-all"/);
assert.match(sandbox, /persistent: false/);
assert.match(sandbox, /timeout: 60_000/);
assert.ok(!/process\.env\.(?!VERCEL)/.test(sandbox), "no app secrets into sandbox");
assert.match(read("../src/app-tools.ts"), /internal_run_code/);
assert.match(app, /case "internal_run_code"/);
assert.match(app, /park\("run code in the cloud sandbox"\)/);

// Vercel Hobby hard limit: at most 12 Serverless Functions per
// deployment (deploy of dd79ea4 failed with 20). Endpoint files are
// api/**/*.ts without a leading underscore; auth/cron/decide/sandbox
// share functions via vercel.json rewrites, public URLs unchanged.
const endpoints = readdirSync(new URL("../api", import.meta.url),
  { recursive: true })
  .filter((f) => String(f).endsWith(".ts")
    && !String(f).split("/").pop().startsWith("_"));
assert.ok(endpoints.length <= 12,
  `too many serverless functions (${endpoints.length}): ${endpoints}`);
assert.deepEqual(vercel.rewrites.map((r) => r.source), [
  "/api/auth/:route", "/api/cron/run", "/api/decide", "/api/sandbox",
]);

console.log("test-backend: ok");
