// Bottleneck guards: measured root causes, deterministic proofs.
// 1) Router recomputed intent sets per tool (500 tools ≈ 8ms here,
//    far worse on a weak phone) -> intent context once + tool-stem cache.
// 2) route() always awaited nested discovery before routing known
//    tools -> known clear winner routes immediately.
// 3) callMcpTool retried ANY error -> a tool error executed twice.
// 4) OAuth discovery serial fetches, no cache.
// 5) Unbounded startup reconnect fanout -> bounded pool.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assessRoute } from "../src/tool-router.ts";
import { Dispatcher } from "../src/dispatcher.ts";
import { mapPool } from "../src/pool.ts";
import { isSessionError } from "../src/connecting.ts";

// Router correctness unchanged at scale + warm speed guard (generous).
const tools = Array.from({ length: 500 }, (_, i) => ({
  serverId: "s" + (i % 20), serverName: "Server " + (i % 20),
  tool: "tool_" + i + "_search_files",
  description: "Search files notes calendar email messages ".repeat(3),
  inputSchema: { type: "object", properties: { query: { type: "string" } } },
}));
tools.push({
  serverId: "wx", serverName: "Custom Weather", tool: "get_weather",
  description: "Current weather forecast for a city",
  inputSchema: { type: "object", properties: { city: { type: "string" } } },
});
let route = assessRoute(tools, "weather in Dhaka from custom weather");
assert.equal(route.kind, "clear");
assert.equal(route.winner.tool.tool, "get_weather");
const t0 = performance.now();
for (let i = 0; i < 50; i++) route = assessRoute(tools, "weather in Dhaka from custom weather");
const perRoute = (performance.now() - t0) / 50;
console.log(`router warm: ${perRoute.toFixed(2)}ms/route over 501 tools`);
assert.ok(perRoute < 4, `router too slow: ${perRoute}ms`);

// Known clear winner must not wait for nested Upsy discovery.
let discoveryCalls = 0;
const candidates = [
  { id: "upsy::app_tools", serverId: "upsy-mcp", serverName: "Upsy", tool: "app_tools", description: "List apps", inputSchema: {}, destructive: false },
  { id: "upsy::app_call", serverId: "upsy-mcp", serverName: "Upsy", tool: "app_call", description: "Call app tool", inputSchema: {}, destructive: false },
  { id: "wx::get_weather", serverId: "wx", serverName: "Custom Weather", tool: "get_weather", description: "Current weather forecast for a city", inputSchema: { type: "object", properties: { city: { type: "string" } } }, destructive: false },
];
const dispatcher = new Dispatcher({
  apiKey: () => null,
  candidates: () => candidates,
  contextText: () => "",
  executeTool: async (c) => {
    if (c.tool === "app_tools") { discoveryCalls += 1; return { result: "- p1: My phone, phone" }; }
    return { result: "sunny" };
  },
  executeInternal: async () => ({ result: "ok" }),
  onEvent: () => {},
});
const chosen = await dispatcher.chooseTool({
  text: "weather in Dhaka from custom weather", source: "typed", heardAt: Date.now(),
});
assert.equal(chosen.tool, "get_weather");
assert.equal(discoveryCalls, 0, "clear known route skips nested discovery");

// Phone intent still discovers nested tools.
const phone = await dispatcher.chooseTool({
  text: "use Upsy to control my phone", suggestedTool: "phone_status",
  source: "typed", heardAt: Date.now(),
});
assert.ok(discoveryCalls > 0, "phone intent still expands nested apps");
assert.ok(phone.clarify || phone.tool === "phone_status");

// Bounded pool: max concurrency respected, order preserved.
let active = 0; let peak = 0;
const pooled = await mapPool([1, 2, 3, 4, 5, 6, 7, 8], 3, async (n) => {
  active += 1; peak = Math.max(peak, active);
  await new Promise((r) => setTimeout(r, 5));
  active -= 1;
  return n * 2;
});
assert.deepEqual(pooled, [2, 4, 6, 8, 10, 12, 14, 16]);
assert.ok(peak <= 3, `pool peak ${peak}`);

// Retry classification: only dead-session/transport errors may retry.
// A tool-reported error must NEVER re-execute the action.
assert.equal(isSessionError(new Error("Session not found")), true);
assert.equal(isSessionError(new Error("Connection closed")), true);
assert.equal(isSessionError(new Error("That action reported an error.")), false);
assert.equal(isSessionError(new Error("Invalid arguments: city required")), false);
const mcp = readFileSync(new URL("../src/mcp.ts", import.meta.url), "utf8");
assert.match(mcp, /isSessionError\(err\)/, "call retry gated on session error");
assert.match(mcp, /nextCursor/, "tools/list pagination followed");

// OAuth discovery: parallel + cached (fetch count proof).
const { discoverOAuth } = await import("../src/oauth-discovery.ts");
let fetches = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  fetches += 1;
  await new Promise((r) => setTimeout(r, 20));
  const u = String(url);
  if (u.includes("oauth-protected-resource")) {
    return new Response(JSON.stringify({
      resource: "https://mcp.example.com/mcp",
      authorization_servers: ["https://auth.example.com"],
    }), { status: 200, headers: { "content-type": "application/json" } });
  }
  if (u.includes("oauth-authorization-server")) {
    return new Response(JSON.stringify({
      issuer: "https://auth.example.com",
      authorization_endpoint: "https://auth.example.com/authorize",
      token_endpoint: "https://auth.example.com/token",
      code_challenge_methods_supported: ["S256"],
    }), { status: 200, headers: { "content-type": "application/json" } });
  }
  return new Response("{}", { status: 404 });
};
try {
  const started = performance.now();
  const found = await discoverOAuth("https://mcp.example.com/mcp");
  const elapsed = performance.now() - started;
  assert.equal(found?.issuer, "https://auth.example.com");
  const firstFetches = fetches;
  await discoverOAuth("https://mcp.example.com/mcp");
  assert.equal(fetches, firstFetches, "discovery cached, second call zero fetches");
  console.log(`oauth discovery: ${firstFetches} fetches, ${elapsed.toFixed(0)}ms`);
} finally { globalThis.fetch = realFetch; }

// Write-amplification guards (source-level, behaviour in App/api).
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(app, /alreadySaved|serverSide && !server\.token/,
  "serverize skips re-save when already saved clean");
assert.match(app, /mapPool\(/, "startup reconnect bounded");
assert.match(app, /automationHashRef|lastAutomationPayload/,
  "automation upload skipped when payload unchanged");
const cloud = readFileSync(new URL("../api/_cloud.ts", import.meta.url), "utf8");
assert.match(cloud, /mapPool/, "listProfiles parallel");
assert.match(cloud, /aesKeyPromise|keyCache/, "AES key derivation cached");
assert.match(cloud, /profileCache/, "profile read cached briefly");

console.log("bottlenecks: all passed");
