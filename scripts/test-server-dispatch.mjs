// Full-server law (Shifat, 2026-12-22 09:37 Dhaka): signed-in
// routing/discovery/execution runs on the server, so background
// schedules/agents keep working with his machine/browser off.
// Browser = mic/speaker/render/input/cache only. This test runs the
// server dispatch core with NO browser at all (machine-off proof).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { routeAndExecuteServer, candidatesFromProfile } from "../api/_dispatch.ts";

const profile = {
  servers: [
    {
      id: "wx", name: "Custom Weather", url: "https://wx.example.com/mcp",
      scopes: ["read"], paused: false,
      tools: [{
        name: "get_weather", description: "Current weather forecast for a city",
        scope: "read", allowed: true,
        inputSchema: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
      }],
    },
    {
      id: "upsy", name: "Upsy", url: "https://upsy.ai/connect",
      scopes: ["read", "click", "type", "send", "delete"], paused: false,
      tools: [
        { name: "app_tools", description: "List Upsy apps", scope: "read", allowed: true },
        { name: "app_call", description: "Call a Upsy app tool", scope: "click", allowed: true },
      ],
    },
    {
      id: "mail", name: "Mail", url: "https://mail.example.com/mcp",
      scopes: ["read", "send"], paused: false,
      tools: [{
        name: "send_message", description: "Send a message",
        scope: "send", allowed: true,
        inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      }],
    },
  ],
};

const calls = [];
const call = async (server, tool, args) => {
  calls.push({ server: server.id, tool, args });
  if (tool === "app_tools" && !args.app) {
    return "- p1: My phone, the user's own MCP server\n- gh: GitHub, repositories and issues";
  }
  if (tool === "app_tools" && args.app === "p1") {
    return JSON.stringify([
      { name: "phone_status", description: "Phone state", inputSchema: { type: "object", properties: {} } },
    ]);
  }
  if (tool === "app_call") return "phone ok";
  return "sunny in Dhaka";
};

// Machine off: custom header-auth server routed + executed server-side,
// arguments planned from intent (never empty {}).
let out = await routeAndExecuteServer(profile, "weather in Dhaka from custom weather", { call });
assert.equal(out.kind, "done", JSON.stringify(out));
assert.equal(out.tool, "get_weather");
assert.deepEqual(calls.at(-1).args, { city: "Dhaka" });

// Nested Upsy discovery + execution server-side.
out = await routeAndExecuteServer(profile, "use Upsy to control my phone", {
  call, suggestedTool: "phone_status",
});
assert.equal(out.kind, "done", JSON.stringify(out));
assert.equal(out.tool, "phone_status");
assert.equal(calls.at(-1).tool, "app_call");
assert.equal(calls.at(-1).args.tool, "phone_status");

// Destructive never runs silently in background: confirm gate.
const before = calls.length;
out = await routeAndExecuteServer(profile, "send message hello on mail", { call });
assert.equal(out.kind, "needs_confirmation", JSON.stringify(out));
assert.equal(calls.length, before, "nothing executed before yes");
// Trusted schedule may run it.
out = await routeAndExecuteServer(profile, "send message hello on mail", { call, trusted: true });
assert.equal(out.kind, "done", JSON.stringify(out));

// Conversation routes to no tool; ambiguous clarifies, never guesses.
out = await routeAndExecuteServer(profile, "hello how are you", { call });
assert.equal(out.kind, "none");

// Candidates carry schemas + stable identity, no secrets.
const cands = candidatesFromProfile(profile);
assert.ok(cands.some((c) => c.tool === "get_weather" && c.inputSchema));
assert.ok(!JSON.stringify(cands).match(/tokenEnc|headersEnc|Authorization/));

// Wiring: cron + signed-in endpoint use the server core; docs state law.
const cron = readFileSync(new URL("../api/cron/_run.ts", import.meta.url), "utf8");
assert.match(cron, /routeAndExecuteServer/, "cron executes via server dispatch");
assert.ok(!/mcpCall\(chosen\.server, chosen\.tool, \{\}\)/.test(cron),
  "cron no longer calls tools with empty args");
const connector = readFileSync(new URL("../api/connector.ts", import.meta.url), "utf8");
assert.match(connector, /action === "dispatch"/, "signed-in dispatch endpoint");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(app, /api\/connector\?action=dispatch/,
  "signed-in typed lane routes on the server");
const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
assert.match(readme, /Full server side/i, "docs state full-server law");
assert.match(readme, /machine (is )?off/i, "docs state machine-off behaviour");

console.log("server-dispatch: all passed");
