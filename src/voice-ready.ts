/**
 * Voice/text design contract (Shifat, 2026-12-22 09:25 Dhaka):
 * "Text shouldn't need voice button. Voice should be ready from the
 * start auto."
 *
 * Pure logic, mock-tested in scripts/test-voice-ready.mjs.
 *
 * Voice auto-ready, as far as the browser legally allows:
 * - Mic permission already granted -> Live starts by itself on
 *   load/reload/return. Nobody taps anything.
 * - Permission not asked yet (or the browser cannot tell us) ->
 *   browsers require a user gesture before mic + audio unlock, so
 *   the first tap/keypress anywhere arms voice. It is never
 *   specifically the voice button, and we never fire a surprise
 *   permission prompt on page load.
 * - Permission denied -> one plain sentence, typing keeps working,
 *   no retry loop.
 * - The person paused voice themselves -> auto-ready respects that
 *   until they explicitly start again.
 *
 * Text never needs voice: typed messages run the dispatcher +
 * text-reply lane with no Live session and no microphone.
 */

export type MicPermission = "granted" | "prompt" | "denied" | "unknown";

export type VoiceAutoStart =
  | "auto-start"
  | "wait-gesture"
  | "denied"
  | "paused"
  | "no-key";

export function decideVoiceAutoStart(opts: {
  keyReady: boolean;
  micPermission: MicPermission;
  userPaused: boolean;
  hasGesture: boolean;
}): VoiceAutoStart {
  if (!opts.keyReady) return "no-key";
  if (opts.userPaused) return "paused";
  if (opts.micPermission === "denied") return "denied";
  if (opts.micPermission === "granted") return "auto-start";
  // "prompt" | "unknown": one gesture anywhere unlocks mic + audio.
  return opts.hasGesture ? "auto-start" : "wait-gesture";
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

export const VOICE_READY_COPY = {
  denied:
    "Microphone is blocked in this browser, so voice cannot listen. "
    + "Typing still works. Allow the microphone in the browser site "
    + "settings when you want voice back.",
  waitingGesture: "Voice is ready. Tap anywhere once and just speak.",
  listening: "Listening — just speak, or type.",
} as const;

/** Best-effort mic permission read; never prompts. */
export async function readMicPermission(): Promise<MicPermission> {
  try {
    const perms = navigator.permissions;
    if (!perms?.query) return "unknown";
    const status = await perms.query(
      { name: "microphone" as PermissionName },
    );
    if (status.state === "granted") return "granted";
    if (status.state === "denied") return "denied";
    return "prompt";
  } catch {
    return "unknown";
  }
}
