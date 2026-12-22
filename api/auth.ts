// One auth function for every /api/auth/* route (Vercel Hobby allows
// at most 12 Serverless Functions per deployment; the six auth routes
// used to be six functions). vercel.json rewrites /api/auth/:route to
// /api/auth?__route=:route, so public URLs are unchanged. Handlers live
// in api/auth/_*.ts (underscore = helper, not an endpoint).
import { GET as github } from "./auth/_github.js";
import { GET as callback } from "./auth/_callback.js";
import { GET as me } from "./auth/_me.js";
import { GET as logoutGet, POST as logoutPost } from "./auth/_logout.js";
import { GET as brokerKeys } from "./auth/_broker-keys.js";
import { POST as brokerCallback } from "./auth/_broker-callback.js";

async function handler(req: Request): Promise<Response> {
  const route = new URL(req.url).searchParams.get("__route");
  switch (route) {
    case "github":
      return req.method === "GET" ? github(req) : methodNotAllowed();
    case "callback":
      return req.method === "GET" ? callback(req) : methodNotAllowed();
    case "me":
      return req.method === "GET" ? me(req) : methodNotAllowed();
    case "logout":
      return req.method === "POST" ? logoutPost() : logoutGet();
    case "broker-keys":
      return req.method === "GET" ? brokerKeys() : methodNotAllowed();
    case "broker-callback":
      return req.method === "POST" ? brokerCallback(req) : methodNotAllowed();
    default:
      return new Response(JSON.stringify({ error: "not found" }), {
        status: 404, headers: { "Content-Type": "application/json" },
      });
  }
}

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({ error: "method not allowed" }), {
    status: 405, headers: { "Content-Type": "application/json" },
  });
}

export const GET = handler;
export const POST = handler;
