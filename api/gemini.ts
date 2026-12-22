// Gemini key — server-side, per GitHub account (Shifat 2026-12-21:
// backend all server cloud, GitHub OAuth). The key is stored AES-GCM
// encrypted in the account profile and never returned to any browser.
// Live voice gets a single-use ephemeral token minted here; Background classification
// runs here (api/decide.ts reads the same stored key); the 24/7
// executor already used this vault. One key, one server home.
//
// GET    -> { saved, signedIn }
// POST   { key } -> test with Google, store encrypted
// POST   ?action=live-token -> { token } single-use ephemeral
// POST   ?action=text-reply { text, context?, images? } -> { reply }
//        Typed conversation answers server-side; text never needs a
//        Live session or microphone (Shifat, 2026-12-22).
// DELETE -> clear
import {
  writeProfile, encryptSecret, json, rateLimited, clientIp,
} from "./_cloud.js";
import { profileFor } from "./_profile.js";
import { ownerOnlyResponse } from "./_owner.js";
import { decryptSecret } from "./_cloud.js";
import { POST as decidePost } from "./_decide.js";
import { readAccount } from "./_account.js";
import { assembleMemoryFirstContext } from "./_context-assembly.js";
import { storeConfigured } from "./_store.js";

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  // /api/decide rewrites here (?__route=decide): Background classifier already reads
  // the key stored by this endpoint, and Hobby allows 12 functions max.
  if (url.searchParams.get("__route") === "decide") return decidePost(req);
  if (!storeConfigured()) {
    return json({ error: "server not configured" }, 503);
  }
  if (rateLimited(`gemini:${clientIp(req)}`, 120)) return json({ error: "slow down" }, 429);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);

  const ctx = await profileFor(req);
  if (req.method === "GET") {
    return json({ saved: Boolean(ctx?.profile.byokEnc), signedIn: Boolean(ctx) });
  }
  if (!ctx) return ownerOnlyResponse();

  if (req.method === "DELETE") {
    ctx.profile.byokEnc = null;
    await writeProfile(ctx.vault, ctx.profile);
    return json({ ok: true, saved: false });
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  if (url.searchParams.get("action") === "text-reply") {
    const key = await decryptSecret(ctx.profile.byokEnc);
    if (!key) return json({ error: "Add your free AI key in Settings first." }, 400);
    const body = await req.json().catch(() => null) as {
      text?: string; context?: string;
      images?: { data?: string; mimeType?: string }[];
    } | null;
    const text = String(body?.text ?? "").trim().slice(0, 12_000);
    const images = (Array.isArray(body?.images) ? body.images : [])
      .filter((i) => typeof i?.data === "string" && i.data.length < 4_000_000
        && /^image\/(jpeg|png|webp)$/.test(String(i.mimeType ?? "")))
      .slice(0, 4);
    if (!text && !images.length) return json({ error: "Type something first." }, 400);
    // Memory-first law, full server-side: memories + thread are
    // assembled HERE from the account vault. Client-sent context is
    // ignored for signed-in lanes — the browser is a thin shell.
    const account = await readAccount(ctx.sub);
    const memoryFirst = assembleMemoryFirstContext({
      records: (account?.records ?? []) as never[],
      thread: (account?.thread ?? []) as never[],
      query: text, lane: "text",
      memoryEnabled: account?.settings.memoryEnabled !== false,
      activeChatId: account?.activeChat?.id || undefined,
    });
    try {
      const res = await fetch(`${GOOGLE}/models/gemini-flash-latest:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text:
            "You are Starfall, a quiet, humane assistant. Answer in plain, "
            + "warm, short sentences. The person typed this; reply in text. "
            + "Actions on their apps/devices run through Starfall tools "
            + "separately — never claim you did an action here.\n\n"
            + memoryFirst.stablePrefix,
          }] },
          contents: [
            // Thread after memories, current request last.
            ...memoryFirst.thread.map((m) => ({
              role: m.role === "user" ? "user" : "model",
              parts: [{ text: m.text }],
            })),
            { role: "user", parts: [
              ...images.map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.data } })),
              { text },
            ] },
          ],
          generationConfig: { maxOutputTokens: 1024 },
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await res.json().catch(() => null) as {
        candidates?: { content?: { parts?: { text?: string }[] } }[];
      } | null;
      const reply = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "").join("").trim();
      if (!res.ok || !reply) {
        return json({ error: "Starfall could not answer just now. Try again." }, 502);
      }
      return json({ reply: reply.slice(0, 8_000) });
    } catch {
      return json({ error: "Could not reach Google. Try again in a moment." }, 502);
    }
  }

  if (url.searchParams.get("action") === "live-token") {
    const key = await decryptSecret(ctx.profile.byokEnc);
    if (!key) return json({ error: "No AI key saved on the server yet. Add it in Settings; typing still works." }, 400);
    const now = Date.now();
    try {
      const res = await fetch(`${GOOGLE}/auth_tokens`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          uses: 1,
          expireTime: new Date(now + 30 * 60_000).toISOString(),
          newSessionExpireTime: new Date(now + 60_000).toISOString(),
        }),
        signal: AbortSignal.timeout(10_000),
      });
      const data = await res.json().catch(() => null) as { name?: string } | null;
      if (!res.ok || !data?.name) {
        return json({ error: `Google did not mint a voice token (HTTP ${res.status}). Check the AI key in Settings; typing still works.` }, 502);
      }
      return json({ token: data.name });
    } catch {
      return json({ error: "Could not reach Google. Try again in a moment." }, 502);
    }
  }

  const body = await req.json().catch(() => null) as { key?: string } | null;
  const key = String(body?.key ?? "").trim();
  if (!key || key.length > 200) return json({ error: "Paste your free key first." }, 400);
  try {
    const res = await fetch(`${GOOGLE}/models?pageSize=1`, {
      headers: { "x-goog-api-key": key },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return json({
        error: res.status === 400 || res.status === 403
          ? "Google did not accept that key. Check that you copied the whole key."
          : `Google answered HTTP ${res.status}. Try again in a moment.`,
      }, 400);
    }
  } catch {
    return json({ error: "Could not reach Google. Check your connection and try again." }, 502);
  }
  ctx.profile.byokEnc = await encryptSecret(key);
  await writeProfile(ctx.vault, ctx.profile);
  return json({ ok: true, saved: true, message: "Key works. Voice and smart actions are ready." });
}
export const GET = handler;
export const POST = handler;
export const DELETE = handler;
