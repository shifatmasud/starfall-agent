// Cloud sync vs realtime — realtime always wins (2026-12-23).
//
// Root cause of the fight: the auto-sync engine ran every minute and
// 800ms after every local change, including mid-conversation, then
// applied the merged memory/prefs/connectors/thread back into the
// live session. On a weak phone that meant a whole-vault GET+PUT,
// re-renders, connector reconnects and a Live declaration refresh
// with a system note — all competing with mic/playback. Worse, the
// snapshot taken at round start could be applied over things said
// during the round.
//
// Fix by lane priority, not by tuning timers: while Live is
// connecting or live, sync rounds defer (jobs stay in the persisted
// queue, local state keeps saving on-device as always). A round that
// was already in flight when talk started never applies its snapshot
// mid-talk. When talk ends, one drain runs after a short quiet delay
// so the final transcript is saved locally first. Sync is eventually
// consistent background work; audio is not.

export type LiveLaneState = "off" | "connecting" | "live";

/** Quiet delay after talk ends before the deferred drain runs. */
export const SYNC_AFTER_LIVE_MS = 1_200;

/** True while the realtime lane owns the device: defer sync. */
export function shouldDeferSyncForRealtime(
  liveState: LiveLaneState | null | undefined,
): boolean {
  return liveState === "connecting" || liveState === "live";
}

/** True only on the connecting/live -> off edge: drain once. */
export function syncDrainAfterLive(
  prev: LiveLaneState, next: LiveLaneState,
): boolean {
  return shouldDeferSyncForRealtime(prev) && next === "off";
}

/**
 * Memoh pattern (studied 2026-12-23, patterns only — Memoh is AGPL):
 * runtime fences + a single transcript/projection gate. Memoh keeps
 * realtime as snapshot/delta projections over durable history, commits
 * steps at a barrier inside fenced transactions, broadcasts only
 * lightweight metadata, and on dropped events invalidates + recovers
 * instead of applying stale state.
 *
 * Starfall adaptation: every local mutation bumps a generation fence.
 * A sync round captures the fence at start; if it moved during the
 * round, the round's snapshot is stale — drop it and re-merge from
 * latest local (the dropped-frame recovery), never apply prefs /
 * connectors / thread over newer realtime state.
 */
export interface SyncFence {
  capture(): number;
  bump(): void;
  isStale(captured: number): boolean;
}

export function createSyncFence(): SyncFence {
  let generation = 0;
  return {
    capture: () => generation,
    bump: () => { generation += 1; },
    isStale: (captured) => captured !== generation,
  };
}

/**
 * Projection gate: identical signature = identical projection, so
 * applying it would only re-render / reconnect for nothing. Empty
 * previous signature always counts as changed (first projection).
 */
export function projectionChanged(prevSig: string, nextSig: string): boolean {
  return !prevSig || prevSig !== nextSig;
}
