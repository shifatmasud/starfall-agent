/**
 * Every localStorage key Starfall owns — one registry (DX refactor
 * 2026-12-21). Values are frozen: renaming a value would orphan saved
 * user state, so only add new keys, never change existing ones.
 * public/boot-theme.js mirrors themeMode literally (parser-blocking in
 * <head>, theme-aware loader canvas from first paint) — keep it in sync.
 */
export const STORAGE_KEYS = {
  themeMode: "starfall.themeMode",
  preferredName: "starfall.preferredName",
  greetingName: "starfall.greetingName",
  connectorSync: "starfall.connectorSync.v1",
  autoSyncQueue: "starfall.autoSyncQueue.v1",
  autoSyncLock: "starfall.autoSyncLock.v1",
  voice: "starfall-voice",
  voiceDefaultV2: "starfall.voiceDefault.v2",
  thinking: "starfall-thinking",
  /** Per-account thread cache prefix: starfall.thread.v1.<login|guest> (src/thread.ts). */
  threadPrefix: "starfall.thread.v1.",
  connectVercelStarted: "starfall.connectVercelStarted",
  accountSyncStamp: "starfall.accountSyncStamp.v1",
} as const;
