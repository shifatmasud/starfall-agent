// Starfall connectors = MCP servers. No pod code lives here.
// Official MCP TypeScript SDK, Streamable HTTP client transport, so any MCP
// server works realtime: DroidPod first, WinPod, BrowserPod, Playwright MCP,
// Filesystem MCP (read-only), or anything the user adds. Presets are just
// name + URL fields. Trust gate: pairing token (session memory only),
// per-server tool allowlist + scopes, pause/revoke, action log, voice
// confirm for destructive tools. Router + planner validate before each call.
// Official MCP SDK is lazy-loaded on first pairing, keeping the lite
// voice shell small and fast on weak phones.
import {
  isAuthError, isSessionError, mcpRouteOrder, proxyHeaders, singleFlight,
  TimeoutError, withTimeout,
} from "./connecting";
import { buildMcpHeaders, validateCustomHeaders } from "./mcp-headers";
import { POD_PRESETS, UPSY_MCP_URL, remoteMcpUrlError } from "./connectors";
import { outputsFromMcpContent, type OutputPart } from "./output";

type McpRequestOptions = { timeout?: number; maxTotalTimeout?: number };
type McpClient = {
  connect: (transport: unknown, options?: McpRequestOptions) => Promise<void>;
  listTools: (params?: { cursor?: string }, options?: McpRequestOptions) =>
    Promise<{ tools: { name: string; description?: string; inputSchema?: unknown }[]; nextCursor?: string }>;
  callTool: (
    params: { name: string; arguments: Record<string, unknown> },
    resultSchema?: undefined,
    options?: McpRequestOptions,
  ) => Promise<{ content?: unknown; isError?: boolean }>;
  close: () => Promise<void>;
};

// Short deadlines: the SDK default is 60s per request, which left the UI
// on "Connecting…" for up to two minutes across both routes.
const CONNECT_TIMEOUT_MS = 10_000;
const LIST_TIMEOUT_MS = 10_000;
const CALL_TIMEOUT_MS = 90_000;

export type McpScope = "read" | "click" | "type" | "send" | "delete";
export const ALL_SCOPES: McpScope[] = ["read", "click", "type", "send", "delete"];

export interface McpToolInfo {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  scope: McpScope;
  allowed: boolean;
}

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  token: string; // encrypted on-device only, never logged/committed
  headers: string; // optional custom headers, "Name: value" per line, encrypted on-device
  proxyUrl: string; // optional user-configured proxy if server CORS blocks browser
  scopes: McpScope[];
  paused: boolean;
  status: "not-tested" | "connecting" | "connected" | "unreachable" | "needs-https";
  tools: McpToolInfo[];
  note: string;
  route?: string; // "direct" | "via Starfall proxy" | "server" — honest UI label
  /** Stored + called on Starfall's server; browser holds no token. */
  serverSide?: boolean;
}

export const MCP_PRESETS: { name: string; url: string; note: string }[] = [
  { name: "Phone", url: "", note: "Paste link from phone app." },
  { name: "Computer", url: "", note: "Paste link from computer app." },
  { name: "Browser", url: "", note: "Paste link from browser app." },
  { name: "Other app", url: "", note: "Paste any connector link." },
  { name: "Web automation (builders)", url: "", note: "For builders: Playwright over HTTPS." },
  { name: "Files, read-only (builders)", url: "", note: "For builders: Filesystem MCP, read-only." },
];

/** Guess a tool's risk scope from its name — user allowlist + confirm still apply. */
export function inferScope(toolName: string): McpScope {
  const n = toolName.toLowerCase();
  if (/delete|remove|uninstall|wipe|erase|drop|kill/.test(n)) return "delete";
  if (/send|post|publish|submit|pay|buy|transfer|share/.test(n)) return "send";
  if (/type|write|input|fill|paste|set_|edit|create|save/.test(n)) return "type";
  if (/click|tap|press|scroll|swipe|open|launch|navigate|back|home/.test(n)) return "click";
  return "read";
}

export const isDestructive = (scope: McpScope) => scope === "delete" || scope === "send";

const clients = new Map<string, { client: McpClient; identity: string }>();
/** Last route that worked per connector: never re-pay a doomed route. */
const winningRoute = new Map<string, "direct" | "proxy">();
const connectInFlight = new Map<string, Promise<McpClient>>();
const connectGeneration = new Map<string, number>();
let sdkPromise: Promise<unknown> | null = null;
/** Preload MCP SDK chunk while user is still speaking — first call feels instant. */
export function preloadMcpSdk(): void {
  sdkPromise ??= Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
  ]).catch(() => null);
}
const toolsCache = new Map<string, { at: number; tools: McpToolInfo[] }>();
/** Warm a persistent session in background; tools cached 60s. */
export async function warmMcp(server: McpServerConfig): Promise<McpToolInfo[] | null> {
  if (!server.url || server.paused) return null;
  const identity = JSON.stringify([server.url, server.token, server.headers, server.proxyUrl, Boolean(server.serverSide)]);
  const cached = toolsCache.get(`${server.id}\n${identity}`);
  if (cached && Date.now() - cached.at < 60_000) return cached.tools;
  try {
    const tools = await listMcpTools(server);
    toolsCache.set(`${server.id}\n${identity}`, { at: Date.now(), tools });
    void identity;
    return tools;
  } catch { return null; }
}

async function connect(server: McpServerConfig): Promise<McpClient> {
  const identity = JSON.stringify([server.url, server.token, server.headers, server.proxyUrl, Boolean(server.serverSide)]);
  const existing = clients.get(server.id);
  if (existing?.identity === identity) return existing.client;
  // Duplicate taps / startup + Settings hydration share one attempt.
  return singleFlight(connectInFlight, `${server.id}\n${identity}`, () =>
    connectOnce(server, identity));
}

async function connectOnce(server: McpServerConfig, identity: string): Promise<McpClient> {
  // Upsy + saved connectors are server-side: same-server endpoint,
  // no client token ever. Remote MCP servers only.
  const isUpsy = server.id === "upsy-mcp";
  const isServerSide = isUpsy || Boolean(server.serverSide);
  const existing = clients.get(server.id);
  if (existing?.identity === identity) return existing.client;
  if (existing) await disconnectMcp(server.id);
  const generation = connectGeneration.get(server.id) ?? 0;
  if (!server.url) throw new Error("Paste the remote MCP server link first.");
  let url: URL;
  try {
    url = isUpsy ? new URL(UPSY_MCP_URL, window.location.origin)
      : isServerSide ? new URL(`/api/connector?id=${encodeURIComponent(server.id)}`, window.location.origin)
      : new URL(server.url);
  }
  catch { throw new Error("That link does not look right."); }
  if (!isServerSide) {
    // Remote MCP servers only — no local connectors, no localhost.
    const urlError = remoteMcpUrlError(server.url);
    if (urlError) throw new Error(urlError);
  }
  const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([
    import("@modelcontextprotocol/sdk/client/index.js"),
    import("@modelcontextprotocol/sdk/client/streamableHttp.js"),
  ]);
  if (!isServerSide) {
    const headerError = validateCustomHeaders(server.headers || "");
    if (headerError) throw new Error(headerError);
  }
  const headers: Record<string, string> = isServerSide
    ? {}
    : buildMcpHeaders(server.token, server.headers || "");
  const attempt = async (target: URL, hdrs: Record<string, string>) => {
    const transport = new StreamableHTTPClientTransport(target, {
      requestInit: isServerSide
        ? { headers: hdrs, credentials: "same-origin" as const }
        : Object.keys(hdrs).length ? { headers: hdrs } : undefined,
      reconnectionOptions: {
        maxReconnectionDelay: 5_000,
        initialReconnectionDelay: 500,
        reconnectionDelayGrowFactor: 1.5,
        maxRetries: 2,
      },
    });
    const client = new Client({ name: "starfall-pwa", version: "0.3.0" }, { capabilities: {} }) as unknown as McpClient;
    try {
      // initialize handshake + session handling by SDK, on a short deadline.
      await withTimeout(
        client.connect(transport, { timeout: CONNECT_TIMEOUT_MS, maxTotalTimeout: CONNECT_TIMEOUT_MS }),
        CONNECT_TIMEOUT_MS + 2_000,
        "Connector",
        () => { void transport.close().catch(() => undefined); },
      );
    } catch (err) {
      await transport.close().catch(() => undefined);
      throw err;
    }
    return client;
  };
  const proxyTarget = () => server.proxyUrl
    ? new URL(`${server.proxyUrl.replace(/\/$/, "")}?target=${encodeURIComponent(url.toString())}`)
    : new URL(`/api/mcp?url=${encodeURIComponent(url.toString())}`, window.location.origin);
  // Relay first for remote servers (most send no CORS headers, so a direct
  // attempt is a doomed preflight); direct second.
  const remembered = winningRoute.get(server.id);
  const orderedRoutes = remembered
    ? [remembered, ...mcpRouteOrder(false).filter((r) => r !== remembered)]
    : mcpRouteOrder(false);
  const routes = isServerSide
    ? [{ target: url, label: "server", hdrs: headers }]
    : orderedRoutes.map((route) => route === "proxy"
      ? { target: proxyTarget(), label: "via Starfall proxy", hdrs: proxyHeaders(headers) }
      : { target: url, label: "direct", hdrs: headers });
  let lastErr: unknown = null;
  for (const route of routes) {
    try {
      const client = await attempt(route.target, route.hdrs);
      if ((connectGeneration.get(server.id) ?? 0) !== generation) {
        // Paused/disconnected while connecting: do not cache a live session.
        await client.close().catch(() => undefined);
        throw new Error("Connector paused.");
      }
      server.route = route.label;
      if (route.label === "direct" || route.label === "via Starfall proxy") {
        winningRoute.set(server.id,
          route.label === "direct" ? "direct" : "proxy");
      }
      clients.set(server.id, { client, identity });
      return client;
    } catch (err) {
      lastErr = err;
      // A real auth answer will be identical on the other route: fail fast
      // with the sign-in message instead of burning a second deadline.
      if (isAuthError(err)) break;
    }
  }
  if (isAuthError(lastErr)) {
    throw new Error(isUpsy
      ? "Upsy sign-in expired. Tap Connect Upsy once."
      : "This connector needs a key or sign-in. Paste your key in the Authorization: Bearer field, or tap Sign in with OAuth.");
  }
  throw new Error("Could not reach this connector. Check the link and try again.");

}

export async function disconnectMcp(serverId: string): Promise<void> {
  for (const k of [...toolsCache.keys()]) if (k.startsWith(`${serverId}\n`)) toolsCache.delete(k);
  connectGeneration.set(serverId, (connectGeneration.get(serverId) ?? 0) + 1);
  const entry = clients.get(serverId);
  clients.delete(serverId);
  try { await entry?.client.close(); } catch { /* already gone */ }
}

/** Dynamic tools/list discovery via the official SDK. */
export async function listMcpTools(server: McpServerConfig): Promise<McpToolInfo[]> {
  const tools = await listMcpToolsOnce(server);
  if (tools.length) return tools;
  // Empty list on a cached session can be a stale/stateless-server
  // artifact: drop the session, re-handshake once, then believe it.
  // (A scope-filtered key still returns 0 — caller says so plainly.)
  await disconnectMcp(server.id);
  return listMcpToolsOnce(server);
}

async function listMcpToolsOnce(server: McpServerConfig): Promise<McpToolInfo[]> {
  const client = await connect(server);
  // Follow pagination: large MCP servers page their tool list, and a
  // first-page-only list makes real tools look unavailable.
  const all: { name: string; description?: string; inputSchema?: unknown }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page += 1) {
    const listed = await withTimeout(
      client.listTools(cursor ? { cursor } : undefined,
        { timeout: LIST_TIMEOUT_MS, maxTotalTimeout: LIST_TIMEOUT_MS }),
      LIST_TIMEOUT_MS + 2_000,
      "Connector",
      () => { void disconnectMcp(server.id); },
    );
    all.push(...listed.tools);
    cursor = listed.nextCursor;
    if (!cursor) break;
  }
  return all.map((tool) => ({
    name: tool.name,
    description: tool.description ?? "",
    inputSchema: (tool.inputSchema ?? {}) as Record<string, unknown>,
    scope: inferScope(tool.name),
    // Safe defaults: look + tap on; type/send/delete off until chosen.
    allowed: ["read", "click"].includes(inferScope(tool.name)),
  }));
}

export interface McpToolResult { text: string; outputs: OutputPart[] }

/** Realtime tool call. Caller must run router + trust gate first. */
export async function callMcpTool(
  server: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
): Promise<string> {
  return (await callMcpToolWithOutputs(server, toolName, args)).text;
}

/** Same call, keeping image/video/audio/file content for chat. */
export async function callMcpToolWithOutputs(
  server: McpServerConfig,
  toolName: string,
  args: Record<string, unknown>,
): Promise<McpToolResult> {
  try {
    const client = await connect(server);
    const result = await client.callTool(
      { name: toolName, arguments: args }, undefined,
      { timeout: CALL_TIMEOUT_MS, maxTotalTimeout: CALL_TIMEOUT_MS },
    );
    const content = (result.content ?? []) as { type: string; text?: string }[];
    const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
    if (result.isError) throw new Error(text || "That action reported an error.");
    const outputs = outputsFromMcpContent(content);
    const prose = outputs.length && text.startsWith("{") ? "" : text;
    return { text: prose || (outputs.length ? "Here it is." : "Done."), outputs };
  } catch (err) {
    if (isAuthError(err)) {
      throw new Error(server.id === "upsy-mcp"
        ? "Upsy sign-in expired. Tap Connect Upsy once."
        : "This connector needs a key or sign-in. Paste your key in the Authorization: Bearer field, or tap Sign in with OAuth.");
    }
    if (err instanceof TimeoutError || /timed out|timeout/i.test(err instanceof Error ? err.message : "")) {
      // The action may already have run: never retry a timed-out call.
      throw new Error("That action took too long, so I stopped waiting. It may still finish on the connector.");
    }
    // Only a dead session retries. A tool error / bad arguments must
    // never re-execute: the action may already have run.
    if (!isSessionError(err)) {
      throw err instanceof Error ? err : new Error("That action reported an error.");
    }
    await disconnectMcp(server.id);
    const client = await connect(server);
    const result = await client.callTool(
      { name: toolName, arguments: args }, undefined,
      { timeout: CALL_TIMEOUT_MS, maxTotalTimeout: CALL_TIMEOUT_MS },
    );
    const content = (result.content ?? []) as { type: string; text?: string }[];
    const text = content.filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
    if (result.isError) throw new Error(text || (err instanceof Error ? err.message : "Action error"));
    const outputs = outputsFromMcpContent(content);
    const prose = outputs.length && text.startsWith("{") ? "" : text;
    return { text: prose || (outputs.length ? "Here it is." : "Done."), outputs };
  }
}

export const newMcpServer = (preset?: (typeof MCP_PRESETS)[number]): McpServerConfig => ({
  id: Math.random().toString(36).slice(2, 10),
  name: preset?.name ?? "Custom connector",
  url: preset?.url ?? "",
  token: "",
  headers: "",
  proxyUrl: "",
  scopes: ["read", "click"],
  paused: false,
  status: "not-tested",
  tools: [],
  note: preset?.note ?? "Add a remote MCP server link to connect.",
});
