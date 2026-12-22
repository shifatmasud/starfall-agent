// Server-side MCP JSON-RPC call (Streamable HTTP) — one executor
// shared by cron and the signed-in dispatch endpoint. Headers come
// from the encrypted profile store: Authorization: Bearer key plus
// arbitrary custom headers, injected here, never returned/logged.
import { decryptSecret, type CloudServer } from "./_cloud.js";
import { buildMcpHeaders } from "./_mcp-headers.js";
import { outputsFromMcpContent, type OutputPart } from "./_output.js";

export interface McpCallResult { text: string; outputs: OutputPart[] }

/** Parse Streamable-HTTP MCP reply: auth/non-OK first, then match
 * multi-event SSE by JSON-RPC id (PR #34 fix, ported to live tree). */
export function parseMcpHttpResponse<T>(status: number, text: string, id?: number): T {
  if (status === 401 || status === 403) {
    throw new Error("This connector needs a key or sign-in. Paste your key in the Authorization: Bearer field, or tap Sign in with OAuth.");
  }
  const events = text.split("\n").filter((l) => l.startsWith("data:"))
    .map((l) => l.slice(5).trim()).filter(Boolean);
  const candidates = events.length ? events : [text.trim() || "{}"];
  let fallback: unknown;
  for (const c of candidates) {
    try {
      const parsed = JSON.parse(c) as { id?: number };
      if (id === undefined || parsed.id === id) return parsed as T;
      fallback ??= parsed;
    } catch { /* keep scanning events */ }
  }
  if (fallback !== undefined) return fallback as T;
  if (status < 200 || status >= 300) throw new Error(`MCP server replied ${status}. Try again.`);
  return {} as T;
}

export async function mcpCallServer(
  server: CloudServer,
  tool: string,
  args: Record<string, unknown>,
): Promise<string> {
  return (await mcpCallServerWithOutputs(server, tool, args)).text;
}

/** Same call, keeping image/video/audio/file content for chat. */
// Warm MCP sessions per isolate: handshake (initialize + initialized)
// once, then every call is ONE http trip. Stale session -> evict,
// re-init, retry once. Bounded, TTL'd; secrets never in the key.
const sessions = new Map<string, { id: string; at: number }>();
const SESSION_TTL = 10 * 60_000;
function sessionKey(server: CloudServer): string {
  return `${server.id}|${server.url}|${(server.tokenEnc ?? "").slice(-12)}`;
}
function cachedSession(server: CloudServer): string | undefined {
  const hit = sessions.get(sessionKey(server));
  if (!hit || Date.now() - hit.at > SESSION_TTL) return undefined;
  return hit.id;
}

/** Prewarm handshake so the first real call is one trip. */
export async function mcpWarmServer(server: CloudServer): Promise<void> {
  if (cachedSession(server)) return;
  await mcpCallServerWithOutputs(server, "__starfall_warm__", {}).catch(() => undefined);
}

export async function mcpCallServerWithOutputs(
  server: CloudServer,
  tool: string,
  args: Record<string, unknown>,
): Promise<McpCallResult> {
  const [token, extra] = await Promise.all([
    decryptSecret(server.tokenEnc), decryptSecret(server.headersEnc)]);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...buildMcpHeaders(token, extra),
  };
  const rpc = async (payload: unknown, session?: string) => {
    const res = await fetch(server.url, {
      method: "POST",
      headers: { ...headers, ...(session ? { "Mcp-Session-Id": session } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    const reqId = (payload as { id?: number }).id;
    const parsed = parseMcpHttpResponse<{
      result?: { content?: unknown[]; isError?: boolean };
      error?: { message?: string };
    }>(res.status, text, reqId);
    return { parsed, status: res.status,
      session: res.headers.get("mcp-session-id") ?? session };
  };
  const handshake = async (): Promise<string | undefined> => {
    const init = await rpc({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: {
        protocolVersion: "2025-03-26", capabilities: {},
        clientInfo: { name: "starfall-server", version: "1.0" },
      },
    });
    await rpc(
      { jsonrpc: "2.0", method: "notifications/initialized" }, init.session,
    ).catch(() => undefined);
    if (init.session) {
      if (sessions.size >= 32) sessions.delete(sessions.keys().next().value as string);
      sessions.set(sessionKey(server), { id: init.session, at: Date.now() });
    }
    return init.session;
  };
  if (tool === "__starfall_warm__") { await handshake(); return { text: "warm", outputs: [] }; }
  let session = cachedSession(server) ?? await handshake();
  let call = await rpc({
    jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: tool, arguments: args },
  }, session);
  const stale = call.status === 400 || call.status === 404
    || /session/i.test(call.parsed.error?.message ?? "");
  if (stale && session) {
    sessions.delete(sessionKey(server));
    session = await handshake();
    call = await rpc({
      jsonrpc: "2.0", id: 2, method: "tools/call",
      params: { name: tool, arguments: args },
    }, session);
  }
  const { parsed } = call;
  if (parsed.error) throw new Error(parsed.error.message ?? "MCP error");
  const content = (parsed.result?.content ?? []) as { type: string; text?: string }[];
  const text = content
    .filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
  if (parsed.result?.isError) throw new Error(text || "Tool error");
  const outputs = outputsFromMcpContent(content);
  // Screenshot JSON text is media, not prose: do not dump base64.
  const prose = outputs.length && text.startsWith("{") ? "" : text;
  return { text: prose || (outputs.length ? "Here it is." : "Done."), outputs };
}
