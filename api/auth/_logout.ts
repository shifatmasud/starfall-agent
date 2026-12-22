import { clearSessionCookie } from "../_auth.js";

async function handler(): Promise<Response> {
  return new Response(JSON.stringify({ ok: true }), {
    headers: { "Content-Type": "application/json", "Set-Cookie": clearSessionCookie },
  });
}
export const POST = handler;
export const GET = handler;

