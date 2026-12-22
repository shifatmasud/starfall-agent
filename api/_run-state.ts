// Cloud-offline run state — pure decisions for the 24/7 executor.
//
// Inversion first: what silently kills background work when the app
// is closed and the phone is off?
//  - a transient tool/network failure marked "failed" forever
//  - a reminder due in quiet hours held, then advanced past (lost)
//  - a crash mid-run leaving "running" blocking every later tick
// Each is a state with a bounded way out, encoded in the existing
// profile.runs[runKey] string so no schema migration is needed:
//   "running:<attempt>:<startedAt>"  "failed:<attempt>:<failedAt>"
//   "held:<heldAt>"                  anything else = terminal
// Legacy plain "running"/"failed" (pre-retry builds) stay terminal:
// their schedules already advanced, re-running could duplicate.

export const MAX_ATTEMPTS = 3;
export const STALE_RUNNING_MS = 10 * 60_000;
export const HEARTBEAT_MS = 5 * 60_000;
const HELD_RECHECK_MS = 30 * 60_000;

export function backoffMs(attempt: number): number {
  return attempt <= 1 ? 5 * 60_000 : 15 * 60_000;
}

export type RunStateKind = "none" | "running" | "failed" | "held" | "terminal";
export interface RunState { kind: RunStateKind; attempts: number; at: number }

export function parseRunState(value: string | undefined): RunState {
  if (!value) return { kind: "none", attempts: 0, at: 0 };
  const m = /^(running|failed):(\d+):(\d+)$/.exec(value);
  if (m) return { kind: m[1] as RunStateKind, attempts: Number(m[2]), at: Number(m[3]) };
  const h = /^held:(\d+)$/.exec(value);
  if (h) return { kind: "held", attempts: 0, at: Number(h[1]) };
  return { kind: "terminal", attempts: 0, at: 0 };
}

export function encodeRunState(
  kind: "running" | "failed" | "held", attempts: number, at: number,
): string {
  return kind === "held" ? `held:${at}` : `${kind}:${attempts}:${at}`;
}

export interface RunDecision {
  action: "run" | "wait" | "skip";
  /** 1-based attempt number when action is "run". */
  attempt: number;
  /** When the executor should wake again for this run (wait only). */
  wakeAt: number | null;
}

export function decideRun(
  value: string | undefined, now: number, opts: { quiet?: boolean } = {},
): RunDecision {
  const s = parseRunState(value);
  switch (s.kind) {
    case "none":
      return { action: "run", attempt: 1, wakeAt: null };
    case "held":
      return opts.quiet
        ? { action: "wait", attempt: 1, wakeAt: now + HELD_RECHECK_MS }
        : { action: "run", attempt: 1, wakeAt: null };
    case "running":
      // Fresh: another tick owns it. Stale: that tick crashed —
      // retry counts as the next attempt, still bounded.
      if (now - s.at < STALE_RUNNING_MS) {
        return { action: "wait", attempt: s.attempts, wakeAt: s.at + STALE_RUNNING_MS };
      }
      return s.attempts >= MAX_ATTEMPTS
        ? { action: "skip", attempt: s.attempts, wakeAt: null }
        : { action: "run", attempt: s.attempts + 1, wakeAt: null };
    case "failed": {
      if (s.attempts >= MAX_ATTEMPTS) {
        return { action: "skip", attempt: s.attempts, wakeAt: null };
      }
      const readyAt = s.at + backoffMs(s.attempts);
      return now >= readyAt
        ? { action: "run", attempt: s.attempts + 1, wakeAt: null }
        : { action: "wait", attempt: s.attempts, wakeAt: readyAt };
    }
    default:
      return { action: "skip", attempt: 0, wakeAt: null };
  }
}

/** Alarm wake times: soon enough to matter, never a busy loop. */
export function clampWake(wakeAt: number, now: number): number {
  return Math.min(Math.max(wakeAt, now + 30_000), now + HEARTBEAT_MS);
}
