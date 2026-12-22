// Mock-only dispatch tests: Live + deterministic router own tools.
// Decision 2 is out of discovery/routing/calling entirely — global
// fetch is counted and must stay at zero for every tool lane.
import assert from "node:assert/strict";
import { Dispatcher } from "../src/dispatcher.ts";
import {
  buildLiveDeclarations, estimateDeclarationTokens, LIVE_DECLARATION_LIMIT,
} from "../src/live-tools.ts";
import {
  buildCloudToolIndex, buildToolIndex, estimateTokens, retrieveTools,
} from "../src/tool-index.ts";
import { assessRoute } from "../src/tool-router.ts";
import { APP_TOOL_DESCRIPTIONS } from "../src/app-tools.ts";

const realFetch = globalThis.fetch;
let fetchCalls = 0;
globalThis.fetch = async () => { fetchCalls += 1; throw new Error("network forbidden in dispatch tests"); };

const T = (serverName, tool, description, props = {}, destructive = false) => ({
  serverId: serverName.toLowerCase().replaceAll(" ", "-"),
  serverName, tool, description,
  inputSchema: {
    type: "object",
    properties: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { type: v }])),
    required: Object.keys(props),
  },
  destructive,
});

function makeDispatcher(candidates, executed, events = [], executeTool) {
  return new Dispatcher({
    candidates: () => candidates,
    executeTool: executeTool ?? (async (c, args) => {
      executed.push({ tool: c.tool, server: c.serverName, args });
      return { result: "ok" };
    }),
    executeInternal: async (action, intent) => {
      executed.push({ tool: action, args: intent.args });
      return { result: "internal ok" };
    },
    onEvent: (e) => events.push(e),
  });
}

// A/B benchmark: deterministic router vs old Decision-as-gate.
// Clear cases must route locally; ambiguous must clarify; chat = none.
{
  const tools = [
    T("Upsy", "browser_navigate", "Navigate browser to a URL or go back", { url: "string" }),
    T("Upsy", "files_search", "Search files by meaning", { query: "string" }),
    T("Upsy", "drive_search", "Search Google Drive files", { query: "string" }),
    T("Upsy", "search_threads", "Search Gmail email threads", { query: "string" }),
    T("Upsy", "calendar_list_events", "List calendar events"),
    T("Upsy", "calendar_create_event", "Create calendar event", { title: "string", start: "string", end: "string" }),
    T("Upsy", "slack_send_message", "Send a Slack message to a channel", { channel_id: "string", message: "string" }, true),
    T("Upsy", "telegram_send_message", "Send a Telegram message", { chat_id: "string", message: "string" }, true),
    T("Upsy", "gmail_send_message", "Send an email with Gmail", { to: "string", subject: "string", body: "string" }, true),
    T("Upsy · My phone", "phone_status", "Check Android phone status and current screen"),
    T("Upsy · My phone", "phone_click", "Tap or click a target on the phone screen", { text: "string" }),
    T("Upsy · My phone", "phone_screenshot", "Take a screenshot of the phone screen"),
    T("Weather Custom", "weather_current", "Get current weather for a city", { city: "string" }),
    T("Billing Custom", "invoice_create", "Create an invoice for a customer", { customer: "string", amount: "number" }, true),
    T("Notes Custom", "note_search", "Search personal notes", { query: "string" }),
    ...Object.entries(APP_TOOL_DESCRIPTIONS).map(([tool, description]) => T("Starfall", tool, description)),
    ...Array.from({ length: 80 }, (_, i) => T("Upsy", `other_tool_${i}`, `Unrelated connected app action ${i}`)),
  ];
  const clear = [
    ["search about google.com", "browser_navigate"],
    ["open google.com", "browser_navigate"],
    ["search my files for passport", "files_search"],
    ["find the email from Ana about rent", "search_threads"],
    ["what is on my calendar tomorrow", "calendar_list_events"],
    ["create a calendar event called Demo tomorrow", "calendar_create_event"],
    ["use Upsy to control my phone", "phone_status"],
    ["tap Home on my phone", "phone_click"],
    ["screenshot my phone", "phone_screenshot"],
    ["what is the weather in Dhaka", "weather_current"],
    ["create an invoice for Acme", "invoice_create"],
    ["search my notes for Starfall", "note_search"],
    ["make the theme dark", "internal_theme"],
    ["show connectors", "internal_connectors_list"],
    ["send hello on Slack", "slack_send_message"],
  ];
  const t0 = Date.now();
  for (const [text, want] of clear) {
    const route = assessRoute(tools, text);
    assert.equal(route.kind, "clear", `${text} must be clear, got ${route.kind} ${JSON.stringify(route.ranked.slice(0, 3).map((x) => [x.tool.tool, x.score]))}`);
    assert.equal(route.winner.tool.tool, want, text);
  }
  assert.equal(assessRoute(tools, "send hello").kind, "ambiguous");
  assert.equal(assessRoute(tools, "hello how are you").kind, "none");
  console.log(`router benchmark: ${clear.length}/${clear.length} clear, ambiguous+none correct, ${Date.now() - t0}ms local, model calls=0`);
}

// Clear typed/long-tail calls execute with zero model/network calls,
// including custom MCP and internal actions. No key concept exists here.
{
  const executed = []; const events = [];
  const d = makeDispatcher([
    T("Weather Custom", "weather_current", "Get current weather for a city", { city: "string" }),
    T("Upsy", "browser_navigate", "Navigate browser to a URL", { url: "string" }),
  ], executed, events);
  await d.run({ text: "what is the weather in Dhaka", args: { city: "Dhaka" }, source: "typed", heardAt: Date.now() });
  await d.run({ text: "search about google.com", source: "typed", heardAt: Date.now() });
  await d.run({ text: "make the theme dark", source: "typed", heardAt: Date.now() });
  assert.deepEqual(executed.map((x) => x.tool), ["weather_current", "browser_navigate", "internal_theme"]);
  assert.deepEqual(executed[1].args, { url: "https://www.google.com/search?q=google.com" });
  assert.equal(fetchCalls, 0);
}

// Ambiguous send clarifies and executes nothing — no Decision tie-break.
{
  const executed = []; const events = [];
  const d = makeDispatcher([
    T("Upsy", "slack_send_message", "Send a Slack message", { channel_id: "string", message: "string" }, true),
    T("Upsy", "telegram_send_message", "Send a Telegram message", { chat_id: "string", message: "string" }, true),
    T("Upsy", "gmail_send_message", "Send an email with Gmail", { to: "string", message: "string" }, true),
  ], executed, events);
  const out = await d.run({ text: "send hello", source: "typed", heardAt: Date.now() });
  assert.equal(executed.length, 0);
  assert.equal(out.needs_clarification, true);
  assert.match(out.question, /Which one/);
  assert.equal(fetchCalls, 0);
}

// Nested Upsy phone tools are discovered, routed locally, executed via app_call.
{
  const executed = []; const events = [];
  const nested = [
    T("Upsy", "app_tools", "Lists apps connected to Upsy"),
    T("Upsy", "app_call", "Runs one of an app's tools"),
  ];
  const d = makeDispatcher(nested, executed, events, async (c, args) => {
    executed.push({ tool: c.tool, via: c.nested?.via, args });
    if (c.tool === "app_tools" && !args.app) {
      return { result: "- github: GitHub, repos\n- mcp-phone1: My phone, the user's own MCP server" };
    }
    if (c.tool === "app_tools") return { result: JSON.stringify([
      { name: "phone_status", description: "Phone state", inputSchema: { type: "object" } },
      { name: "phone_click", description: "Click a target on the phone screen", inputSchema: { type: "object", properties: { text: { type: "string" } } } },
    ]) };
    return { result: "clicked" };
  });
  await d.run({ text: "use upsy to control my phone and tap home", args: { text: "Home" }, source: "live", heardAt: Date.now() });
  const call = executed.find((x) => x.tool === "phone_click");
  assert.ok(call, JSON.stringify(executed));
  assert.equal(call.via, "app_call");
  assert.deepEqual(call.args, { app: "mcp-phone1", tool: "phone_click", arguments: { text: "Home" } });
  assert.equal(fetchCalls, 0);
}

// Vague phone request = read-only phone_status, never a guessed tap.
{
  const executed = [];
  const d = makeDispatcher([
    T("Upsy", "app_tools", "Lists apps"), T("Upsy", "app_call", "Runs app tool"),
  ], executed, [], async (c, args) => {
    executed.push({ tool: c.tool, args });
    if (c.tool === "app_tools" && !args.app) return { result: "- mcp-phone1: My phone, x" };
    if (c.tool === "app_tools") return { result: JSON.stringify([
      { name: "phone_status", description: "Phone state", inputSchema: {} },
      { name: "phone_click", description: "Click target", inputSchema: {} },
    ]) };
    return { result: "screen on" };
  });
  await d.run({ text: "Use UPSY and use my phone.", source: "live", heardAt: Date.now() });
  assert.ok(executed.some((x) => x.tool === "phone_status"));
  assert.ok(!executed.some((x) => x.tool === "phone_click"));
}

// Argument planner still guards every lane; missing detail clarifies.
{
  const executed = [];
  const d = makeDispatcher([
    T("Upsy", "slack_send_message", "Send a Slack message", { channel_id: "string", message: "string" }, true),
  ], executed);
  const out = await d.run({
    text: "send a Slack message saying hello", args: { message: "hello" },
    source: "live", heardAt: Date.now(),
  });
  assert.equal(executed.length, 0);
  assert.equal(out.needs_clarification, true);
}

// chooseTool: router chooses, schema injected, decisionUsed always false.
{
  const executed = [];
  const candidates = [
    T("Upsy", "browser_navigate", "Navigate the browser to a URL or go back", { url: "string" }),
    ...Array.from({ length: 95 }, (_, i) => T("Upsy", `other_tool_${i}`, `Unrelated action ${i}`, { q: "string" })),
  ];
  const d = makeDispatcher(candidates, executed);
  const choice = await d.chooseTool({ text: "search about google.com", source: "live", heardAt: Date.now() });
  assert.equal(choice.tool, "browser_navigate");
  assert.equal(choice.decisionUsed, false);
  assert.ok(choice.schema.includes("url"));
  assert.equal(executed.length, 0, "choosing must not execute");
  const out = await d.runLiveToolCall(choice.id,
    { url: "https://www.google.com/search?q=google.com" }, "search about google.com");
  assert.equal(executed.length, 1);
  assert.ok(out.result);
  assert.equal(fetchCalls, 0);
}

// Live declarations stay compact; cloud index carries metadata only.
{
  const many = Array.from({ length: 96 }, (_, i) => T("Upsy",
    i === 0 ? "browser_navigate" : i === 1 ? "files_search" : `tool_${i}`,
    "A fairly long tool description that explains when and how to use this connected app action in detail",
    { url: "string", query: "string", account: "string", limit: "integer" }));
  const declarations = buildLiveDeclarations(many);
  assert.ok(declarations.length <= LIVE_DECLARATION_LIMIT);
  const compactTokens = estimateDeclarationTokens(declarations);
  const allTokens = estimateDeclarationTokens(many.map((c) => ({
    name: c.tool, description: c.description, parameters: c.inputSchema,
  })));
  assert.ok(compactTokens < allTokens / 4);
  const cloud = buildCloudToolIndex(many);
  assert.ok(!JSON.stringify(cloud).includes("inputSchema"));
  const top = retrieveTools(many, "search about google.com", 16);
  assert.equal(top[0].tool.tool, "browser_navigate");
  console.log(`declaration tokens estimate: compact=${compactTokens} all96=${allTokens}; index cards=${estimateTokens(buildToolIndex(many).map((c) => c.card).join("\n"))}`);
}

assert.equal(fetchCalls, 0, "tool routing/calling must make zero model/network calls");
globalThis.fetch = realFetch;
console.log("dispatch deterministic-router mock tests passed");
