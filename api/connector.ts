// Connectors run on the server (Shifat 2026-12-21: backend all server
// cloud, GitHub OAuth). Pods + custom connectors are stored encrypted
// in the account profile; the browser speaks MCP to /api/connector?id=
// and this handler injects the stored token and forwards. Same grant
// store the 24/7 executor uses — live and machine-off identical.
// Upsy has its own canonical endpoint (/api/upsy).
//
// POST ?action=save   { id,name,url,token,headers,scopes,paused,tools }
// POST ?action=remove { id }
// POST/GET/DELETE ?id=  -> MCP proxy with the stored credential
import {
  writeProfile, writeProfileRetry, encryptSecret, decryptSecret, json, type CloudServer,
  rateLimited, clientIp,
} from "./_cloud.js";
import { profileFor } from "./_profile.js";
import { ownerOnlyResponse } from "./_owner.js";
import { migrateUpsy, UPSY_SERVER_ID, freshUpsyAccess, upsyConnected, withUpsyRetry } from "./_upsy.js";
import { buildMcpHeaders, validateCustomHeaders } from "./_mcp-headers.js";
import { chooseServerTool, routeAndExecuteServer } from "./_dispatch.js";
import { mcpCallServer, mcpCallServerWithOutputs, mcpWarmServer } from "./_mcp-call.js";
import { readAccount } from "./_account.js";
import { assembleMemoryFirstContext } from "./_context-assembly.js";
import { storeConfigured } from "./_store.js";

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "metadata.google.internal") return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const a = Number(m[1]); const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return h.includes(":");
}

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (!storeConfigured()) {
    return json({ error: "server not configured" }, 503);
  }
  if (rateLimited(`connector:${clientIp(req)}`, 480)) return json({ error: "slow down" }, 429);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  const ctx = await profileFor(req);
  if (!ctx) return ownerOnlyResponse();
  migrateUpsy(ctx.profile);
  const action = url.searchParams.get("action");

  if (req.method === "POST" && action === "save") {
    const body = await req.json().catch(() => null) as Record<string, unknown> | null;
    const id = String(body?.id ?? "").slice(0, 80);
    const target = String(body?.url ?? "").slice(0, 500);
    if (!id || id === UPSY_SERVER_ID || id === "upsy-mcp") {
      return json({ error: "bad connector id" }, 400);
    }
    let parsed: URL;
    try { parsed = new URL(target); } catch { return json({ error: "bad connector link" }, 400); }
    if (parsed.protocol !== "https:" || isPrivateHost(parsed.hostname)
      || parsed.username || parsed.password) {
      return json({ error: "connector link must be public https" }, 400);
    }
    const headerError = body?.headers
      ? validateCustomHeaders(String(body.headers)) : null;
    if (headerError) return json({ error: headerError }, 400);
    const existing = ctx.profile.servers.find((s) => s.id === id);
    const server = {
      id,
      name: String(body?.name ?? "Connector").slice(0, 80),
      url: target,
      // Empty token/headers on re-save keep the stored secret: the
      // browser no longer holds it after the first save.
      tokenEnc: body?.clearAuth ? undefined
        : body?.token ? await encryptSecret(String(body.token)) : existing?.tokenEnc,
      headersEnc: body?.clearAuth || body?.clearHeaders ? undefined
        : body?.headers ? await encryptSecret(String(body.headers)) : existing?.headersEnc,
      scopes: Array.isArray(body?.scopes) ? body.scopes.map(String) : existing?.scopes ?? ["read", "click"],
      paused: Boolean(body?.paused),
      tools: (Array.isArray(body?.tools) ? body.tools as Record<string, unknown>[] : existing?.tools ?? [])
        .slice(0, 200).map((t) => ({
          name: String(t.name ?? ""), description: String(t.description ?? "").slice(0, 300),
          scope: String(t.scope ?? "read"), allowed: t.allowed !== false,
          // Schema kept server-side: background routing/planning
          // needs it with the machine off.
          inputSchema: (t.inputSchema && typeof t.inputSchema === "object"
            && JSON.stringify(t.inputSchema).length <= 4000)
            ? t.inputSchema as Record<string, unknown> : undefined,
        })),
    };
    ctx.profile.servers = [...ctx.profile.servers.filter((s) => s.id !== id), server];
    await writeProfile(ctx.vault, ctx.profile);
    return json({ ok: true, serverSide: true });
  }

  if (req.method === "POST" && action === "remove") {
    const body = await req.json().catch(() => null) as { id?: string } | null;
    const id = String(body?.id ?? "");
    if (id === UPSY_SERVER_ID || id === "upsy-mcp") {
      return json({ error: "Upsy disconnects from its own page" }, 400);
    }
    ctx.profile.servers = ctx.profile.servers.filter((s) => s.id !== id);
    await writeProfile(ctx.vault, ctx.profile);
    return json({ ok: true });
  }
  // Never-disconnect: refresh the Upsy grant before dispatch/warm/
  // proxy use its server entry. The entry token is a 15-minute access
  // token; using it stale is what made Upsy look disconnected.
  const refreshUpsyFirst = async (): Promise<void> => {
    if (!upsyConnected(ctx.profile)) return;
    const fresh = await freshUpsyAccess(ctx.profile);
    if (fresh.changed) await writeProfileRetry(ctx.vault, ctx.profile);
  };
  if (req.method === "POST" && action === "warm") {
    await refreshUpsyFirst();
    // Voice-tap prewarm: MCP handshakes in parallel so the first
    // function call is one trip. Bounded, fire-and-forget safe.
    await Promise.all(ctx.profile.servers
      .filter((srv) => !srv.paused && srv.url.startsWith("https://"))
      .slice(0, 8).map((srv) => mcpWarmServer(srv)));
    return json({ ok: true, warm: true });
  }
  if (req.method === "POST" && (action === "dispatch" || action === "choose")) {
    // Full-server law: signed-in routing/discovery/execution here,
    // never in the browser. Machine off changes nothing.
    const body = await req.json().catch(() => null) as {
      text?: string; suggestedTool?: string;
      args?: Record<string, unknown>; confirmed?: boolean;
    } | null;
    const text = String(body?.text ?? "").slice(0, 2000).trim();
    if (!text) return json({ error: "Say or type what to do first." }, 400);
    await refreshUpsyFirst();
    // Memory-first law: server agent reads memories, then thread,
    // before acting. Assembled from the vault, never client-sent.
    const account = await readAccount(ctx.sub).catch(() => null);
    const memoryFirst = account ? assembleMemoryFirstContext({
      records: account.records as never[],
      thread: (account.thread ?? []) as never[],
      query: text, lane: "background",
      memoryEnabled: account.settings.memoryEnabled !== false,
      activeChatId: account.activeChat?.id || undefined,
    }) : null;
    const callText = (srv: CloudServer, tool: string, args: Record<string, unknown>) =>
      withUpsyRetry(ctx.profile, (srv as { id: string }).id,
        () => mcpCallServer(srv, tool, args));
    const callOut = (srv: CloudServer, tool: string, args: Record<string, unknown>) =>
      withUpsyRetry(ctx.profile, (srv as { id: string }).id,
        () => mcpCallServerWithOutputs(srv, tool, args));
    const out = action === "choose"
      ? await chooseServerTool(ctx.profile, text, {
        call: callText,
        suggestedTool: body?.suggestedTool ? String(body.suggestedTool).slice(0, 120) : undefined,
      })
      : await routeAndExecuteServer(ctx.profile, text, {
      call: callOut,
      suggestedTool: body?.suggestedTool ? String(body.suggestedTool).slice(0, 120) : undefined,
      args: (body?.args && typeof body.args === "object") ? body.args : undefined,
      confirmed: body?.confirmed === true,
      contextText: memoryFirst?.combined,
    });
    await writeProfileRetry(ctx.vault, ctx.profile);
    return json({ ok: true, ...out, changed: undefined });
  }
  if (action) return json({ error: "unknown action" }, 400);

  // MCP proxy by stored connector id.
  if (!["POST", "GET", "DELETE"].includes(req.method)) {
    return json({ error: "method not allowed" }, 405);
  }
  const id = url.searchParams.get("id") ?? "";
  if (id === UPSY_SERVER_ID) await refreshUpsyFirst();
  const server = ctx.profile.servers.find((s) => s.id === id);
  if (!server) return json({ error: "connector is not saved on the server yet" }, 404);
  if (server.paused) return json({ error: "connector is paused" }, 409);
  let target: URL;
  try { target = new URL(server.url); } catch { return json({ error: "bad connector link" }, 400); }
  if (target.protocol !== "https:" || isPrivateHost(target.hostname)) {
    return json({ error: "connector link must be public https" }, 400);
  }
  const body = req.method === "POST" ? await req.text() : undefined;
  if (body && body.length > 1_000_000) return json({ error: "request too large" }, 413);
  const headers: Record<string, string> = {
    Accept: req.headers.get("accept") ?? "application/json, text/event-stream",
  };
  const contentType = req.headers.get("content-type");
  if (contentType) headers["Content-Type"] = contentType;
  const token = await decryptSecret(server.tokenEnc);
  const extra = await decryptSecret(server.headersEnc);
  Object.assign(headers, buildMcpHeaders(token, extra));
  for (const name of ["mcp-session-id", "mcp-protocol-version", "last-event-id"]) {
    const value = req.headers.get(name);
    if (value) headers[name] = value;
  }
  try {
    const upstream = await fetch(target, {
      method: req.method, headers, body, redirect: "manual",
      signal: AbortSignal.timeout(55_000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return json({ error: "connector redirected; use its final https address" }, 502);
    }
    const resHeaders = new Headers();
    for (const name of ["content-type", "mcp-session-id", "mcp-protocol-version", "cache-control"]) {
      const value = upstream.headers.get(name);
      if (value) resHeaders.set(name, value);
    }
    return new Response(upstream.body, { status: upstream.status, headers: resHeaders });
  } catch {
    return json({ error: "connector could not be reached from the server" }, 502);
  }
}
export const GET = handler;
export const POST = handler;
export const DELETE = handler;
