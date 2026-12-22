// Function-call latency: one model turn, one server trip, warm MCP session.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
const live = readFileSync(new URL("../src/live.ts", import.meta.url), "utf8");
const tools = readFileSync(new URL("../src/live-tools.ts", import.meta.url), "utf8");
// propose_action must execute one-shot signed-in, not choose->execute_chosen.
assert.ok(!app.includes("chooseOnly: true"), "propose still does choose round trip");
assert.ok(app.includes("one-shot"), "one-shot dispatch missing");
assert.ok(!live.includes("returns the chosen schema"), "stale two-turn instruction");
assert.ok(tools.includes("confirmed"), "propose confirmed arg missing");

// MCP session reuse: warm call = 1 HTTP trip, not initialize+initialized+call.
let trips = 0; let staleOnce = false;
globalThis.fetch = async (url, init) => {
  trips++;
  const body = JSON.parse(init.body);
  const session = init.headers["Mcp-Session-Id"];
  if (body.method === "tools/call" && staleOnce && session) {
    staleOnce = false;
    return new Response(JSON.stringify({ error: { message: "session expired" } }),
      { status: 404, headers: { "content-type": "application/json" } });
  }
  const payload = body.method === "initialize"
    ? { result: { protocolVersion: "2025-03-26" } }
    : body.method === "tools/call"
      ? { result: { content: [{ type: "text", text: "ok" }] } } : {};
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json", "mcp-session-id": "sess-1" },
  });
};
const { mcpCallServerWithOutputs, mcpWarmServer } = await import("../api/_mcp-call.ts");
const server = { id: "wx", name: "WX", url: "https://wx.example.com/mcp", scopes: ["read"], paused: false, tools: [] };
let t0 = Date.now();
await mcpCallServerWithOutputs(server, "get_weather", { city: "Dhaka" });
const coldTrips = trips;
trips = 0;
const out = await mcpCallServerWithOutputs(server, "get_weather", { city: "Dhaka" });
assert.equal(out.text, "ok");
assert.equal(trips, 1, `warm call trips=${trips}, want 1 (cold was ${coldTrips})`);
// Stale session: evict, re-init, retry once — still succeeds.
staleOnce = true; trips = 0;
const out2 = await mcpCallServerWithOutputs(server, "get_weather", { city: "Dhaka" });
assert.equal(out2.text, "ok");
assert.ok(trips <= 4, `stale retry trips=${trips}`);
// Warm is a no-op trip-wise when session cached.
trips = 0;
await mcpWarmServer(server);
assert.equal(trips, 0, "warm with cached session should not fetch");
console.log(`test-latency: ok coldTrips=${coldTrips} warmTrips=1 ms=${Date.now() - t0}`);
