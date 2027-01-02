// Gemini key lives on Starfall's server per Cloudflare account
// (api/gemini.ts): Background classification runs server-side, Live voice gets a
// single-use ephemeral token minted server-side. The browser never
// holds the key once signed in. Guest device key is the only fallback.
import { decide as decideLocal, type DecideRequest, type DecideResponse } from "../server/decide.ts";
import { fetchWithTimeout } from "./connecting.ts";
import { GENUI_INSTRUCTION } from "./genui";
import type { MediaPart } from "./media";
import { buildGeminiContents, geminiTextReply } from "./gemini-text";

export type { DecideRequest, DecideResponse };

/** Sentinel: key is on the server; decide there, send no key. */
export const SERVER_KEY = "server";

/**
 * Background classifier: server-side when the key is saved on the server (or no
 * client key), direct only for a guest device key.
 */
export async function decide(
  req: DecideRequest,
  apiKey?: string,
): Promise<DecideResponse> {
  if (apiKey && apiKey !== SERVER_KEY) return decideLocal(req, apiKey);
  try {
    const res = await fetchWithTimeout("/api/decide", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(req),
    }, 20_000);
    if (res.ok) return await res.json() as DecideResponse;
  } catch { /* fall through to local rules */ }
  return decideLocal(req, undefined);
}

/** Is a Gemini key saved on the server for this Cloudflare account? */
export async function serverKeyStatus(): Promise<{ saved: boolean; signedIn: boolean }> {
  try {
    const res = await fetchWithTimeout("/api/gemini", { credentials: "same-origin" }, 10_000);
    if (!res.ok) return { saved: false, signedIn: false };
    const data = await res.json() as { saved?: boolean; signedIn?: boolean };
    return { saved: Boolean(data.saved), signedIn: Boolean(data.signedIn) };
  } catch { return { saved: false, signedIn: false }; }
}

/** Save the key on the server (tested there, encrypted, never returned).
 *  Bounded (audit 2027-01-02): a hung POST left Save on "Checking…"
 *  disabled forever with no word why. The server's own Google key test
 *  can take 15s, so the client deadline sits above it. */
export async function saveServerKey(key: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetchWithTimeout("/api/gemini", {
      method: "POST", credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    }, 25_000);
    const data = await res.json().catch(() => null) as
      { ok?: boolean; message?: string; error?: string } | null;
    return res.ok && data?.ok
      ? { ok: true, message: data.message ?? "Key works. Voice and smart actions are ready." }
      : { ok: false, message: data?.error ?? "Could not save the key on the server." };
  } catch { return { ok: false, message: "Could not reach Starfall server. Try again." }; }
}

/** Remove the server key. Reports whether the server confirmed it —
 *  callers must not claim "removed" on a failed or hung DELETE, or the
 *  key stays live on the server while the UI says it is gone. */
export async function removeServerKey(): Promise<boolean> {
  try {
    const res = await fetchWithTimeout("/api/gemini", {
      method: "DELETE", credentials: "same-origin",
    }, 15_000);
    return res.ok;
  } catch { return false; }
}

/** Single-use Live voice token minted on the server from the stored key.
 *  Bounded: a hung token fetch used to leave voice silently not
 *  connecting forever (2026-12-22). Plain error, never the token/key. */
export async function fetchLiveToken(): Promise<
  { token: string } | { error: string }
> {
  try {
    const res = await fetchWithTimeout("/api/gemini?action=live-token", {
      method: "POST", credentials: "same-origin",
    }, 8_000);
    const data = await res.json().catch(() => null) as
      { token?: string; error?: string } | null;
    if (res.ok && data?.token) return { token: data.token };
    return { error: data?.error
      ?? "Voice could not connect. Tap the voice button to try again; typing still works." };
  } catch {
    return { error: "Voice could not connect. Check your connection, then tap the voice button again; typing still works." };
  }
}

const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";

/** Text lane model: typed conversation answers without a Live session. */
export const TEXT_MODEL = "gemini-flash-latest";

export interface TextReplyImage { data: string; mimeType: string }

/**
 * Typed conversation reply (Shifat, 2026-12-22): text must never need
 * the voice button or a Live session. Server-side when the key lives
 * on the server; direct only for a guest device key. Bounded input,
 * plain error, never logs the key or message.
 */
export async function textReply(
  text: string,
  apiKey: string | null,
  opts: { context?: string; images?: TextReplyImage[]; media?: MediaPart[] } = {},
): Promise<{ reply: string } | { error: string }> {
  const clean = text.trim().slice(0, 12_000);
  if (!clean && !opts.images?.length && !opts.media?.length) return { error: "Type something first." };
  if (!apiKey || apiKey === SERVER_KEY) {
    try {
      const res = await fetchWithTimeout("/api/gemini?action=text-reply", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: clean,
          context: (opts.context ?? "").slice(0, 6_000),
          images: (opts.images ?? []).slice(0, 4),
          media: (opts.media ?? []).slice(0, 4),
        }),
      }, 30_000);
      const data = await res.json().catch(() => null) as
        { reply?: string; error?: string } | null;
      if (res.ok && data?.reply) return { reply: data.reply };
      return { error: data?.error ?? "Starfall could not answer just now. Try again." };
    } catch {
      return { error: "No connection right now. Starfall will reconnect by itself." };
    }
  }
  // Guest device key: same text lane, direct to Google, same
  // contents builder + failure words as the server lane.
  const parts: { text?: string; inlineData?: { mimeType: string; data: string } }[] = [
    ...(opts.images ?? []).slice(0, 4).map((img) => ({
      inlineData: { mimeType: img.mimeType, data: img.data },
    })),
    ...(opts.media ?? []).slice(0, 4).map((m) => ({
      inlineData: { mimeType: m.mimeType, data: m.data },
    })),
    { text: clean },
  ];
  const out = await geminiTextReply({
    key: apiKey, model: TEXT_MODEL,
    system: textSystemInstruction(opts.context),
    contents: buildGeminiContents([], parts),
    generation: { maxOutputTokens: 1024 },
  });
  return "reply" in out ? { reply: out.reply } : { error: out.error };
}

export function textSystemInstruction(context?: string): string {
  return "You are Starfall, a quiet, humane assistant. Answer in plain, "
    + "warm, short sentences. The person typed this; reply in text. "
    + "Actions on their apps/devices run through Starfall tools "
    + "separately — never claim you did an action here.\n\n"
    + GENUI_INSTRUCTION
    + (context ? `\n\n${context.slice(0, 6_000)}` : "");
}

/** Harmless key check: list one model. Never logs the key. */
export async function testGeminiKey(apiKey: string): Promise<{ ok: boolean; message: string }> {
  try {
    const res = await fetchWithTimeout(`${GOOGLE}/models?pageSize=1`, {
      headers: { "x-goog-api-key": apiKey },
    }, 8_000);
    if (res.ok) {
      return { ok: true, message: "Key works. Voice and smart actions are ready." };
    }
    if (res.status === 400 || res.status === 403) {
      return { ok: false, message: "Google did not accept that key. Check that you copied the whole key." };
    }
    return { ok: false, message: `Google answered HTTP ${res.status}. Try again in a moment.` };
  } catch {
    return { ok: false, message: "Could not reach Google. Check your connection and try again." };
  }
}

export interface ToolCandidate {
  serverId: string;
  serverName: string;
  tool: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/**
 * No-key demo only: keyword-match a typed/spoken goal against paired tools.
 * Clearly labelled demo in the UI — with a key, Gemini Live does this
 * properly through function calling. Returns null when nothing matches;
 * never invents a tool.
 */
export function matchToolLocally(goal: string, tools: ToolCandidate[]): ToolCandidate | null {
  const words = goal.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const scored = tools.map((t) => {
    const hay = `${t.tool} ${t.description}`.toLowerCase();
    return { t, score: words.filter((w) => hay.includes(w)).length };
  }).sort((a, b) => b.score - a.score);
  return scored[0] && scored[0].score > 0 ? scored[0].t : null;
}
