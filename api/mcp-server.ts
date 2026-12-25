// Starfall as a remote MCP server — full platform access for other agents.
// Auth ONLY: OAuth 2.1 access token or API key, both as
// Authorization: Bearer <token>. No sync code, no cookie auth.
// Tools cover memory, chats, schedules, connectors + agent dispatch,
// Starfall's models, computer, and the full platform API (more than
// the UI exposes). Secrets are never returned or accepted; destructive
// calls need confirmed:true. Rate limited, size capped, nothing logged.
import { storeConfigured } from "./_store.js";
import { readSession, sessionCookie } from "./_auth.js";
import { automationVault, ensureAccount, syncAutomationFromAccount, writeAccount, type AccountData } from "./_account.js";
import { isDeploymentOwner, OWNER_ONLY_MESSAGE } from "./_owner.js";
import { selectMemories } from "./_context-assembly.js";
import { capMemoryRecords, memoryTokens, sanitizeMemoryRecord, tokenSimilarity } from "./_memory-policy.js";
import { authenticateMcp, createApiKey, listApiKeys, revokeApiKey, type McpIdentity } from "./_mcp-auth.js";
import { readProfile } from "./_cloud.js";
import { migrateUpsy, upsyConnected, UPSY_SERVER_ID } from "./_upsy.js";
import { parseSchedule } from "./_schedule.js";
import { looksSecret } from "./_secret.js";
import { fixMojibake } from "./_text.js";

const MAX_BYTES = 512 * 1024;
const hits = new Map<string, { count: number; resetAt: number }>();
const obj = (properties: Record<string, unknown>, required: string[] = []) =>
  ({ type: "object", properties, ...(required.length ? { required } : {}) });
const str = { type: "string" }, bool = { type: "boolean" };

export const MCP_TOOLS = [
  { name: "starfall_memory_recall", description: "Recall what Starfall remembers about a topic (ranked, memory-first).", inputSchema: obj({ query: str }, ["query"]) },
  { name: "starfall_memory_list", description: "List saved memories (id, kind, text).", inputSchema: obj({ limit: { type: "number" } }) },
  { name: "starfall_memory_remember", description: "Save a durable fact to Starfall memory. Never secrets.", inputSchema: obj({ kind: { type: "string", enum: ["profile", "preference", "routine", "person", "place", "episode", "correction"] }, text: str }, ["text"]) },
  { name: "starfall_memory_forget", description: "Forget a memory by id or matching text. Needs confirmed:true.", inputSchema: obj({ id: str, text: str, confirmed: bool }) },
  { name: "starfall_chats_list", description: "List past chats with titles and message counts.", inputSchema: obj({ limit: { type: "number" } }) },
  { name: "starfall_chats_search", description: "Search past chats by words.", inputSchema: obj({ query: str }, ["query"]) },
  { name: "starfall_schedule_list", description: "List Starfall schedules.", inputSchema: obj({}) },
  { name: "starfall_schedule_create", description: "Create a 24/7 cloud schedule from plain words.", inputSchema: obj({ words: str }, ["words"]) },
  { name: "starfall_schedule_update", description: "Pause/resume or delete a schedule by id. Delete needs confirmed:true.", inputSchema: obj({ id: str, enabled: bool, delete: bool, confirmed: bool }, ["id"]) },
  { name: "starfall_speak", description: "Queue a message for Starfall to speak to the person.", inputSchema: obj({ text: str }, ["text"]) },
  { name: "starfall_confirm", description: "Queue a yes/no question for the person.", inputSchema: obj({ question: str }, ["question"]) },
  { name: "starfall_connectors_list", description: "List connected MCP connectors and their tools (no secrets).", inputSchema: obj({}) },
  { name: "starfall_agent_run", description: "Ask Starfall's agent to do something with its connected hands (Upsy, phone, custom MCP). Risky actions need confirmed:true.", inputSchema: obj({ text: str, suggestedTool: str, args: { type: "object" }, confirmed: bool }, ["text"]) },
  { name: "starfall_model_ask", description: "Ask Starfall's model (Gemini Flash Lite text lane, memory-first) a question.", inputSchema: obj({ text: str }, ["text"]) },
  { name: "starfall_computer", description: "Starfall computer: status/list/read/write/delete/snapshot/restore/export/browser_read/browser_screenshot. Destructive needs confirmed:true.", inputSchema: obj({ action: str, path: str, text: str, url: str, label: str, id: str, confirmed: bool }, ["action"]) },
  { name: "starfall_account", description: "Read account settings/prefs/AI settings, or update prefs (theme, voice, thinking, sounds, AI selectors).", inputSchema: obj({ prefs: { type: "object" } }) },
  { name: "starfall_api_catalog", description: "Every Starfall platform API route — more than the UI exposes.", inputSchema: obj({}) },
  { name: "starfall_api_call", description: "Call any Starfall platform API (account, automation, connector dispatch, computer, gemini, chatgpt, upsy, memory, push-key). Secrets refused; DELETE/disconnect needs confirmed:true.", inputSchema: obj({ route: str, method: str, query: { type: "object" }, body: { type: "object" }, confirmed: bool }, ["route"]) },
];

export const API_CATALOG_TEXT = [
  "/api/account GET PUT POST DELETE — memory/chats/schedules/connectors/prefs cloud sync",
  "/api/auth/me GET — identity, mode, release, settings",
  "/api/automation GET PUT POST DELETE — 24/7 schedule profile (vault auto-resolved)",
  "/api/chatgpt GET POST DELETE — ChatGPT plan status/models/disconnect",
  "/api/computer GET POST — workspace files, snapshots, export, Browser Run",
  "/api/connector GET POST DELETE — connectors, ?action=dispatch|choose|warm agent routing",
  "/api/gemini GET POST DELETE — key status, ?action=text-reply model, ?action=live-token",
  "/api/mcp POST — MCP client relay to a connector server",
  "/mcp GET POST — this MCP server (OAuth/Bearer); API-key management is session-only in Settings → MCP",
  "/api/memory GET PUT POST DELETE — encrypted memory vault blob (vault auto-resolved; memory tools for records)",
  "/api/oauth/* — OAuth 2.1 register/authorize/token/revoke for MCP agents",
  "/api/push-key GET — web-push public key",
  "/api/upsy GET POST DELETE — Upsy status/connect/disconnect + MCP proxy",
  "Refused via MCP: /api/cron, auth callbacks, secret fields — internals stay internal.",
].join("\n");

function recallText(records: Record<string, unknown>[], query: string): string {
  const found = selectMemories(records as never[], query, { limit: 6 });
  return found.length ? found.map((r) => r.text).join("; ") : "Nothing remembered about that yet.";
}
function rememberInto(records: Record<string, unknown>[], kind: string, text: string) {
  const now = Date.now();
  const clean = records.map((r) => sanitizeMemoryRecord(r, now)).filter(Boolean) as never[];
  const tokens = memoryTokens(text);
  const near = (clean as { id: string; kind: string; text: string; deleted?: boolean; validUntil?: number }[])
    .filter((r) => !r.deleted && r.kind === kind && !(r.validUntil !== undefined && r.validUntil <= now))
    .map((r) => ({ r, sim: tokenSimilarity(tokens, memoryTokens(r.text)) }))
    .filter((x) => x.sim >= 0.82).sort((a, b) => b.sim - a.sim)[0]?.r;
  if (near && kind !== "correction") {
    return capMemoryRecords((clean as Record<string, unknown>[]).map((r) =>
      r.id === near.id ? { ...r, text, updatedAt: now, validUntil: undefined, supersededBy: undefined } : r) as never[], 500) as never[];
  }
  const record = { id: `mem_${now.toString(36)}_${Math.random().toString(36).slice(2, 8)}`, kind, text, createdAt: now, updatedAt: now, source: "synced", confidence: 0.85 };
  const base = kind === "correction"
    ? (clean as Record<string, unknown>[]).map((r) => {
        if (r.deleted || r.kind === "correction") return r;
        const other = memoryTokens(String(r.text ?? ""));
        const shared = [...tokens].filter((w) => other.has(w)).length;
        return tokenSimilarity(tokens, other) >= 0.35 && shared >= 2
          ? { ...r, validUntil: now, supersededBy: record.id, updatedAt: now } : r;
      })
    : clean as Record<string, unknown>[];
  return capMemoryRecords([record, ...base] as never[], 500) as never[];
}

const rpc = (id: unknown, result: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", ...extra } });
const rpcError = (id: unknown, code: number, message: string, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id, error: { code, message } }), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*", ...extra } });
const textResult = (text: string) => ({ content: [{ type: "text", text: text.slice(0, 12000) }] });
const jsonRes = (o: unknown, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

/** Full platform API, in-process, as the authorized owner. */
async function apiCall(req: Request, id: McpIdentity, args: Record<string, unknown>): Promise<string> {
  const route = String(args.route ?? "").split("?")[0];
  const method = String(args.method ?? "GET").toUpperCase();
  const body = (args.body && typeof args.body === "object") ? args.body as Record<string, unknown> : undefined;
  if (!route.startsWith("/api/") || route.includes("..") || route.includes("//")) return "Refused: only Starfall /api routes.";
  if (/^\/api\/(cron|oauth|mcp-server)/.test(route) || route.includes("callback") || route === "/api/auth")
    return "Refused: internal/identity route is not allowed via MCP.";
  if (body && Object.keys(body).some((k) => /^(key|token|password|secret|authorization|api_?key|access|refresh)$/i.test(k)))
    return "Refused: secrets are never sent via MCP.";
  if ((method === "DELETE" || /disconnect|delete|reset|wipe/i.test(String(body?.action ?? ""))) && args.confirmed !== true)
    return "Needs confirmed:true for destructive API calls.";
  const cookie = (await sessionCookie({ sub: id.sub, login: id.login, name: "", avatar: "", email: id.email, accountId: id.accountId })).split(";")[0];
  const url = new URL(route, new URL(req.url).origin);
  const query = (args.query && typeof args.query === "object") ? args.query as Record<string, unknown> : {};
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  if (route === "/api/auth/me") url.searchParams.set("__route", "me");
  // Vault routes resolve the vault from the owner session (mode=github),
  // never from agent-supplied vault/auth — that was the automation/memory
  // gap: bare api_call got "bad vault" while the UI always sends the mode.
  if (route === "/api/automation" || route === "/api/memory") {
    url.searchParams.delete("vault");
    url.searchParams.set("mode", "github");
  }
  const inner = new Request(url.toString(), { method, headers: { cookie, "Content-Type": "application/json" },
    ...(body && method !== "GET" ? { body: JSON.stringify(body) } : {}) });
  const pick = (m: Record<string, unknown>) => (m[method] ?? m.GET) as ((r: Request) => Promise<Response>) | undefined;
  let handler: ((r: Request) => Promise<Response>) | undefined;
  if (route === "/api/account") handler = pick(await import("./account.js"));
  else if (route === "/api/automation") handler = pick(await import("./automation.js"));
  else if (route === "/api/chatgpt") handler = pick(await import("./chatgpt.js"));
  else if (route === "/api/computer") { const m = await import("./computer.js"); handler = (r) => m.default.fetch(r); }
  else if (route === "/api/connector") handler = pick(await import("./connector.js"));
  else if (route === "/api/gemini") handler = pick(await import("./gemini.js"));
  else if (route === "/api/mcp") { const m = await import("./mcp.js"); handler = m.default; }
  else if (route === "/api/memory") handler = pick(await import("./memory.js"));
  else if (route === "/api/push-key") { const m = await import("./push-key.js"); handler = async () => m.GET(); }
  else if (route === "/api/upsy") handler = pick(await import("./upsy.js"));
  else if (route === "/api/auth/me") handler = pick(await import("./auth.js"));
  else return `Refused: unknown route ${route}. Call starfall_api_catalog.`;
  if (!handler) return `Refused: ${method} not allowed on ${route}.`;
  const res = await handler(inner);
  const text = await res.text();
  // Never echo secret-shaped fields back to an agent.
  const safe = text.replace(/"(token|key|secret|authorization|refresh|access)"\s*:\s*"[^"]*"/gi, '"$1":"[hidden]"');
  return `${res.status} ${safe.slice(0, 10000)}`;
}

async function callTool(req: Request, id: McpIdentity, name: string, args: Record<string, unknown>): Promise<string> {
  // Delegate/catalog tools do their own account/profile reads in
  // the inner handler; ensureAccount here was a duplicate vault
  // round trip on every model/agent call (latency floor).
  if (name === "starfall_api_catalog") return API_CATALOG_TEXT;
  if (name === "starfall_agent_run")
    return apiCall(req, id, { route: "/api/connector", method: "POST", query: { action: "dispatch" },
      body: { text: String(args.text ?? ""), suggestedTool: args.suggestedTool, args: args.args, confirmed: args.confirmed === true } });
  if (name === "starfall_model_ask")
    return apiCall(req, id, { route: "/api/gemini", method: "POST", query: { action: "text-reply" },
      body: { text: String(args.text ?? ""), lite: true } });
  if (name === "starfall_computer")
    return apiCall(req, id, { route: "/api/computer", method: "POST", confirmed: args.confirmed,
      body: { action: args.action, path: args.path, text: args.text, url: args.url, label: args.label, id: args.id, confirmed: args.confirmed === true } });
  if (name === "starfall_api_call") return apiCall(req, id, args);
  const { account } = await ensureAccount(id.sub, id.login);
  const save = async (data: AccountData = account) => {
    const saved = await writeAccount(id.sub, data);
    await syncAutomationFromAccount(id.sub, saved, id.login);
  };
  switch (name) {
    case "starfall_memory_recall":
      return account.settings.memoryEnabled ? recallText(account.records, String(args.query ?? "")) : "Memory is turned off.";
    case "starfall_memory_list": {
      const list = account.records.filter((r) => !r.deleted).slice(0, Math.min(100, Number(args.limit ?? 50) || 50));
      return list.length ? list.map((r) => `${r.id} [${r.kind}] ${r.text}`).join("\n") : "No memories yet.";
    }
    case "starfall_memory_remember": {
      if (!account.settings.memoryEnabled) return "Memory is turned off, nothing saved.";
      const text = String(args.text ?? "").trim().slice(0, 500);
      if (!text || looksSecret(text)) return "Refused: empty or looks like a secret.";
      account.records = rememberInto(account.records, String(args.kind || "preference"), text) as never[];
      await save(); return `Remembered: ${text}`;
    }
    case "starfall_memory_forget": {
      if (args.confirmed !== true) return "Needs confirmed:true to forget.";
      const now = Date.now(); let hit = 0;
      account.records = account.records.map((r) => {
        const match = (args.id && r.id === args.id) || (args.text && String(r.text ?? "").toLowerCase().includes(String(args.text).toLowerCase()));
        if (match && !r.deleted) { hit++; return { ...r, deleted: true, text: "", updatedAt: now }; }
        return r;
      });
      await save(); return hit ? `Forgot ${hit} memor${hit === 1 ? "y" : "ies"}.` : "Nothing matched.";
    }
    case "starfall_chats_list": case "starfall_chats_search": {
      const q = String(args.query ?? "").toLowerCase();
      const chats = new Map<string, { title: string; count: number; last: number; hits: string[] }>();
      for (const m of account.thread ?? []) {
        if (m.deleted) continue;
        const cid = String(m.chatId ?? "chat_legacy");
        const c = chats.get(cid) ?? { title: "", count: 0, last: 0, hits: [] };
        c.count++; c.last = Math.max(c.last, Number(m.createdAt ?? 0));
        if (!c.title && m.role === "user") c.title = String(m.text ?? "").slice(0, 80);
        if (q && String(m.text ?? "").toLowerCase().includes(q)) c.hits.push(String(m.text).slice(0, 160));
        chats.set(cid, c);
      }
      const rows = [...chats.entries()].filter(([, c]) => !q || c.hits.length)
        .sort((a, b) => b[1].last - a[1].last).slice(0, Math.min(50, Number(args.limit ?? 20) || 20));
      return rows.length ? rows.map(([cid, c]) => `${cid} - ${c.title || "Chat"} (${c.count} msgs)${c.hits.length ? "\n  " + c.hits.slice(0, 3).join("\n  ") : ""}`).join("\n") : "No chats found.";
    }
    case "starfall_schedule_list": {
      const list = account.schedules.filter((x) => !x.deleted);
      return list.length ? list.map((x) => `${x.id} - ${String(x.actionText || x.title)} (${x.enabled ? "on" : "paused"}${x.nextRunAt ? `, next ${new Date(Number(x.nextRunAt)).toISOString()}` : ""})`).join("\n") : "No schedules yet.";
    }
    case "starfall_schedule_create": {
      const words = String(args.words ?? "").trim();
      if (!words) return "Give scheduling words, like 'every weekday 9am open WhatsApp'.";
      const parsed = parseSchedule(words, { timezone: account.settings.timezone });
      if (!parsed) return "I need a time to schedule that, like 'tomorrow 9am' or 'every day 6pm'. Nothing saved yet.";
      const id = `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      account.schedules.unshift({ id,
        title: parsed.title, actionText: parsed.actionText, kind: "time",
        recurrence: parsed.recurrence, time: parsed.time, days: parsed.days,
        onceAt: parsed.onceAt, timezone: account.settings.timezone,
        enabled: true, trusted: false, cloud: true, nextRunAt: parsed.nextRunAt, lastRunAt: null,
        eventServerId: "", eventTool: "", eventCondition: "", pollMinutes: 15,
        createdAt: Date.now(), updatedAt: Date.now() });
      await save();
      return `Schedule saved (24/7 cloud): ${parsed.describe}. Id ${id}.`;
    }
    case "starfall_schedule_update": {
      const s = account.schedules.find((x) => x.id === args.id && !x.deleted);
      if (!s) return "No such schedule.";
      if (args.delete === true) {
        if (args.confirmed !== true) return "Needs confirmed:true to delete.";
        s.deleted = true;
      } else if (typeof args.enabled === "boolean") s.enabled = args.enabled;
      s.updatedAt = Date.now(); await save();
      return `Schedule ${String(s.title)} ${s.deleted ? "deleted" : s.enabled ? "on" : "paused"}.`;
    }
    case "starfall_speak": case "starfall_confirm": {
      const text = String(args.text ?? args.question ?? "").trim().slice(0, 500);
      if (!text) return "Nothing to say.";
      account.messages.unshift({ id: `msg_${Date.now().toString(36)}`, text, createdAt: Date.now() });
      account.messages = account.messages.slice(0, 50); await save();
      return "Queued. Starfall will speak it when the person next opens or syncs.";
    }
    case "starfall_connectors_list": {
      // Full picture, same as the UI: Upsy (server grant) + default
      // presets + saved/custom connectors + known tools. Account
      // connectors alone hid Upsy and every default.
      const { vault } = await automationVault(id.sub);
      const profile = await readProfile(vault).catch(() => null);
      if (profile) migrateUpsy(profile);
      const servers = profile?.servers ?? [];
      const upsy = servers.find((s) => s.id === UPSY_SERVER_ID);
      const connected = profile ? upsyConnected(profile) : false;
      const defaults = [
        { name: "InstaBox (cloud computer)", url: "https://api.instabox.sh/mcp" },
        { name: "DroidPod (phone)", url: "" },
        { name: "WinPod (computer)", url: "" },
        { name: "BrowserPod (browser)", url: "" },
      ];
      const saved = new Map<string, { name: string; url: string; paused?: boolean; tools: string[] }>();
      for (const s of servers) if (s.id !== UPSY_SERVER_ID)
        saved.set(s.name, { name: s.name, url: s.url, paused: s.paused, tools: (s.tools ?? []).map((t) => t.name) });
      for (const c of (account.connectors ?? []).filter((x) => !x.deleted && x.name && String(x.id) !== UPSY_SERVER_ID && String(x.id) !== "upsy-mcp")) {
        const name = String(c.name);
        if (!saved.has(name)) saved.set(name, { name, url: String(c.url ?? ""), paused: Boolean(c.paused),
          tools: Array.isArray(c.tools) ? (c.tools as { name?: string }[]).map((t) => String(t.name ?? "")).filter(Boolean) : [] });
      }
      const lines = [`Upsy (upsy) - ${connected ? "connected" : "not connected"}${upsy?.paused ? " paused" : ""}`];
      for (const d of defaults) {
        const s = saved.get(d.name); saved.delete(d.name);
        lines.push(s && s.url
          ? `${d.name} - connected${s.paused ? " paused" : ""}`
          : `${d.name} - default, not connected${d.url ? ` (${d.url})` : ""}`);
        if (s?.tools.length) lines.push(`  tools: ${[...new Set(s.tools)].slice(0, 40).join(", ")}`);
      }
      if (upsy?.tools?.length) lines.splice(1, 0, `  tools: ${[...new Set(upsy.tools.map((t) => t.name))].slice(0, 40).join(", ")}`);
      for (const s of saved.values()) {
        lines.push(`${s.name} - ${s.url ? "connected" : "not connected"}${s.paused ? " paused" : ""}`);
        if (s.tools.length) lines.push(`  tools: ${[...new Set(s.tools)].slice(0, 40).join(", ")}`);
      }
      const tools = (account.toolIndex?.cards ?? [])
        .filter((t) => !String(t.tool).startsWith("starfall_"));
      const known = new Set(tools.map((t) => `${t.serverName}|${t.tool}`));
      return fixMojibake(lines.join("\n")) + `\nTools known: ${known.size}`;
    }
    case "starfall_account": {
      if (args.prefs && typeof args.prefs === "object") {
        const p = args.prefs as Record<string, unknown>;
        account.settings.prefs = { ...account.settings.prefs, ...p, updatedAt: Date.now() } as never;
        await save();
      }
      return JSON.stringify({ settings: account.settings, memories: account.records.filter((r) => !r.deleted).length,
        schedules: account.schedules.filter((s) => !s.deleted).length, connectors: (account.connectors ?? []).filter((c) => !c.deleted).length }, null, 2);
    }
    default: return "Unknown tool.";
  }
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: {
    "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Authorization,Content-Type,Mcp-Session-Id,MCP-Protocol-Version" } });

  // API-key management for the Settings guide: signed-in owner session
  // only (this is key administration, not MCP access).
  if (url.searchParams.get("action")?.startsWith("keys")) {
    const user = await readSession(req);
    if (!user || !isDeploymentOwner(user)) return jsonRes({ error: OWNER_ONLY_MESSAGE }, 403);
    if (req.method === "GET") return jsonRes({ keys: await listApiKeys(user.sub) });
    if (req.method === "POST" && url.searchParams.get("action") === "keys") {
      const body = await req.json().catch(() => ({})) as Record<string, unknown>;
      const { meta, key } = await createApiKey(user, String(body.name ?? "API key"));
      return jsonRes({ ...meta, key, note: "Shown once. Send as Authorization: Bearer <key>." }, 201);
    }
    if (req.method === "POST" && url.searchParams.get("action") === "keys/revoke") {
      const body = await req.json().catch(() => ({})) as Record<string, unknown>;
      return jsonRes({ ok: await revokeApiKey(user.sub, String(body.id ?? "")) });
    }
    return jsonRes({ error: "method not allowed" }, 405);
  }

  const challenge = { "WWW-Authenticate": `Bearer resource_metadata="${url.origin}/.well-known/oauth-protected-resource/mcp", scope="starfall.full"` };
  if (req.method !== "POST") {
    return rpcError(null, -32000, "Starfall MCP server: POST JSON-RPC with Authorization: Bearer (OAuth token or API key).", 401, challenge);
  }
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const now = Date.now(); const entry = hits.get(ip);
  if (!entry || entry.resetAt < now) hits.set(ip, { count: 1, resetAt: now + 60_000 });
  else if (++entry.count > 240) return rpcError(null, -32000, "slow down", 429);

  const identity = await authenticateMcp(req);
  if (!identity) return rpcError(null, -32001, "Unauthorized: use OAuth or an API key as Authorization: Bearer.", 401, challenge);
  if (!storeConfigured()) return rpcError(null, -32000, "Cloud store is not connected yet.", 503);

  const raw = await req.text();
  if (raw.length > MAX_BYTES) return rpcError(null, -32000, "too large", 413);
  let msg: { id?: unknown; method?: string; params?: Record<string, unknown> };
  try { msg = JSON.parse(raw); } catch { return rpcError(null, -32700, "parse error"); }
  const id = msg.id ?? null;
  if (msg.method === "initialize") return rpc(id, {
    protocolVersion: String((msg.params as Record<string, unknown>)?.protocolVersion ?? "2025-03-26"),
    capabilities: { tools: {} }, serverInfo: { name: "starfall", version: "1.0.0" },
    instructions: "Full Starfall platform: memory, chats, schedules, connectors, agent, models, computer, API. Secrets never returned; destructive needs confirmed:true.",
  });
  if (msg.method === "ping") return rpc(id, {});
  if (msg.method === "notifications/initialized") return new Response(null, { status: 202, headers: { "Access-Control-Allow-Origin": "*" } });
  if (msg.method === "tools/list") return rpc(id, { tools: MCP_TOOLS });
  if (msg.method !== "tools/call") return rpcError(id, -32601, "method not found");
  const name = String(msg.params?.name ?? "");
  if (!MCP_TOOLS.some((t) => t.name === name)) return rpcError(id, -32602, "unknown tool");
  try {
    const text = await callTool(req, identity, name, (msg.params?.arguments ?? {}) as Record<string, unknown>);
    return rpc(id, textResult(text));
  } catch (e) {
    return rpc(id, { ...textResult(`Starfall could not do that: ${String(e).slice(0, 200)}`), isError: true });
  }
}
export const POST = handler;
export const GET = handler;
export const OPTIONS = handler;
