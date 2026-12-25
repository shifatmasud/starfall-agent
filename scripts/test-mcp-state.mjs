// Mock-only MCP state tests. No network, credentials, or real connector.
import assert from "node:assert/strict";
import {
  isLatestConnectionAttempt,
  mergeLoadedServers,
  mergeSyncedServer,
  patchServer,
  upsertUpsyServer,
  upsyDisplayStatus,
  connectedWithoutTools,
} from "../src/mcp-state.ts";

const server = (patch = {}) => ({
  id: "phone",
  name: "Phone",
  url: "https://mock.invalid/mcp",
  token: "",
  headers: "",
  proxyUrl: "",
  scopes: ["read", "click"],
  paused: false,
  status: "not-tested",
  tools: [],
  note: "",
  ...patch,
});
const tool = { name: "mock_read", description: "", inputSchema: {}, scope: "read", allowed: true };

// Manual success before deferred hydration must not flip to Not connected.
{
  const live = server({ status: "connected", tools: [tool], note: "Ready" });
  const loaded = server({ status: "not-tested", tools: [] });
  const [merged] = mergeLoadedServers([live], [loaded]);
  assert.equal(merged.status, "connected");
  assert.equal(merged.tools.length, 1);
}

// OAuth token arriving before saved URL hydration keeps token + connecting,
// fills URL from persistence, and is ready for the startup reconnect.
{
  const live = server({ url: "", token: "mock-token", status: "connecting" });
  const loaded = server({ token: "" });
  const [merged] = mergeLoadedServers([live], [loaded]);
  assert.equal(merged.url, "https://mock.invalid/mcp");
  assert.equal(merged.token, "mock-token");
  assert.equal(merged.status, "connecting");
}

// Connector added before hydration is retained.
{
  const added = server({ id: "custom", status: "connected", tools: [tool] });
  const merged = mergeLoadedServers([added], [server()]);
  assert.equal(merged.find((x) => x.id === "custom")?.status, "connected");
}

// Only the newest connection attempt may write status. A stale auto-reconnect
// failure resolving after manual success is ignored by the caller guard.
{
  const attempts = new Map([["phone", 2]]);
  assert.equal(isLatestConnectionAttempt(attempts, "phone", 1), false);
  assert.equal(isLatestConnectionAttempt(attempts, "phone", 2), true);
  let servers = [server({ status: "connected", tools: [tool] })];
  if (isLatestConnectionAttempt(attempts, "phone", 1)) {
    servers = patchServer(servers, "phone", { status: "unreachable" });
  }
  assert.equal(servers[0].status, "connected");
}

// Account sync with the same connection identity preserves live status/tools.
{
  const current = server({ status: "connected", tools: [tool], note: "Ready", route: "direct" });
  const remote = { ...server({ tools: [] }), updatedAt: 2 };
  const { server: merged, needsReconnect } = mergeSyncedServer(current, remote);
  assert.equal(merged.status, "connected");
  assert.equal(merged.tools.length, 1);
  assert.equal(needsReconnect, false);
}

// Changed synced identity is Connecting + reconnect, never a false success or
// a dead Not connected state.
{
  const current = server({ status: "connected", tools: [tool] });
  const remote = { ...server({ url: "https://mock.invalid/other", tools: [] }), updatedAt: 3 };
  const { server: merged, needsReconnect } = mergeSyncedServer(current, remote);
  assert.equal(merged.status, "connecting");
  assert.equal(needsReconnect, true);
}

// Upsy sign-in creates the MCP server; repeating with same credential keeps
// the already-connected session instead of resetting it.
{
  const candidate = server({ id: "upsy-mcp", name: "Upsy", url: "https://upsy.ai/connect", token: "mock" });
  let servers = upsertUpsyServer([], candidate);
  assert.equal(servers[0].status, "connecting");
  servers = patchServer(servers, "upsy-mcp", { status: "connected", tools: [tool] });
  servers = upsertUpsyServer(servers, candidate);
  assert.equal(servers[0].status, "connected");
  assert.equal(servers[0].tools.length, 1);
}

// Saved Upsy credential never displays Not connected during hydration.
assert.equal(upsyDisplayStatus(true, undefined), "Connecting…");
assert.equal(upsyDisplayStatus(true, "not-tested"), "Connecting…");
assert.equal(upsyDisplayStatus(true, "connected"), "Connected");
assert.equal(upsyDisplayStatus(false, undefined), "Not connected");
assert.equal(upsyDisplayStatus(true, "unreachable"), "Can't reach");
// Regression 2026-12-26: connected with 0 tools rediscoveries on sync,
// never preserved as a green 0-action state.
assert.equal(connectedWithoutTools(server({ status: "connected", tools: [] })), true);
assert.equal(connectedWithoutTools(server({ status: "connected", tools: [tool] })), false);
{
  const current = server({ status: "connected", tools: [], note: "Connected, but no actions found." });
  const remote = { ...server({ tools: [] }), updatedAt: 4 };
  const { server: merged, needsReconnect } = mergeSyncedServer(current, remote);
  assert.equal(needsReconnect, true);
  assert.equal(merged.status, "connecting");
}
console.log("mock MCP state tests: 9 passed");
