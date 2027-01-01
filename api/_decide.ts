// Background classification runs on the server with the account's stored Gemini key
// (api/gemini.ts) — the browser sends intent, never a key. Falls back
// to a deployment GEMINI_API_KEY, then to plain local rules.
import { decide, type DecideRequest } from "../server/decide.js";
import { decryptSecret, rateLimited, clientIp } from "./_cloud.js";
import { profileFor } from "./_profile.js";
import { ownerOnlyResponse } from "./_owner.js";
import { HOSTED_CAP_MESSAGE } from "./_hosted.js";
import { readAccount } from "./_account.js";
import { assembleMemoryFirstContext } from "./_context-assembly.js";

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
  if (ctx.hosted) return Response.json({ error: HOSTED_CAP_MESSAGE, code: "hosted-cap" }, { status: 403 });
  const key = ctx.profile.byokEnc ? await decryptSecret(ctx.profile.byokEnc) : "";
  // Memory-first law: Decision reads saved memories, then thread,
  // before classifying. Assembled server-side from the vault; the
  // lane's own task context follows, never precedes memories.
  const account = await readAccount(ctx.sub);
  const memoryFirst = assembleMemoryFirstContext({
    records: (account?.records ?? []) as never[],
    thread: (account?.thread ?? []) as never[],
    query: body.state?.voice?.transcript ?? "",
    lane: "decision",
    memoryEnabled: account?.settings.memoryEnabled !== false,
      activeChatId: account?.activeChat?.id || undefined,
    memoryCharBudget: 1_200, threadCharBudget: 1_500,
  });
  body.contextText = [memoryFirst.combined, body.contextText ?? ""]
    .filter(Boolean).join("\n").slice(0, 6_000);
  const result = await decide(body, key);
  return Response.json(result);
}
export const POST = handler;
