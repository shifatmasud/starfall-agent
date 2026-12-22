// Background classification runs on the server with the account's stored Gemini key
// (api/gemini.ts) — the browser sends intent, never a key. Falls back
// to a deployment GEMINI_API_KEY, then to plain local rules.
import { decide, type DecideRequest } from "../server/decide.js";
import { decryptSecret, rateLimited, clientIp } from "./_cloud.js";
import { profileFor } from "./_profile.js";
import { ownerOnlyResponse } from "./_owner.js";

async function handler(req: Request): Promise<Response> {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) {
    return Response.json({ error: "same-origin only" }, { status: 403 });
  }
  if (rateLimited(`decide:${clientIp(req)}`, 240)) {
    return Response.json({ error: "slow down" }, { status: 429 });
  }
  const body = (await req.json().catch(() => null)) as DecideRequest | null;
  if (!body || !Array.isArray(body.candidates)) {
    return Response.json({ error: "candidates[] required" }, { status: 400 });
  }
  // Owner-only: Decision runs on this deployment's function quota and
  // only ever with the owner's own stored key — never a deployment key.
  const ctx = await profileFor(req).catch(() => null);
  if (!ctx) return ownerOnlyResponse();
  const key = ctx.profile.byokEnc ? await decryptSecret(ctx.profile.byokEnc) : "";
  const result = await decide(body, key);
  return Response.json(result);
}
export const POST = handler;
