// Starfall MCP relay — adapted from Shifat's shade-mcp-lab pattern:
// thin same-origin Cloudflare Worker relay (/api/mcp) so the browser PWA can use
// any remote MCP server without CORS blocks. Credit: github.com/shifatmasud/shade-mcp-lab
// Tokens pass through only, never stored or logged. Same-origin only.
export const config = { runtime: "edge" };
import { readSession } from "./_auth.js";
import { isDeploymentOwner, ownerOnlyResponse } from "./_owner.js";

const hits = new Map<string, { n: number; reset: number }>();
function rateLimited(ip: string): boolean {
  const now = Date.now();
  const e = hits.get(ip);
  if (!e || now > e.reset) { hits.set(ip, { n: 1, reset: now + 60_000 }); return false; }
  return ++e.n > 240;
}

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

const FORWARD_REQ = ["content-type", "accept", "authorization", "mcp-session-id", "mcp-protocol-version", "last-event-id"];
const FORWARD_RES = ["content-type", "mcp-session-id", "mcp-protocol-version", "cache-control"];
const json = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), { status, headers: { "content-type": "application/json" } });

export default async function handler(req: Request): Promise<Response> {
  if (!["POST", "GET", "DELETE"].includes(req.method)) return json(405, "Method not allowed");
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin) {
    try { if (new URL(origin).host !== url.host) return json(403, "Cross-origin relay use is not allowed"); }
    catch { return json(403, "Bad origin"); }
  }
  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
  if (rateLimited(ip)) return json(429, "Slow down a little");
  // Owner-quota isolation: relay bandwidth/duration is the owner's.
  const user = await readSession(req).catch(() => null);
  if (!isDeploymentOwner(user)) return ownerOnlyResponse();

  let target: URL;
  try { target = new URL(url.searchParams.get("url") ?? ""); }
  catch { return json(400, "Missing or bad ?url="); }
  if (target.protocol !== "https:") return json(400, "MCP relay is HTTPS only");
  if (isPrivateHost(target.hostname)) return json(400, "Private addresses are blocked");
  if (target.username || target.password) return json(400, "Credentials in URL are not allowed");

  const headers = new Headers();
  for (const name of FORWARD_REQ) {
    const v = req.headers.get(name);
    if (v) headers.set(name, v);
  }
  let forwarded = 0;
  req.headers.forEach((v, name) => {
    if (!name.startsWith("x-starfall-h-")) return;
    const real = name.slice("x-starfall-h-".length);
    // Never let a guest connector set framing/host headers upstream.
    if (/^(host|content-length|connection|transfer-encoding|cookie)$/.test(real)) return;
    if (++forwarded > 20 || v.length > 2000) return;
    headers.set(real, v);
  });

  let body: string | undefined;
  if (req.method === "POST") {
    body = await req.text();
    if (body.length > 1_000_000) return json(413, "Request too large");
  }
  try {
    const upstream = await fetch(target, {
      method: req.method, headers, body, redirect: "manual",
      signal: AbortSignal.timeout(55_000),
    });
    if (upstream.status >= 300 && upstream.status < 400) {
      return json(502, "MCP server redirected; use its final HTTPS address");
    }
    const resHeaders = new Headers();
    for (const name of FORWARD_RES) {
      const v = upstream.headers.get(name);
      if (v) resHeaders.set(name, v);
    }
    resHeaders.set("x-starfall-proxy", "1");
    // Stream SSE/chunked straight through — realtime, no buffering.
    return new Response(upstream.body, { status: upstream.status, headers: resHeaders });
  } catch {
    return json(502, "MCP server unreachable through relay");
  }
}
