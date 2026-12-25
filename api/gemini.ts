// Gemini key — server-side, per Cloudflare account (Shifat 2026-12-21:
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
import { readAccount, writeAccount } from "./_account.js";
import { assembleMemoryFirstContext } from "./_context-assembly.js";
import { deferBackground, storeConfigured } from "./_store.js";
import {
  chatgptRespond, hasPlanScope, pickModel, refreshTokens,
} from "./_chatgpt.js";
import { sanitizeAiSettings, geminiGeneration, chatgptParams } from "./_ai-settings.js";
import { GENUI_INSTRUCTION } from "./_genui.js";
import { sanitizeMediaParts } from "./_media.js";
import { buildGeminiContents, geminiTextReply } from "./_gemini-text.js";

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
    const gpt = ctx.profile.chatgpt;
    const gptReady = Boolean(gpt?.accessEnc && hasPlanScope(gpt.scopes));
    if (!key && !gptReady) return json({ error: "Add your free AI key in Settings first." }, 400);
    const body = await req.json().catch(() => null) as {
      text?: string; context?: string; lite?: boolean;
      images?: { data?: string; mimeType?: string }[];
      media?: unknown;
    } | null;
    const text = String(body?.text ?? "").trim().slice(0, 12_000);
    const images = (Array.isArray(body?.images) ? body.images : [])
      .filter((i): i is { data: string; mimeType: string } => Boolean(i?.data && i?.mimeType && /^image\//.test(i.mimeType)))
      .slice(0, 4);
    const media = sanitizeMediaParts(body?.media);
    if (!text && !images.length && !media.length) return json({ error: "Type something first." }, 400);
    // Memory-first law, full server-side: memories + thread are
    // assembled HERE from the account vault. Client-sent context is
    // ignored for signed-in lanes — the browser is a thin shell.
    const account = await readAccount(ctx.sub);
    // Server lane owns the thread too: model_ask / typed replies
    // must land in account.thread or chats_list reads empty forever.
    const persistTurn = async (reply: string) => {
      if (!text) return;
      // Re-read fresh: upstream took seconds, concurrent sync must
      // not be clobbered by the pre-request snapshot.
      const fresh = await readAccount(ctx.sub).catch(() => null) ?? account;
      if (!fresh) return;
      const now = Date.now();
      const chatId = fresh.activeChat?.id || "chat_legacy";
      const turn = [
        { id: `srv_${now.toString(36)}_u`, chatId, role: "user", text: text.slice(0, 4000),
          createdAt: now, updatedAt: now, deviceId: "server", deleted: false, attachments: [] },
        { id: `srv_${now.toString(36)}_a`, chatId, role: "assistant", text: reply.slice(0, 4000),
          createdAt: now + 1, updatedAt: now + 1, deviceId: "server", deleted: false, attachments: [] },
      ];
      const byId = new Map((fresh.thread ?? []).map((m) => [String(m.id), m]));
      for (const m of turn) byId.set(m.id, m);
      fresh.thread = [...byId.values()]
        .sort((a, b) => Number(a.createdAt ?? 0) - Number(b.createdAt ?? 0)).slice(-650);
      await writeAccount(ctx.sub, fresh).catch(() => undefined);
    };
    const ai = sanitizeAiSettings(account?.settings.prefs.ai);
    const memoryFirst = assembleMemoryFirstContext({
      records: (account?.records ?? []) as never[],
      thread: (account?.thread ?? []) as never[],
      query: text, lane: "text",
      memoryEnabled: account?.settings.memoryEnabled !== false,
      activeChatId: account?.activeChat?.id || undefined,
    });
    // Optional GPT lane: connected ChatGPT plan answers typed replies,
    // memory-first assembled above exactly like Gemini. No silent
    // fallback — a GPT failure is a plain error the person can act on.
    if (gptReady && gpt && media.length) {
      return json({ error: "Audio, video, and PDF need the Gemini lane. Disconnect ChatGPT in Settings, or send text/images." }, 400);
    }
    if (gptReady && gpt) {
      let access = await decryptSecret(gpt.accessEnc);
      if ((!access || (gpt.expiresAt ?? 0) < Date.now() + 60_000) && gpt.clientId) {
        const refresh = await decryptSecret(gpt.refreshEnc);
        const tokens = refresh ? await refreshTokens(gpt.clientId, refresh).catch(() => null) : null;
        if (!tokens?.access_token) {
          return json({ error: "ChatGPT sign-in expired. Reconnect it in Settings, or disconnect to use Gemini." }, 401);
        }
        access = tokens.access_token;
        gpt.accessEnc = await encryptSecret(access);
        if (tokens.refresh_token) gpt.refreshEnc = await encryptSecret(tokens.refresh_token);
        if (tokens.id_token) gpt.idTokenEnc = await encryptSecret(tokens.id_token);
        gpt.expiresAt = Date.now() + (tokens.expires_in ?? 3600) * 1000;
        await writeProfile(ctx.vault, ctx.profile);
      }
      if (!gpt.model) {
        const res = await fetch("https://api.openai.com/v1/models", {
          headers: { Authorization: `Bearer ${access}` },
          signal: AbortSignal.timeout(15_000),
        }).catch(() => null);
        const picked = res?.ok ? pickModel(await res.json().catch(() => null)) : null;
        if (!picked) return json({ error: "ChatGPT has no model available for this plan yet." }, 502);
        gpt.model = picked.slug; gpt.modelName = picked.display_name ?? picked.slug;
        await writeProfile(ctx.vault, ctx.profile);
      }
      const out = await chatgptRespond({
        accessToken: access,
        model: ai.chatgptModel && (!gpt.models?.length || gpt.models.some((m) => m.slug === ai.chatgptModel)) ? ai.chatgptModel : gpt.model,
        params: chatgptParams(ai),
        instructions: "You are Starfall, a quiet, humane assistant. Answer in plain, "
          + "warm, short sentences. The person typed this; reply in text. "
          + "Actions on their apps/devices run through Starfall tools "
          + "separately — never claim you did an action here.\n\n"
          + GENUI_INSTRUCTION + "\n\n"
          + memoryFirst.stablePrefix,
        thread: memoryFirst.thread, text, images,
      });
      if ("reply" in out) { const p = persistTurn(out.reply); if (!deferBackground(p)) await p; }
      return "reply" in out ? json({ reply: out.reply }) : json({ error: out.error }, 502);
    }
    const out = await geminiTextReply({
      // Lite MCP lane runs Flash Lite (fastest): flash-latest with
      // minimal thinking still timed out 25s on "hello" through
      // Upsy (2026-12-26, three live tries). Typed UI keeps the
      // person's chosen model; this lane is agent Q&A, speed law.
      key: key ?? "", model: body?.lite ? "gemini-flash-lite-latest" : ai.geminiModel,
      system: "You are Starfall, a quiet, humane assistant. Answer in plain, "
        + "warm, short sentences. The person typed this; reply in text. "
        + "Actions on their apps/devices run through Starfall tools "
        + "separately — never claim you did an action here.\n\n"
        // MCP model_ask (lite): no GenUI card instruction — 4.8k
        // chars of system prompt on every one-word ask was pure
        // latency; memory-first prefix stays (law).
        + (body?.lite ? "" : GENUI_INSTRUCTION + "\n\n")
        + memoryFirst.stablePrefix,
      contents: buildGeminiContents(memoryFirst.thread, [
        ...images.map((i) => ({ inlineData: { mimeType: i.mimeType, data: i.data } })),
        ...media.map((m) => ({ inlineData: { mimeType: m.mimeType, data: m.data } })),
        { text: text || "Please look at the attached file and reply helpfully." },
      ]),
      generation: body?.lite ? { temperature: 0.7, maxOutputTokens: 512 } : geminiGeneration(ai),
    });
    if ("reply" in out) { const p = persistTurn(out.reply); if (!deferBackground(p)) await p; }
    return "reply" in out ? json({ reply: out.reply }) : json({ error: out.error, reason: out.reason, ...(out.upstreamStatus ? { upstreamStatus: out.upstreamStatus } : {}) }, out.status);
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
