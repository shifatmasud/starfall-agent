// Tool discovery architecture: Upsy nested apps + custom MCP servers must
// be known to Live/deterministic router/executor with stable identity.
// Decision 2 is never used for tool discovery/routing/calling.
import assert from "node:assert/strict";
import { Dispatcher } from "../src/dispatcher.ts";
import { buildLiveDeclarations, buildCapabilitySummary } from "../src/live-tools.ts";
import { buildCloudToolIndex } from "../src/tool-index.ts";
import { candidatesFromServers, candidateId } from "../src/tool-candidates.ts";

const realFetch = globalThis.fetch;
let fetchCalls = [];
globalThis.fetch = async (url, init) => {
  fetchCalls.push({ url: String(url), body: init?.body });
  throw new Error("tool routing must not call Decision/model fetch");
};
function makeDispatcher(candidates, executed, events = []) {
  return new Dispatcher({
    apiKey: async () => "mock-key",
    candidates: () => candidates,
    contextText: () => "Memory summary: none.",
    executeTool: async (c, args) => {
      executed.push({ id: c.id, serverId: c.serverId, tool: c.tool, via: c.nested?.via, args });
      if (c.tool === "app_tools" && !args.app) return { result: [
        "- mcp-phone1: My phone, the user's own MCP server",
        "- github-app: GitHub, repositories and issues",
        "- notion-app: Notion, pages and databases",
      ].join("\n") };
      if (c.tool === "app_tools" && args.app === "mcp-phone1") return { result: JSON.stringify([
        { name: "phone_status", description: "Phone state", inputSchema: { type: "object", properties: {} } },
        { name: "phone_click", description: "Click a target on the phone", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
      ]) };
      if (c.tool === "app_tools" && args.app === "github-app") return { result: JSON.stringify([
        { name: "create_issue", description: "Create a GitHub issue", inputSchema: { type: "object", properties: { repo: { type: "string" }, title: { type: "string" } }, required: ["repo", "title"] } },
      ]) };
      if (c.tool === "app_tools") return { result: "[]" };
      return { result: "ok" };
    },
    executeInternal: async (action, intent) => {
      executed.push({ tool: action, args: intent.args });
      return { result: "internal ok" };
    },
    onEvent: (e) => events.push(e),
    onCycles: () => {},
  });
}
const upsyBase = [
  { serverId: "upsy-mcp", serverName: "Upsy", tool: "app_tools", description: "List Upsy apps and their tools", inputSchema: { type: "object", properties: { app: { type: "string" } } }, destructive: false },
  { serverId: "upsy-mcp", serverName: "Upsy", tool: "app_call", description: "Run a Upsy app tool", inputSchema: { type: "object", properties: { app: { type: "string" }, tool: { type: "string" }, arguments: { type: "object" } }, required: ["app", "tool"] }, destructive: false },
];

// 1) Exact reported flow: deterministic router chooses nested phone tool, schema is
// injected, Live execute_chosen must retain nested routing identity.
{
  fetchCalls = [];
  const executed = [];
  const d = makeDispatcher(upsyBase, executed);
  const choice = await d.chooseTool({
    text: "use Upsy to control my phone and tap Home",
    args: { text: "Home" }, source: "live", heardAt: Date.now(),
  });
  assert.equal(choice.tool, "phone_click");
  assert.ok(choice.id?.includes("mcp-phone1"), `chosen id must carry nested app identity: ${choice.id}`);
  assert.equal(choice.serverId, "upsy-mcp");
  assert.equal(choice.decisionUsed, false);
  assert.equal(fetchCalls.length, 0);
  const out = await d.runLiveToolCall(choice.id, { text: "Home" }, "tap Home on my phone");
  assert.equal(out.status, "done");
  const call = executed.find((x) => x.tool === "phone_click");
  assert.ok(call, `nested phone_click must execute: ${JSON.stringify(executed)}`);
  assert.equal(call.via, "app_call");
  assert.deepEqual(call.args, { app: "mcp-phone1", tool: "phone_click", arguments: { text: "Home" } });
}

// 2) Direct execute_chosen by bare nested name expands discovery itself.
{
  fetchCalls = [];
  const executed = [];
  const d = makeDispatcher(upsyBase, executed);
  const out = await d.runLiveToolCall("phone_status", {}, "check my phone through Upsy");
  assert.equal(out.status, "done");
  assert.ok(executed.some((x) => x.tool === "phone_status" && x.via === "app_call"));
  assert.equal(fetchCalls.length, 0, "nested status uses no Decision/model fetch");
}

// 3) Non-phone Upsy apps are discoverable by app name/intent, not only phone.
{
  const executed = [];
  const d = makeDispatcher(upsyBase, executed);
  const choice = await d.chooseTool({
    text: "create a GitHub issue in starfall-agent titled Discovery bug",
    args: { repo: "starfall-agent", title: "Discovery bug" },
    source: "live", heardAt: Date.now(),
  });
  assert.equal(choice.tool, "create_issue");
  assert.ok(choice.id?.includes("github-app"));
  const out = await d.runLiveToolCall(choice.id,
    { repo: "starfall-agent", title: "Discovery bug" }, "create GitHub issue");
  assert.ok(out.status === "done" || out.result, JSON.stringify(out));
  assert.ok(executed.some((x) => x.tool === "create_issue" && x.via === "app_call"));
}

// 4) Custom MCP known tools are candidates even while reconnecting, with
// stable server identity; duplicate tool names route to chosen server.
{
  const servers = [
    { id: "custom-a", name: "Alpha Custom", url: "https://alpha.example/mcp", paused: false, status: "connecting", scopes: ["read", "click"], tools: [
      { name: "search", description: "Alpha search", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }, scope: "read", allowed: true },
    ] },
    { id: "custom-b", name: "Beta Custom", url: "https://beta.example/mcp", paused: false, status: "connected", scopes: ["read"], tools: [
      { name: "search", description: "Beta search", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }, scope: "read", allowed: true },
    ] },
    { id: "preset", name: "BrowserPod (browser)", url: "", paused: false, status: "not-tested", scopes: ["read"], tools: [] },
  ];
  const candidates = candidatesFromServers(servers);
  assert.equal(candidates.length, 2, "known custom tools must not vanish while reconnecting");
  assert.notEqual(candidateId(candidates[0]), candidateId(candidates[1]));
  fetchCalls = [];
  const executed = [];
  const d = makeDispatcher(candidates, executed);
  const out = await d.runLiveToolCall(candidateId(candidates[0]), { query: "hello" }, "search Alpha Custom for hello");
  assert.equal(out.status, "done");
  assert.equal(executed[0].serverId, "custom-a");
  assert.equal(fetchCalls.length, 0, "custom call uses no Decision/model fetch");
}

// 5) Live capability summary/declarations name connected custom + nested
// capability compactly and instruct propose_action instead of unavailable.
{
  const candidates = [
    ...upsyBase,
    { serverId: "custom-a", serverName: "Alpha Custom", tool: "alpha_lookup", description: "Lookup Alpha", inputSchema: { type: "object" }, destructive: false },
    { serverId: "upsy-mcp", serverName: "Upsy · My phone", tool: "phone_status", description: "Phone state", inputSchema: { type: "object" }, destructive: false, nested: { app: "mcp-phone1", appName: "My phone", via: "app_call" } },
  ];
  const summary = buildCapabilitySummary(candidates);
  assert.match(summary, /Alpha Custom/);
  assert.match(summary, /My phone/);
  assert.match(summary, /propose_action/);
  assert.ok(summary.length <= 700, `capability summary too long: ${summary.length}`);
  const declarations = buildLiveDeclarations(candidates, summary);
  assert.match(declarations[0].description, /custom|Alpha Custom/i);
  assert.match(declarations[0].description, /Upsy app/i);
}

// 6) Cloud index preserves nested identity and strips URLs/secrets.
{
  const cloud = buildCloudToolIndex([{
    serverId: "upsy-mcp", serverName: "Upsy · My phone", tool: "phone_status",
    description: "Phone at https://private.example.ts.net/mcp token=abc123",
    inputSchema: { type: "object" }, destructive: false,
    nested: { app: "mcp-phone1", appName: "My phone", via: "app_call" },
  }]);
  assert.equal(cloud.cards[0].app, "mcp-phone1");
  assert.equal(cloud.cards[0].appName, "My phone");
  assert.ok(cloud.cards[0].id.includes("mcp-phone1"));
  assert.ok(!/private\.example|abc123|token=/i.test(JSON.stringify(cloud)));
}

// 7) Truly unavailable suggested tool clarifies plainly after discovery.
{
  const executed = [];
  const d = makeDispatcher(upsyBase, executed);
  const choice = await d.chooseTool({
    text: "use the frobnicate custom tool", suggestedTool: "frobnicate",
    source: "live", heardAt: Date.now(),
  });
  assert.ok("clarify" in choice);
  assert.match(choice.clarify, /checked|not available|isn't available/i);
  assert.ok(!executed.some((x) => x.tool === "frobnicate"));
}

// 8) Ambiguous deterministic route clarifies; Decision never tie-breaks.
{
  fetchCalls = [];
  const executed = [];
  const candidates = [
    { serverId: "custom-a", serverName: "Alpha", tool: "search_records", description: "Search records", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }, destructive: false },
    { serverId: "custom-b", serverName: "Beta", tool: "search_records", description: "Search records", inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] }, destructive: false },
  ];
  const d = makeDispatcher(candidates, executed);
  const choice = await d.chooseTool({
    text: "search records for hello", args: { query: "hello" },
    source: "live", heardAt: Date.now(),
  });
  assert.ok("clarify" in choice, JSON.stringify(choice));
  assert.match(choice.clarify, /Alpha|Beta|Which one/i);
  assert.equal(fetchCalls.length, 0);
  assert.equal(executed.length, 0);
}

globalThis.fetch = realFetch;
console.log("tool discovery mock tests passed (8)");
