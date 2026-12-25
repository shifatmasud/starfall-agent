// Google text lane, shared by server (api/gemini.ts) and guest
// device-key (src/gemini.ts) callers — one contents builder, one
// failure classifier, never two copies drifting apart.
//
// RCA (2026-12-25, starfall_model_ask 502): every Google failure was
// flattened to a generic 502, so Sentry showed a break with no cause
// and the person got no actionable words. Likely triggers, all now
// handled: thread ending in a user turn + a new user turn appended
// (contents must alternate user/model), empty parts, thinking eating
// a small maxOutputTokens budget (MAX_TOKENS, no text), transient
// Google 5xx, and expected quota/key/model/safety answers that are
// not server breaks and must not become Sentry 502 noise.
const GOOGLE = "https://generativelanguage.googleapis.com/v1beta";

export interface GeminiPart { text?: string; inlineData?: { mimeType: string; data: string } }
export interface GeminiContent { role: "user" | "model"; parts: GeminiPart[] }

/** Alternating user/model contents: merge same-role neighbours,
 *  drop empty text, never start with a model turn. */
export function buildGeminiContents(
  thread: { role: string; text: string }[],
  currentParts: GeminiPart[],
): GeminiContent[] {
  const out: GeminiContent[] = [];
  const push = (role: "user" | "model", parts: GeminiPart[]) => {
    const clean = parts.filter((p) => p.inlineData || String(p.text ?? "").trim());
    if (!clean.length) return;
    const last = out[out.length - 1];
    if (last && last.role === role) {
      // Merge text into one part so the turn reads as one message.
      const text = [...last.parts, ...clean]
        .map((p) => String(p.text ?? "").trim()).filter(Boolean).join("\n\n");
      const media = [...last.parts, ...clean].filter((p) => p.inlineData);
      last.parts = [...media, ...(text ? [{ text }] : [])];
    } else {
      out.push({ role, parts: clean });
    }
  };
  for (const m of thread ?? []) {
    push(m.role === "user" ? "user" : "model", [{ text: String(m.text ?? "") }]);
  }
  while (out.length && out[0].role === "model") out.shift();
  push("user", currentParts);
  return out;
}

export type GeminiTextResult =
  | { reply: string }
  | { error: string; status: number; reason: string; upstreamStatus?: number };

interface GoogleBody {
  candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] } }[];
  promptFeedback?: { blockReason?: string };
  error?: { status?: string; message?: string };
}

type GeminiFailure = { error: string; status: number; reason: string; upstreamStatus?: number; retryable: boolean };
function classify(status: number, data: GoogleBody | null): GeminiFailure {
  const finish = data?.candidates?.[0]?.finishReason ?? "";
  const blocked = data?.promptFeedback?.blockReason
    || (finish === "SAFETY" || finish === "PROHIBITED_CONTENT" ? finish : "");
  if (blocked) {
    return { error: "Google would not answer that one. Please rephrase and try again.", status: 400, reason: "blocked", retryable: false };
  }
  if (finish === "MAX_TOKENS") {
    return { error: "Starfall ran out of room to answer. Try again.", status: 502, reason: "max_tokens", retryable: true };
  }
  if (status === 429) {
    return { error: "Google quota or rate limit reached for this key (HTTP 429). Wait a moment, then try again.", status: 429, reason: "quota", upstreamStatus: status, retryable: false };
  }
  if (status === 404) {
    return { error: "Google says that model is not available for this key (HTTP 404). Pick the other Gemini model in Settings.", status: 400, reason: "model", upstreamStatus: status, retryable: false };
  }
  if (status >= 400 && status < 500) {
    // Sanitized upstream words (never key/body echo): "check key"
    // alone hid model/thinking rejections for a whole night.
    const msg = String(data?.error?.message ?? "").replace(/key=[^\s&]+/gi, "key=[hidden]").slice(0, 160);
    return { error: `Google did not accept the request (HTTP ${status})${msg ? `: ${msg}` : ". Check the AI key and Gemini model in Settings."}`, status: 400, reason: "rejected", upstreamStatus: status, retryable: false };
  }
  return {
    error: status
      ? `Google could not answer just now (HTTP ${status}). Try again in a moment.`
      : "Could not reach Google. Try again in a moment.",
    status: 502, reason: status ? "upstream" : "network",
    ...(status ? { upstreamStatus: status } : {}), retryable: true,
  };
}

const thinkingIdxByModel = new Map<string, number>();
type FetchImpl = (url: string, init: {
  method: string; headers: Record<string, string>; body: string; signal?: AbortSignal;
}) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/** One Google text call; transient/max-tokens retry once, thinking
 *  config variants retry on thinking-related 400 only. */
export async function geminiTextReply(opts: {
  key: string; model: string; system: string; contents: GeminiContent[];
  generation?: { temperature?: number; maxOutputTokens?: number };
  fetchImpl?: FetchImpl; timeoutMs?: number;
}): Promise<GeminiTextResult> {
  const fetchImpl = opts.fetchImpl ?? (fetch as unknown as FetchImpl);
  // Thinking off by default: dynamic thinking on flash-latest timed
  // out the whole 25s deadline even on "hello" (2026-12-26 e2e).
  // Gemini 3 aliases reject thinkingBudget; retry thinkingLevel
  // minimal, then no thinkingConfig. Fast 400s, never a timeout.
  // Gemini 3 flash aliases reject thinkingBudget; lite/older
  // accept it. Order by family so the first attempt is the
  // accepted one — probing cost a round trip every cold isolate.
  const thinkingVariants: (Record<string, unknown> | null)[] =
    /lite|2\.|1\./.test(opts.model)
      ? [{ thinkingBudget: 0 }, { thinkingLevel: "minimal" }, null]
      : [{ thinkingLevel: "minimal" }, { thinkingBudget: 0 }, null];
  // Cache the variant Google accepted per model (isolate-local):
  // probing budget->minimal->none on every call wasted a round
  // trip and, on the null variant, re-enabled dynamic thinking
  // (model_ask 26s, 2026-12-26).
  let thinkingIdx = thinkingIdxByModel.get(opts.model) ?? 0;
  let transientRetries = 0;
  let maxOutputTokens = Math.min(8192, Math.max(512, opts.generation?.maxOutputTokens ?? 1024));
  let last: GeminiFailure | null = null;
  // One shared deadline across attempts: per-attempt 30s + retry was
  // 60s+ (model_ask 36-64s, client gave up first). Agy RCA 2026-12-26.
  const deadline = Date.now() + (opts.timeoutMs ?? 25_000);
  for (let attempt = 0; attempt < 4; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining < 2_000) { last ??= { error: "Google took too long to answer. Try again.", status: 504, reason: "timeout", retryable: false }; break; }
    try {
      const res = await fetchImpl(`${GOOGLE}/models/${opts.model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": opts.key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: opts.system }] },
          contents: opts.contents,
          generationConfig: { ...opts.generation, maxOutputTokens,
            ...(thinkingVariants[thinkingIdx]
              ? { thinkingConfig: thinkingVariants[thinkingIdx] } : {}) },
        }),
        signal: AbortSignal.timeout(remaining),
      });
      const data = await res.json().catch(() => null) as GoogleBody | null;
      const reply = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "").join("").trim();
      if (res.ok && reply) { thinkingIdxByModel.set(opts.model, thinkingIdx); return { reply: reply.slice(0, 12_000) }; }
      last = classify(res.ok ? 200 : res.status, data);
      const upstreamMsg = String((data?.error as { message?: string } | undefined)?.message ?? "");
      // Any 400 may be the thinking config (Google's message does
      // not always name it — flash-lite-latest 400, 2026-12-26);
      // variants are finite and fast, key errors just fail thrice.
      if (!res.ok && res.status === 400
        && thinkingIdx < thinkingVariants.length - 1) {
        thinkingIdx += 1; last = { ...last, retryable: true };
        if (!thinkingVariants[thinkingIdx]) maxOutputTokens = Math.max(2048, maxOutputTokens);
      }
      if (res.ok && !reply && last.reason === "upstream") {
        last = { error: "Starfall could not answer just now. Try again.", status: 502, reason: "empty", retryable: true };
      }
    } catch (e) {
      const timedOut = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      last = timedOut
        ? { error: "Google took too long to answer. Try again.", status: 504, reason: "timeout", retryable: false }
        : classify(0, null);
    }
    if (!last.retryable || attempt === 3) break;
    if (last.reason !== "rejected" && transientRetries >= 1) break;
    if (last.reason !== "rejected") transientRetries += 1;
    if (last.reason === "max_tokens") maxOutputTokens = Math.min(8192, maxOutputTokens * 2);
    else if (last.reason !== "rejected") await new Promise((r) => setTimeout(r, 400));
  }
  const { retryable: _retryable, ...result } = last!;
  return result as GeminiTextResult;
}
