// Server-side MCP JSON-RPC call (Streamable HTTP) — one executor
// shared by cron and the signed-in dispatch endpoint. Headers come
// from the encrypted profile store: Authorization: Bearer key plus
// arbitrary custom headers, injected here, never returned/logged.
import { decryptSecret, type CloudServer } from "./_cloud.js";
import { buildMcpHeaders } from "./_mcp-headers.js";

export interface McpJsonRpcPayload {
  id?: number | string | null;
  result?: {
    content?: { type: string; text?: string }[];
    tools?: { name: string; description?: string; inputSchema?: Record<string, unknown> }[];
    isError?: boolean;
  };
  error?: { message?: string };
}

/**
 * Parse a Streamable HTTP MCP response (JSON or multi-event SSE).
 * Checks HTTP auth/error status before parsing so non-JSON 401/403/5xx
 * bodies never surface as raw JSON.parse SyntaxErrors or silent "Done.".
 */
export function parseMcpHttpResponse(
  status: number,
  ok: boolean,
  text: string,
  expectedId?: number | string,
): McpJsonRpcPayload {
  if (status === 401 || status === 403) {
    throw new Error("This connector needs a key or sign-in. Paste your key in the Authorization: Bearer field, or tap Sign in with OAuth.");
  }
  const trimmed = text.trim();
  const extractErrorMessage = (): string => {
    if (!trimmed) return `MCP server error (${status})`;
    try {
      const obj = JSON.parse(trimmed) as { error?: string | { message?: string }; message?: string };
      if (typeof obj.error === "string" && obj.error) return obj.error;
      if (obj.error && typeof obj.error === "object" && obj.error.message) return obj.error.message;
      if (typeof obj.message === "string" && obj.message) return obj.message;
    } catch {
      // Fall through to plain text excerpt.
    }
    return `MCP server error (${status}): ${trimmed.slice(0, 180)}`;
  };
  if (!ok) {
    throw new Error(extractErrorMessage());
  }
  if (!trimmed) return {};

  // SSE stream: collect every `data:` event (including multi-line data blocks)
  // and select the JSON-RPC frame matching expectedId, or the last valid response.
  const lines = text.split(/\r?\n/);
  if (lines.some((l) => l.startsWith("data:"))) {
    const events: string[] = [];
    let current: string[] = [];
    for (const line of lines) {
      if (line.startsWith("data:")) {
        current.push(line.slice(5).trimStart());
      } else if (line.trim() === "" && current.length) {
        events.push(current.join("\n"));
        current = [];
      }
    }
    if (current.length) events.push(current.join("\n"));

    let fallback: McpJsonRpcPayload | null = null;
    for (const raw of events) {
      if (!raw || raw === "[DONE]") continue;
      try {
        const frame = JSON.parse(raw) as McpJsonRpcPayload;
        if (!frame || typeof frame !== "object") continue;
        if (expectedId !== undefined && frame.id === expectedId) return frame;
        if ("result" in frame || "error" in frame) fallback = frame;
      } catch {
        // Ignore non-JSON SSE keepalives/comments.
      }
    }
    if (fallback) return fallback;
    throw new Error("Connector returned an unreadable event stream.");
  }

  try {
    return JSON.parse(trimmed) as McpJsonRpcPayload;
  } catch {
    throw new Error("Connector returned invalid JSON.");
  }
}

export async function mcpCallServer(
  server: CloudServer,
  tool: string,
  args: Record<string, unknown>,
): Promise<string> {
  const token = await decryptSecret(server.tokenEnc);
  const extra = await decryptSecret(server.headersEnc);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    ...buildMcpHeaders(token, extra),
  };
  const rpc = async (payload: { id?: number; [k: string]: unknown }, session?: string) => {
    const res = await fetch(server.url, {
      method: "POST",
      headers: { ...headers, ...(session ? { "Mcp-Session-Id": session } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    const parsed = parseMcpHttpResponse(res.status, res.ok, text, payload.id);
    return { parsed, session: res.headers.get("mcp-session-id") ?? session };
  };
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
  const { parsed } = await rpc({
    jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: tool, arguments: args },
  }, init.session);
  if (parsed.error) throw new Error(parsed.error.message ?? "MCP error");
  const text = (parsed.result?.content ?? [])
    .filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
  if (parsed.result?.isError) throw new Error(text || "Tool error");
  return text || "Done.";
}
