/**
 * Calm temporary notifications (Shifat 2026-12-21 18:55 Dhaka):
 * status + activity outcomes stack as small popups at bottom center,
 * then leave by themselves. Homepage status is the same stack
 * (19:03, corrected 19:13): ongoing Listening/Connecting/Working is
 * one sticky popup on the Hello homepage only — never the chat
 * thread or Settings — pinned nearest the composer, updating in
 * place and leaving when the state ends or a thread begins. Never
 * a top-of-page label. Never eye-catchy: no
 * color/icon/sound is attached to a tone here — tone only sets dwell
 * time and live-region urgency in the component. Activity history
 * stays complete in the feed; this module only decides what pops up.
 *
 * Pure logic, mock-tested in scripts/test-toasts.mjs.
 */

export type ToastTone = "neutral" | "success" | "warning" | "error";

/** The one ongoing homepage-status popup (Listening/Connecting/Working). */
export const HOME_STATUS_KEY = "home-status";

export interface ToastNotice {
  /** Semantic identity: same key replaces, never stacks duplicates. */
  key: string;
  text: string;
  tone: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  /**
   * Ongoing state, not an outcome: no auto-dismiss timer. The owner
   * removes it when the state ends, so a live mic is never hidden
   * by a dwell timer or evicted by outcome popups.
   */
  sticky?: boolean;
}

export interface ToastItem extends ToastNotice {
  id: number;
  durationMs: number;
}

/** Three at most: a calm stack, never a wall of popups. */
export const MAX_TOASTS = 3;

export function toastDurationMs(text: string, tone: ToastTone): number {
  const reading = 3200 + Math.max(0, text.trim().length - 28) * 45;
  const floor = tone === "error" ? 5600 : tone === "warning" ? 4800 : 3200;
  return Math.min(9000, Math.max(floor, reading));
}

export function makeToast(id: number, notice: ToastNotice): ToastItem {
  return {
    ...notice,
    id,
    durationMs: notice.sticky ? 0 : toastDurationMs(notice.text, notice.tone),
  };
}

/**
 * Add to the stack (render order: oldest top, newest bottom-center).
 * A notice with an existing key replaces that popup in place — keeping
 * its id so layout motion stays calm — and moves to the newest slot.
 * A sticky homepage-status popup is pinned in the bottom slot nearest
 * the composer: outcomes stack above it and can never evict it.
 */
export function enqueueToast(stack: ToastItem[], next: ToastItem): ToastItem[] {
  const existing = stack.find((t) => t.key === next.key);
  const merged = existing ? { ...next, id: existing.id } : next;
  const all = [...stack.filter((t) => t.key !== next.key), merged];
  const sticky = all.filter((t) => t.sticky);
  const outcomes = all.filter((t) => !t.sticky);
  const room = Math.max(0, MAX_TOASTS - sticky.length);
  return [...(room ? outcomes.slice(-room) : []), ...sticky.slice(-MAX_TOASTS)];
}

/**
 * The one surface that carries ongoing status: the Hello homepage
 * (main page, greeting showing, no thread yet). The chat thread and
 * Settings never get the sticky status popup (Shifat 19:13).
 */
export function isHomepageStatusSurface(state: {
  page: string;
  messageCount: number;
  userText: string;
  agentText: string;
}): boolean {
  return state.page === "main"
    && state.messageCount === 0
    && !state.userText.trim()
    && !state.agentText.trim();
}

/**
 * Derived homepage status word from live state. Connecting wins over
 * Listening (not hearing yet), Working wins while an action runs,
 * idle is "" — no popup, because Ready is the absence of status.
 * Off the homepage it is always "" — chat/Settings stay clean.
 */
/** Libraries.dev Thinking Orbs state for ongoing home status only. */
export type HomeStatusOrbState = "working" | "connecting" | "listening";
export function homeStatusOrbState(text: string): HomeStatusOrbState | null {
  const t = text.trim();
  if (/^working\b/i.test(t)) return "working";
  if (/^connecting\b/i.test(t) || /^still connecting\b/i.test(t)) return "connecting";
  if (/^listening\b/i.test(t)) return "listening";
  return null;
}

export function homeStatusText(state: {
  onHomepage: boolean;
  listening: boolean;
  connecting: boolean;
  busy: boolean;
}): string {
  if (!state.onHomepage) return "";
  if (state.connecting) return "Connecting";
  if (state.busy) return "Working";
  if (state.listening) return "Listening";
  return "";
}

const slug = (text: string): string =>
  text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "notice";

/** One semantic key per real-world event, across status/activity/settings. */
export function toastKey(text: string): string {
  const t = text.trim();
  if (/^connectors connected\.?$/i.test(t) || /\b(re)?connected with \d+ actions?\b/i.test(t)) {
    return "connectors-connected";
  }
  if (/^update ready\.?$/i.test(t)) return "update-ready";
  if (/^copied\.?$/i.test(t) || /^could not copy\b/i.test(t)) return "copy";
  // Voice first: a voice failure that mentions the AI key is still the
  // one voice-status popup, never a second ai-key popup beside it.
  if (/^voice (chat|could not|took too long|is ready)\b|\bvoice chat\b|\bpaused\. voice restarts\b|\bmicrophone is blocked\b|^stopped\.?$/i.test(t)) return "voice-status";
  if (/\b(ai key|key saved|key removed|paste your free key)\b/i.test(t)) return "ai-key";
  if (/\bupsy\b/i.test(t) && /\b(verified|disconnected|sign-in|testing|registering|api key saved|could not reach|connection check)\b/i.test(t)) {
    return "upsy-status";
  }
  if (/^signed in\b.*\bconnecting automatically\b/i.test(t)) return "connectors-connected";
  if (/\b(sent (your )?memories|got \d+ items? from|synced\. got)\b/i.test(t)) return "memory-sync";
  if (/\b(uploaded (copy|\d+ items?))\b/i.test(t)) return "memory-upload";
  if (/\b(always-on schedules|notifications? (are|turned|blocked)|notification prompt)\b/i.test(t)) {
    return slug(t.split(/[.(]/)[0]);
  }
  return slug(t);
}

export function toastTone(text: string): ToastTone {
  const t = text.trim();
  if (/\b(could not|failed|blocked|denied|expired|needs attention|hit a problem|did not work|can't reach|cannot reach|sign-in failed|delete failed|no matching connector|something went wrong)\b/i.test(t)) {
    return "error";
  }
  if (/\b(waiting for your yes|needs your yes|held that|held for safety|not sent yet|sign in .* first|choose a connected|turn on .* first|allow .* first|create a code first|paste .* first|quiet hours|needs your ai key)\b/i.test(t)) {
    return "warning";
  }
  if (/\b(connected|saved|synced|verified|done|turned on|notifications are on|schedule set|i will remember|forgot|deleted|downloaded|uploaded|sent your memories|got \d+ item|auto-setup|installed)\b/i.test(t)) {
    return "success";
  }
  return "neutral";
}

const notice = (text: string): ToastNotice => ({
  key: toastKey(text),
  text: text.trim(),
  tone: toastTone(text),
});

/**
 * Home status → popup. Ongoing state (Listening / Connecting / mic
 * permission) is the one sticky homepage-status popup in the same
 * bottom-center stack; it updates in place and leaves when the state
 * ends. Idle "Ready" never pops up.
 */
export function classifyStatusToast(text: string): ToastNotice | null {
  const t = text.trim();
  if (!t) return null;
  if (/^ready when you are\.?$/i.test(t)) return null;
  if (/^listening\b/i.test(t) || /^(still )?connecting\b/i.test(t) || /^allow the microphone\b/i.test(t)) {
    return { key: HOME_STATUS_KEY, text: t, tone: "neutral", sticky: true };
  }
  return notice(t);
}

/**
 * Activity feed → popup only for meaningful outcomes. Conversation,
 * planning/progress, raw tool payloads, and routine startup sync stay
 * in Activity history without ever catching the eye.
 */
export function classifyActivityToast(text: string, source: string): ToastNotice | null {
  const t = text.trim();
  if (!t || source === "you") return null;
  if (/^(you|starfall|heard|planned|working on|running|matched)\b/i.test(t)) return null;
  if (/^memory (ready|check)\b/i.test(t)) return null;
  if (/^voice chat started\b/i.test(t)) return null;
  if (/^you started speaking\b/i.test(t)) return null;
  if (/^always-on schedules updated\.?$/i.test(t)) return null;
  if (/^signed in as\b/i.test(t)) return null;
  if (/^auto sync will retry\b/i.test(t)) return null;
  // Raw MCP success payloads ("Upsy · tool: {...}") are history, not news.
  if (source === "mcp" && /^.+ · .+: /.test(t) && !/\bfailed\b/i.test(t)) return null;
  // Dispatcher progress arrives with an explicit terminal override from
  // App; its raw feed lines only toast for plain terminal outcomes.
  if (source === "starfall" && !/^(done\.?|okay, stopped\.?|stopped\b|needs your ai key\b|waiting\b|no matching\b|something went wrong\b|action was stopped\b|auto-setup:)/i.test(t)) {
    return null;
  }
  return notice(t);
}
