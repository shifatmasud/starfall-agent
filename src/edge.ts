/**
 * Edge cases for greater UX/DX (Shifat 2026-12-21 19:06 Dhaka):
 * offline/online, crash recovery after a deploy, hostile storage,
 * and plain-words errors. Pure logic, mock-tested in
 * scripts/test-edge.mjs — components own the DOM side.
 */
import type { ToastNotice } from "./toasts";

/**
 * Connectivity speaks only on a real transition (or first paint
 * already offline), as one calm deduped popup in the same stack.
 * `prev === null` means first observation.
 */
export function connectivityNotice(
  prev: boolean | null,
  online: boolean,
): ToastNotice | null {
  if (prev === online) return null;
  if (!online) {
    return {
      key: "connectivity",
      text: "You are offline. Starfall will reconnect by itself.",
      tone: "warning",
    };
  }
  if (prev === null) return null; // first paint online: silence
  return { key: "connectivity", text: "Back online.", tone: "success" };
}

/**
 * After a deploy, a cached shell can ask for a lazy chunk that no
 * longer exists (Settings is a lazy chunk). Browsers word it
 * differently; all of these mean "reload once for the new version".
 */
export function isChunkLoadError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return /dynamically imported module|loading chunk|importing a module script failed|chunkloaderror/i
    .test(`${error.name} ${error.message}`);
}

/** One auto-reload per minute at most — never a reload loop. */
export const AUTO_RELOAD_WINDOW_MS = 60_000;

export function shouldAutoReload(
  lastReloadAt: number | null,
  now: number,
): boolean {
  if (lastReloadAt === null || !Number.isFinite(lastReloadAt)) return true;
  return now - lastReloadAt >= AUTO_RELOAD_WINDOW_MS;
}

/**
 * Humane error copy. Raw messages, stacks, URLs, and secrets never
 * reach the person; the cause class decides the plain sentence.
 */
export function plainErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (name === "AbortError" || name === "TimeoutError") {
    return "That took too long. Please try again.";
  }
  if (name === "QuotaExceededError" || /quota/i.test(message)) {
    return "This device storage is full, so Starfall could not save that.";
  }
  if (
    error instanceof TypeError
    || /failed to fetch|network|load failed/i.test(message)
  ) {
    return "No connection right now. Starfall will reconnect by itself.";
  }
  return "Something went wrong. Reloading usually fixes it.";
}

/**
 * Voice-start failures in one plain sentence. Raw browser internals
 * (worklet/blob URLs, CSP wording, socket codes) never reach the
 * person — the 2026-12-21 screenshot showed exactly that leak, twice.
 */
export function voiceStartErrorMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : "";
  const message = error instanceof Error ? error.message : "";
  if (name === "NotAllowedError" || /permission|denied|not allowed/i.test(message)) {
    return "Voice could not start. Allow the microphone in browser site settings; typing still works.";
  }
  if (name === "NotFoundError" || /no microphone|device not found/i.test(message)) {
    return "Voice could not start. No microphone was found on this device.";
  }
  if (/took too long|timed out|timeout/i.test(message) || name === "TimeoutError") {
    return "Voice took too long to start. Tap the voice button to try again; typing still works.";
  }
  if (/connection|network|closed while connecting|websocket/i.test(message)) {
    return "Voice could not connect. Check your connection; typing still works.";
  }
  if (/api key|unauthorized|forbidden|\b40[13]\b/i.test(message)) {
    return "Voice could not start. Check your AI key in Settings; typing still works.";
  }
  return "Voice could not start. Reload Starfall; typing still works.";
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * Storage that never throws: private mode, quota, and blocked
 * cookies/storage partitions degrade to "not saved", not a crash.
 */
export function safeStorageGet(
  storage: StorageLike | null | undefined,
  key: string,
): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

export function safeStorageSet(
  storage: StorageLike | null | undefined,
  key: string,
  value: string,
): boolean {
  try {
    if (!storage) return false;
    storage.setItem(key, value);
    return true;
  } catch { return false; }
}

export function safeStorageRemove(
  storage: StorageLike | null | undefined,
  key: string,
): boolean {
  try {
    if (!storage) return false;
    storage.removeItem(key);
    return true;
  } catch { return false; }
}
