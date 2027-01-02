import { STORAGE_KEYS } from "./storage-keys";
import { withTimeout } from "./connecting";
// Starfall auto sync — 24/7, no manual sync button.
//
// One coalesced engine (App.tsx) runs on: sign-in, every local change,
// reconnect, tab visible/focus, every minute while open, and service
// worker background-sync wakeups. Failures land in this persisted
// offline queue with exponential backoff; the queue holds only job
// kinds + timing, never secrets or payloads — the data itself already
// lives in the encrypted on-device store, so a queued job simply means
// "run that sync round again when possible".
export type SyncJobKind = "memory" | "automation" | "mcp-memory";

export interface SyncJob {
  kind: SyncJobKind;
  queuedAt: number;
  attempts: number;
  nextRetryAt: number;
}

const QUEUE_KEY = STORAGE_KEYS.autoSyncQueue;
const LOCK_KEY = STORAGE_KEYS.autoSyncLock;
export const AUTO_SYNC_INTERVAL_MS = 60_000;
const LOCK_TTL_MS = 45_000;

/** Backoff: 5s, 15s, 45s, 2m, 5m, then every 5m. Pure for tests. */
export function retryDelayMs(attempts: number): number {
  const steps = [5_000, 15_000, 45_000, 120_000, 300_000];
  return steps[Math.min(Math.max(attempts - 1, 0), steps.length - 1)];
}

export function loadSyncQueue(): SyncJob[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) as SyncJob[] : [];
    return Array.isArray(parsed)
      ? parsed.filter((j) => j && typeof j.kind === "string")
      : [];
  } catch { return []; }
}

function saveSyncQueue(queue: SyncJob[]): void {
  try { localStorage.setItem(QUEUE_KEY, JSON.stringify(queue)); } catch { /* private mode */ }
}

/** Queue a job kind (coalesced: one pending entry per kind). */
export function enqueueSync(kind: SyncJobKind, now = Date.now()): SyncJob[] {
  const queue = loadSyncQueue();
  if (!queue.some((j) => j.kind === kind)) {
    queue.push({ kind, queuedAt: now, attempts: 0, nextRetryAt: now });
    saveSyncQueue(queue);
  }
  return queue;
}

export function completeSyncJob(kind: SyncJobKind): void {
  saveSyncQueue(loadSyncQueue().filter((j) => j.kind !== kind));
}

/** Record a failure; returns when the next automatic retry is due. */
export function failSyncJob(kind: SyncJobKind, now = Date.now()): number {
  const queue = loadSyncQueue();
  const job = queue.find((j) => j.kind === kind)
    ?? { kind, queuedAt: now, attempts: 0, nextRetryAt: now };
  job.attempts += 1;
  job.nextRetryAt = now + retryDelayMs(job.attempts);
  saveSyncQueue([...queue.filter((j) => j.kind !== kind), job]);
  return job.nextRetryAt;
}


export const nextSyncRetryAt = (): number | null => {
  const queue = loadSyncQueue();
  return queue.length ? Math.min(...queue.map((j) => j.nextRetryAt)) : null;
};

/**
 * Cross-tab leader lock: only one tab syncs at a time, so two open
 * tabs never race the same vault. Stale locks expire on their own.
 */
export function acquireSyncLock(owner: string, now = Date.now()): boolean {
  try {
    const raw = localStorage.getItem(LOCK_KEY);
    const lock = raw ? JSON.parse(raw) as { owner: string; at: number } : null;
    if (lock && lock.owner !== owner && now - lock.at < LOCK_TTL_MS) return false;
    localStorage.setItem(LOCK_KEY, JSON.stringify({ owner, at: now }));
    return true;
  } catch { return true; }
}

export function releaseSyncLock(owner: string): void {
  try {
    const raw = localStorage.getItem(LOCK_KEY);
    const lock = raw ? JSON.parse(raw) as { owner: string } : null;
    if (lock?.owner === owner) localStorage.removeItem(LOCK_KEY);
  } catch { /* ignore */ }
}

/**
 * Ask the browser to wake Starfall for sync even when closed:
 * Background Sync (one-shot, fires on reconnect) + Periodic Background
 * Sync (installed PWA, browser-paced). Both are best-effort; the
 * in-page engine covers everything while open. No fallback UI — if the
 * browser refuses, sync still runs on next open/reconnect.
 */
export async function registerBackgroundSync(): Promise<void> {
  try {
    // ready never resolves if registration failed; best-effort only.
    const swReady = navigator.serviceWorker?.ready;
    const reg = swReady ? await withTimeout(swReady, 3_000, "service worker") : undefined;
    if (!reg) return;
    const withSync = reg as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
      periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
    };
    await withSync.sync?.register("starfall-auto-sync").catch(() => {});
    await withSync.periodicSync
      ?.register("starfall-auto-sync-periodic", { minInterval: 15 * 60_000 })
      .catch(() => {});
  } catch { /* best effort */ }
}

/** Deterministic last-write-wins: newer wins, ties break by deviceId. */
export function winsOver(
  a: { updatedAt: number; deviceId?: string },
  b: { updatedAt: number; deviceId?: string },
): boolean {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt;
  return (a.deviceId ?? "") >= (b.deviceId ?? "");
}
