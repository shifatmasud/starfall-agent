// Essential AI settings — canonical, shared by client + server.
// Bare minimum only: model, voice (Gemini), thinking/reasoning,
// creativity (Gemini), reply length. Everything else stays default.
export const GEMINI_MODELS = [
  { id: "gemini-flash-latest", label: "Flash · balanced" },
  { id: "gemini-flash-lite-latest", label: "Flash Lite · fastest" },
] as const;
export interface AiSettings {
  geminiModel: string;
  geminiCreativity: "calm" | "balanced" | "creative";
  geminiLength: "short" | "normal" | "long";
  chatgptModel: string; // "" = plan default
  chatgptReasoning: "low" | "medium" | "high";
  chatgptLength: "short" | "normal" | "long";
}
export const DEFAULT_AI_SETTINGS: AiSettings = {
  geminiModel: GEMINI_MODELS[0].id, geminiCreativity: "balanced",
  geminiLength: "normal", chatgptModel: "", chatgptReasoning: "medium",
  chatgptLength: "normal",
};
const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(String(v) as T) ? String(v) as T : fallback;
export function sanitizeAiSettings(raw: unknown): AiSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    geminiModel: pick(r.geminiModel, GEMINI_MODELS.map((m) => m.id), DEFAULT_AI_SETTINGS.geminiModel),
    geminiCreativity: pick(r.geminiCreativity, ["calm", "balanced", "creative"], "balanced"),
    geminiLength: pick(r.geminiLength, ["short", "normal", "long"], "normal"),
    chatgptModel: /^[A-Za-z0-9._-]{0,80}$/.test(String(r.chatgptModel ?? "")) ? String(r.chatgptModel ?? "") : "",
    chatgptReasoning: pick(r.chatgptReasoning, ["low", "medium", "high"], "medium"),
    chatgptLength: pick(r.chatgptLength, ["short", "normal", "long"], "normal"),
  };
}
export function geminiGeneration(s: AiSettings) {
  return {
    temperature: { calm: 0.4, balanced: 0.7, creative: 1 }[s.geminiCreativity],
    maxOutputTokens: { short: 512, normal: 1024, long: 2048 }[s.geminiLength],
  };
}
export function chatgptParams(s: AiSettings) {
  return {
    reasoning: { effort: s.chatgptReasoning },
    text: { verbosity: { short: "low", normal: "medium", long: "high" }[s.chatgptLength] },
  };
}
