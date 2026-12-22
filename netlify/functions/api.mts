// Temporary Netlify host for Starfall e2e testing (Shifat 2026-12-22:
// deploy on Netlify until a great stable version, then final Vercel).
//
// One Netlify Function answers every /api/* route by dispatching to the
// exact same Web-standard handlers Vercel runs (api/*.ts). No forked
// server logic: storage switches to Netlify Blobs inside api/_store.ts,
// Computer/Sandbox answer honestly unavailable (Vercel-only), and the
// public URLs are identical, so the PWA needs zero changes.
import { GET as accountGet, PUT as accountPut, POST as accountPost, DELETE as accountDelete } from "../../api/account.ts";
import { GET as authGet, POST as authPost } from "../../api/auth.ts";
import { GET as automationGet, PUT as automationPut, POST as automationPost, DELETE as automationDelete } from "../../api/automation.ts";
import computer from "../../api/computer.ts";
import { GET as connectorGet, POST as connectorPost, DELETE as connectorDelete } from "../../api/connector.ts";
import { GET as cronGet, POST as cronPost } from "../../api/cron.ts";
import { GET as geminiGet, POST as geminiPost, DELETE as geminiDelete } from "../../api/gemini.ts";
import mcp from "../../api/mcp.ts";
import { GET as mcpServerGet, POST as mcpServerPost } from "../../api/mcp-server.ts";
import { GET as memoryGet, PUT as memoryPut, POST as memoryPost, DELETE as memoryDelete } from "../../api/memory.ts";
import { GET as pushKeyGet } from "../../api/push-key.ts";
import { GET as upsyGet, POST as upsyPost, DELETE as upsyDelete } from "../../api/upsy.ts";

type Handler = (req: Request) => Promise<Response> | Response;

const ROUTES: Record<string, Partial<Record<string, Handler>>> = {
  account: { GET: accountGet, PUT: accountPut, POST: accountPost, DELETE: accountDelete },
  automation: { GET: automationGet, PUT: automationPut, POST: automationPost, DELETE: automationDelete },
  computer: { GET: (req) => computer.fetch(req), POST: (req) => computer.fetch(req) },
  connector: { GET: connectorGet, POST: connectorPost, DELETE: connectorDelete },
  cron: { GET: cronGet, POST: cronPost },
  gemini: { GET: geminiGet, POST: geminiPost, DELETE: geminiDelete },
  mcp: { GET: mcp, POST: mcp, DELETE: mcp },
  "mcp-server": { GET: mcpServerGet, POST: mcpServerPost },
  memory: { GET: memoryGet, PUT: memoryPut, POST: memoryPost, DELETE: memoryDelete },
  "push-key": { GET: () => pushKeyGet() },
  upsy: { GET: upsyGet, POST: upsyPost, DELETE: upsyDelete },
};

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/** Rewrite public sub-paths to the __route shape the handlers expect. */
function routedRequest(req: Request): { name: string; req: Request } | null {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\//, "").split("/").filter(Boolean);
  const [head, sub] = parts;
  if (!head) return null;
  const withRoute = (route: string) => {
    url.searchParams.set("__route", route);
    return new Request(url.toString(), req);
  };
  if (head === "auth" && sub) {
    return { name: "auth", req: withRoute(sub) };
  }
  if (head === "cron" && sub === "run") return { name: "cron", req: withRoute("run") };
  if (head === "decide") return { name: "gemini", req: withRoute("decide") };
  if (head === "sandbox") return { name: "computer", req: withRoute("sandbox") };
  if (parts.length !== 1) return null;
  return { name: head, req };
}

export default async function handler(req: Request): Promise<Response> {
  const routed = routedRequest(req);
  if (!routed) return json({ error: "not found" }, 404);
  if (routed.name === "auth") {
    const fn = req.method === "POST" ? authPost : authGet;
    return fn(routed.req);
  }
  const route = ROUTES[routed.name];
  if (!route) return json({ error: "not found" }, 404);
  const fn = route[req.method];
  if (!fn) return json({ error: "method not allowed" }, 405);
  return fn(routed.req);
}

export const config = { path: "/api/*" };
