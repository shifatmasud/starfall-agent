// Unified auth router for /api/auth/* (Cloudflare OAuth + session + logout).
import { GET as cloudflare } from "./auth/_cloudflare.js";
import { GET as callback } from "./auth/_callback.js";
import { GET as me } from "./auth/_me.js";
import { GET as logoutGet, POST as logoutPost } from "./auth/_logout.js";

function resolveRoute(url: URL): string | null {
  const param = url.searchParams.get("__route");
  if (param) return param;
  const match = url.pathname.match(/\/api\/auth\/([^/?#]+)$/);
  return match?.[1] ?? null;
}

async function handler(req: Request): Promise<Response> {
  const route = resolveRoute(new URL(req.url));
  switch (route) {
    case "cloudflare":
      return req.method === "GET" ? cloudflare(req) : methodNotAllowed();
    case "callback":
      return req.method === "GET" ? callback(req) : methodNotAllowed();
    case "me":
      return req.method === "GET" ? me(req) : methodNotAllowed();
    case "logout":
      return req.method === "POST" ? logoutPost() : req.method === "GET" ? logoutGet() : methodNotAllowed();
    default:
      return new Response(JSON.stringify({ error: "not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
      });
  }
}

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ error: "method not allowed" }), {
    status: 405,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export const GET = handler;
export const POST = handler;
