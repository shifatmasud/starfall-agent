/**
 * Voice/text design contract (Shifat, 2026-12-22 09:41 Dhaka):
 * voice only when the person taps the voice button — no auto-ready,
 * no listening on load/reload/return, no tap-anywhere arming.
 * Text never needs voice: typed messages run the server dispatch +
 * text-reply lane with no Live session and no microphone.
 *
 * Pure logic, mock-tested in scripts/test-voice-ready.mjs.
 */

export type VoiceStart = "start" | "wait-tap";

/** Voice starts only on an explicit voice-button tap. Nothing else. */
export function decideVoiceStart(opts: { tappedVoiceButton: boolean }): VoiceStart {
  return opts.tappedVoiceButton ? "start" : "wait-tap";
}

export type TextSendRoute = "live" | "typed-pipeline" | "demo";

/** Where a typed message goes. "typed-pipeline" never opens Live. */
export function textSendRoute(opts: {
  liveOpen: boolean;
  keyReady: boolean;
}): TextSendRoute {
  if (opts.liveOpen) return "live";
  return opts.keyReady ? "typed-pipeline" : "demo";
}

export const VOICE_COPY = {
  denied:
    "Microphone is blocked in this browser, so voice cannot listen. "
    + "Typing still works. Allow the microphone in the browser site "
    + "settings when you want voice back.",
  tapToTalk: "Tap the voice button when you want to talk, or just type.",
  listening: "Listening — just speak, or type.",
} as const;
