import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { API_CATALOG, apiCallGate, apiCallUrl } from "../src/api-catalog.ts";

const routes = readdirSync(new URL("../api", import.meta.url))
  .filter((f) => f.endsWith(".ts") && !f.startsWith("_"))
  .map((f) => `/api/${f.replace(/\.ts$/, "")}`);
for (const r of routes) assert.ok(API_CATALOG.some((e) => e.route === r || e.route.startsWith(r + "/") || r.startsWith(e.route)), `catalog missing ${r}`);
assert.equal(apiCallGate("/api/account", "GET", null).risk, "read");
assert.equal(apiCallGate("/api/account", "DELETE", null).risk, "confirm");
assert.equal(apiCallGate("/api/computer", "POST", { action: "browser_read" }).risk, "read");
assert.equal(apiCallGate("/api/computer", "POST", { action: "delete" }).risk, "confirm");
assert.equal(apiCallGate("/api/gemini", "POST", { key: "x" }).risk, "refuse");
assert.equal(apiCallGate("/api/cron", "POST", {}).risk, "refuse");
assert.equal(apiCallGate("https://evil.example", "GET", null).risk, "refuse");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
for (const t of ["internal_api_catalog", "internal_api_call", "internal_ai_settings", "internal_chatgpt", "internal_chats"]) assert.ok(app.includes(t), t);
assert.equal(apiCallUrl("/api/automation"),"/api/automation?mode=github");
assert.equal(apiCallUrl("/api/memory?vault=abc"),"/api/memory?mode=github");
assert.equal(apiCallUrl("/api/account"),"/api/account");
// Voice ChatGPT disconnect/status + api_call honesty (audit 2027-01-02):
// no unbounded fetch, no success claim when the server call failed.
assert.ok(!app.includes('await fetch("/api/chatgpt", { method: "DELETE" })'), "voice disconnect unbounded");
assert.ok(app.includes("ChatGPT could not disconnect just now. It is still connected"), "voice disconnect honest failure");
assert.ok(!app.includes('await fetch(apiCallUrl(route)'), "api_call unbounded");
console.log("api control ok");
