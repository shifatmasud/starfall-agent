/**
 * Live model + voice defaults — one pure, mock-testable module.
 *
 * Gemini Live 1 (`gemini-live-1`, Dec 2026) is Google's recommended
 * production upgrade from Gemini 4 Live: same paid-tier list prices
 * (free tier $0; paid ~$0.005/min audio in + $0.018/min out), improved
 * multi-step tool completion and voice consistency in long sessions,
 * 70+ languages, 2,000+ preset voices. It runs on the existing
 * BidiGenerateContent WebSocket — only the model string changes.
 * Docs: https://aistudio.google.com/docs/models/gemini-live-1
 *
 * Default voice: Nika — warm and approachable (Extended Voice Library
 * human-friendly preset id, passed as prebuiltVoiceConfig.voiceName).
 */
export const LIVE_MODEL = "gemini-live-1";
export const DEFAULT_VOICE = "Nika";
const OLD_DEFAULT_VOICE = "Kore";

/** A small starter set from the 2,000+ preset voice library. */
export const LIVE_VOICES = [
  "Nika", "Kore", "Puck", "Charon", "Fenrir", "Aoede", "Leda", "Orus",
  "Zephyr", "Autonoe", "Callirrhoe", "Enceladus", "Iapetus", "Umbriel",
  "Algieba",
] as const;

/**
 * Voice on load: new devices get Nika; the old Kore default migrates to
 * Nika once; a voice the person picked themselves is always kept, and
 * after migration an explicit Kore choice sticks.
 */
export function resolveVoiceDefault(
  saved: string | null,
  migrated: boolean,
): string {
  if (!saved) return DEFAULT_VOICE;
  if (!migrated && saved === OLD_DEFAULT_VOICE) return DEFAULT_VOICE;
  return saved;
}

export interface LiveSetupOptions {
  voice: string;
  thinking: string;
  systemInstruction: string;
  declarations: unknown[];
  /** Latest SessionResumptionUpdate handle; omit/null = fresh session. */
  resumeHandle?: string | null;
}

/** First WebSocket frame: BidiGenerateContent setup for Gemini Live 1. */
export function buildLiveSetup(opts: LiveSetupOptions) {
  return {
    setup: {
      model: `models/${LIVE_MODEL}`,
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: { prebuiltVoiceConfig: { voiceName: opts.voice } },
        },
        thinkingConfig: { thinkingLevel: opts.thinking },
      },
      systemInstruction: { parts: [{ text: opts.systemInstruction }] },
      tools: opts.declarations.length
        ? [{ functionDeclarations: opts.declarations }]
        : undefined,
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      // Session resumption (Google Live docs): the WebSocket dies at
      // ~10 min and audio sessions cap at 15 min without compression.
      // Empty config enables handle updates; a handle resumes the same
      // session (context kept) on a fresh socket. Sliding-window
      // compression extends the session past the token cap. Both free,
      // no UI, voice only ever starts on the person's tap — a routine
      // socket rotation must never ask for another tap.
      sessionResumption: opts.resumeHandle
        ? { handle: opts.resumeHandle }
        : {},
      contextWindowCompression: { slidingWindow: {} },
    },
  };
}
