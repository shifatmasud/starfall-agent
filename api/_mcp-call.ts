// Server-side MCP JSON-RPC call (Streamable HTTP) — one executor
// shared by cron and the signed-in dispatch endpoint. Headers come
// from the encrypted profile store: Authorization: Bearer key plus
// arbitrary custom headers, injected here, never returned/logged.
import { decryptSecret, type CloudServer } from "./_cloud.js";
import { buildMcpHeaders } from "../src/mcp-headers.ts";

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
  const rpc = async (payload: unknown, session?: string) => {
    const res = await fetch(server.url, {
      method: "POST",
      headers: { ...headers, ...(session ? { "Mcp-Session-Id": session } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    const dataLine = text.split("\n").find((l) => l.startsWith("data:"));
    const parsed = JSON.parse(dataLine ? dataLine.slice(5) : text || "{}") as {
      result?: { content?: { type: string; text?: string }[]; isError?: boolean };
      error?: { message?: string };
    };
    if (res.status === 401 || res.status === 403) {
      throw new Error("This connector needs a key or sign-in. Paste your key in the Authorization: Bearer field, or tap Sign in with OAuth.");
    }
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
