// Starfall memory — portable & persistent, ON by default.
//
// Every GitHub account is auto-provisioned a cloud vault on login:
// persistent memory + 24/7 scheduling default ON, opt-out toggles.
// Account memory is AES-GCM encrypted at rest in Vercel Blob with a
// server key (not end-to-end — the server syncs devices and runs
// schedules; UI says so plainly). This device keeps an encrypted
// IndexedDB cache for instant/offline recall. Portable extras:
//   1. Export / import one JSON file (download / upload in the UI).
//   2. Optional sync code = extra end-to-end encrypted copy.
//   3. Optional sync through the user's own MCP memory server.
// Secrets are refused at the door: keys, tokens, passwords, codes and
// card-like numbers are never saved as memories. The chat thread itself
// persists per account in the same Vercel vault (src/thread.ts).
import { loadSecret, saveSecret, removeSecret } from "./byok";
import { winsOver } from "./auto-sync";
import type { McpServerConfig, McpToolInfo } from "./mcp";
import { mergeThreadMessages, sanitizeThread, type ThreadMessage } from "./thread";
import {
  applyCandidate, buildEvidencePack, buildWorkingMemory, consolidationPlan,
  detectTemporalIntent, extractFactV2, isCurrent, isForgetRequestV2,
  planManualEdit, rankedRecall, reconcileImport, undoSupersession,
  verifyCitations, type EvidencePack, type LedgerRecord,
} from "./memory-engine";
import { RetrievalIndex, recordsFingerprint } from "./retrieval/index";
import { detectTemporalIntent as detectTemporal } from "./memory-engine";

export type MemoryKind =
  | "profile" | "preference" | "routine" | "person" | "place" | "episode" | "correction";

export const MEMORY_KINDS: { id: MemoryKind; label: string }[] = [
  { id: "profile", label: "About me" },
  { id: "preference", label: "Preference" },
  { id: "routine", label: "Routine" },
  { id: "person", label: "Person" },
  { id: "place", label: "Place" },
  { id: "episode", label: "What happened" },
  { id: "correction", label: "Correction" },
];

export interface MemoryRecord {
  id: string;
  kind: MemoryKind;
  text: string;
  createdAt: number;
  updatedAt: number;
  source: "you said" | "starfall" | "imported" | "synced";
  confidence: number; // 0..1
  /** Tombstone: forgotten here, so cloud sync forgets it everywhere. */
  deleted?: boolean;
  deviceId?: string;
  /** Run in 24/7 cloud even when phone/PWA closed. */
  cloud?: boolean;
  // Ledger ledger fields (all optional, backward compatible with old
  // records, merge, export and cloud sync — see memory-engine.ts).
  validFrom?: number;
  validTo?: number;
  supersedes?: string;
  supersededBy?: string;
  importance?: number;
  lastUsedAt?: number;
  learnedAt?: number;
  trust?: "user-explicit" | "user-stated" | "inferred" | "tool" | "import" | "manual";
  confirmed?: boolean;
  tainted?: boolean;
  quarantined?: boolean;
  expiresAt?: number;
}

export interface MemorySettings {
  enabled: boolean;
  autoSave: boolean;
  /** Cloud persistent memory. ON by default (account vault / sync code). */
  cloudEnabled: boolean;
  /** Explicit opt-outs, so migration/default-on never overrides a choice. */
  cloudMemoryExplicitOff: boolean;
  scheduling24ExplicitOff: boolean;
  /** Defaults migration marker (default-on era). */
  defaultsV2: boolean;
  pendingSync: boolean;
  schedulesPaused: boolean;
  /** Optional MCP memory server sync (separate from Vercel cloud). */
  syncServerId: string; // "" = no sync server chosen
  syncRead: boolean;
  syncWrite: boolean;
  lastSyncAt: number | null;
  /** 24/7 scheduling/automation. ON by default; opt-out toggle. */
  cloud24: boolean;
  /** Opt-in: BYOK key encrypted in cloud vault for Decision 2 server dispatch. */
  cloudKeyVault: boolean;
}

export const DEFAULT_MEMORY_SETTINGS: MemorySettings = {
  enabled: true,
  autoSave: true,
  cloudEnabled: true,
  cloudMemoryExplicitOff: false,
  scheduling24ExplicitOff: false,
  defaultsV2: true,
  pendingSync: false,
  schedulesPaused: false,
  syncServerId: "",
  syncRead: false,
  syncWrite: false,
  lastSyncAt: null,
  cloud24: true,
  cloudKeyVault: false,
};

export function deviceId(): string {
  try {
    let id = localStorage.getItem("starfall-device-id");
    if (!id) {
      id = `dev_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem("starfall-device-id", id);
    }
    return id;
  } catch {
    return "dev_unknown";
  }
}

/** Records the person can see/use — tombstones stay hidden. */
export const visibleRecords = (records: MemoryRecord[]): MemoryRecord[] =>
  records.filter((r) => !r.deleted);

const STORE_NAME = "starfall-memory-v1";
const MAX_RECORDS = 500;
const MAX_TEXT = 500;
/** Compact summary budget injected into a Live session (~300 tokens). */
export const SUMMARY_CHAR_CAP = 1200;

const newId = () =>
  `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

/** Refuse secrets at the door — memory must never hold credentials. */
export function looksSecret(text: string): boolean {
  const t = text.toLowerCase();
  if (/\b(api[_ -]?key|password|passwd|secret|token|otp|one[- ]time code|verification code|pin code|private key|seed phrase|recovery code)\b/.test(t)) return true;
  if (/\b(sk-|AIza|ghp_|github_pat_|xox[bap]-|AKIA)[A-Za-z0-9_-]{8,}/.test(text)) return true;
  if (/\b(?:\d[ -]?){13,19}\b/.test(text)) return true; // card-like number runs
  if (/\bbearer\s+[A-Za-z0-9._-]{12,}/i.test(text)) return true;
  return false;
}

export function cleanMemoryText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_TEXT);
}

export interface ScheduleRecord {
  id: string;
  title: string;
  actionText: string;
  kind: "time" | "event";
  recurrence: "once" | "daily" | "weekdays" | "weekly" | "monthly";
  time: string; // "HH:MM" local
  days: number[]; // 0=Sun..6=Sat for weekly
  onceAt: number | null;
  timezone: string;
  enabled: boolean;
  /** Trusted routine: may run send/delete without asking each time. */
  trusted: boolean;
  nextRunAt: number | null;
  lastRunAt: number | null;
  eventServerId: string;
  eventTool: string;
  eventCondition: string;
  pollMinutes: number;
  createdAt: number;
  updatedAt: number;
  deleted?: boolean;
  deviceId?: string;
  /** Run in 24/7 cloud even when phone/PWA closed. */
  cloud?: boolean;
}

export interface PendingMessage { id: string; text: string; createdAt: number }

export interface MemoryState {
  records: MemoryRecord[];
  schedules: ScheduleRecord[];
  /** Speak/confirm requests queued by other agents via Starfall MCP server. */
  messages: PendingMessage[];
  settings: MemorySettings;
}

let cache: MemoryState | null = null;

/** Load once, then serve from memory — recall stays well under 50ms. */
export async function loadMemory(): Promise<MemoryState> {
  if (cache) return cache;
  let state: MemoryState = { records: [], schedules: [], messages: [], settings: { ...DEFAULT_MEMORY_SETTINGS } };
  try {
    const raw = await loadSecret(STORE_NAME);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<MemoryState>;
      if (Array.isArray(parsed.records)) {
        state.records = parsed.records.filter(isRecord).slice(0, MAX_RECORDS);
      }
      if (Array.isArray((parsed as { messages?: unknown[] }).messages)) {
        state.messages = ((parsed as { messages: PendingMessage[] }).messages)
          .filter((m) => m && typeof m.text === "string").slice(0, 50);
      }
      if (Array.isArray((parsed as { schedules?: unknown[] }).schedules)) {
        state.schedules = ((parsed as { schedules: unknown[] }).schedules)
          .filter(isSchedule).slice(0, 200);
      }
      if (parsed.settings && typeof parsed.settings === "object") {
        const saved = parsed.settings as Partial<MemorySettings>;
        state.settings = { ...DEFAULT_MEMORY_SETTINGS, ...saved };
        if (!saved.defaultsV2) {
          // Default-on migration: cloud memory + 24/7 scheduling turn ON
          // for existing users. Memory enabled/schedulesPaused keep their
          // saved values — false/true there was already an explicit choice
          // under the old defaults. New toggles record explicit opt-outs.
          state.settings.cloudEnabled = true;
          state.settings.cloud24 = true;
          state.settings.defaultsV2 = true;
          state.schedules = state.schedules.map((s) => ({ ...s, cloud: s.cloud !== false }));
        }
      }
    }
  } catch { /* corrupted memory starts fresh, never crashes the voice loop */ }
  cache = state;
  return state;
}

export function isSchedule(x: unknown): x is ScheduleRecord {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  return typeof r.id === "string" && typeof r.title === "string"
    && (r.kind === "time" || r.kind === "event");
}

function isRecord(x: unknown): x is MemoryRecord {
  if (!x || typeof x !== "object") return false;
  const r = x as Record<string, unknown>;
  return typeof r.id === "string" && typeof r.text === "string"
    && MEMORY_KINDS.some((k) => k.id === r.kind);
}

async function persist(state: MemoryState): Promise<void> {
  cache = state;
  await saveSecret(STORE_NAME, JSON.stringify(state));
  try { await navigator.storage?.persist?.(); } catch { /* best effort */ }
}

export async function saveMemorySettings(settings: MemorySettings): Promise<MemoryState> {
  const state = await loadMemory();
  const next = { ...state, settings };
  await persist(next);
  return next;
}

export interface AddResult { state: MemoryState; record: MemoryRecord | null; reason?: string }

export interface AddMemoryOpts {
  trust?: MemoryRecord["trust"];
  confirmed?: boolean;
  tainted?: boolean;
  /** Explicit quarantine override; see memory-engine write gate. */
  quarantine?: boolean;
}

export async function addMemory(
  kind: MemoryKind, text: string,
  source: MemoryRecord["source"] = "you said", confidence = 0.9,
  opts: AddMemoryOpts = {},
): Promise<AddResult> {
  const state = await loadMemory();
  const clean = cleanMemoryText(text);
  if (!clean) return { state, record: null, reason: "Nothing to remember there." };
  if (looksSecret(clean)) {
    return { state, record: null, reason: "That looks like a secret, so I will not save it. Secrets never go in memory." };
  }
  const now = Date.now();
  // Provenance is stamped here, in code, from the call path — never taken
  // from model/tool text. Synced records come from a memory server the
  // person paired themselves: stamped tool/tainted/unconfirmed (lower
  // recall weight, surfaced in consolidation) but not quarantined, while
  // generic tool-derived writes and procedural rules are quarantined.
  const trust = opts.trust ?? (source === "you said" ? "user-stated"
    : source === "imported" ? "import"
    : source === "synced" ? "tool" : "inferred");
  const retractMatch = clean.match(/^No longer lives in\s+(.+)$/i)
    ?? clean.match(/^Not allergic to\s+(.+)$/i);
  const candidate: MemoryRecord & { retract?: { slot: string; value: string }; quarantine?: boolean } = {
    id: newId(), kind, text: clean,
    createdAt: now, updatedAt: now, source,
    confidence: Math.min(1, Math.max(0, confidence)),
    deviceId: deviceId(),
    trust,
    confirmed: opts.confirmed ?? (trust === "user-stated" || trust === "user-explicit"),
    tainted: opts.tainted ?? trust === "tool",
    quarantine: opts.quarantine ?? (source === "synced" ? false : undefined),
    ...(retractMatch
      ? { retract: clean.toLowerCase().startsWith("not allergic")
          ? { slot: `allergy:${retractMatch[1].trim().toLowerCase().replace(/s$/, "")}`,
              value: `allergic to ${retractMatch[1].trim().toLowerCase()}` }
          : { slot: "lives-in", value: retractMatch[1].trim().toLowerCase() } }
      : {}),
  };
  // Ledger reconciliation: ADD / UPDATE / SUPERSEDE / NOOP / QUARANTINE.
  // A corrected fact closes the old line instead of coexisting with it.
  const applied = applyCandidate(state.records as LedgerRecord[], candidate as LedgerRecord, now);
  if (applied.action === "noop") {
    return { state, record: applied.record as MemoryRecord | null, reason: "I already remember that." };
  }
  const records = (applied.records as (MemoryRecord & { retract?: unknown; quarantine?: unknown })[])
    .map(({ retract: _retract, quarantine: _q, ...r }) => r as MemoryRecord)
    .slice(0, MAX_RECORDS);
  const next = { ...state, records };
  await persist(next);
  const record = applied.record
    ? records.find((r) => r.id === applied.record!.id) ?? null
    : null;
  return {
    state: next, record,
    reason: applied.action === "quarantine"
      ? "Held for your review — unconfirmed memories do not get used until you confirm them."
      : applied.action === "supersede"
        ? "Updated — the old version is kept in history, not used."
        : applied.action === "update" ? "Refreshed what I already remembered." : undefined,
  };
}

export async function updateMemory(id: string, text: string): Promise<MemoryState> {
  const state = await loadMemory();
  const clean = cleanMemoryText(text);
  if (!clean || looksSecret(clean)) return state;
  // Manual edit = correction by the person: stamp manual/confirmed and
  // close any other current line it now contradicts.
  const records = planManualEdit(state.records as LedgerRecord[], id, clean)
    .map((r) => r.id === id ? { ...r, deviceId: deviceId() } : r) as MemoryRecord[];
  const next = { ...state, records };
  await persist(next);
  return next;
}

/** Undo a supersession (restore the closed line, close its replacement). */
export async function undoMemorySupersession(id: string): Promise<MemoryState> {
  const state = await loadMemory();
  const next = {
    ...state,
    records: undoSupersession(state.records as LedgerRecord[], id) as MemoryRecord[],
  };
  await persist(next);
  return next;
}

export async function deleteMemory(id: string): Promise<MemoryState> {
  const state = await loadMemory();
  const now = Date.now();
  const next = {
    ...state,
    records: state.records.map((r) =>
      r.id === id ? { ...r, deleted: true, text: "", updatedAt: now, deviceId: deviceId() } : r),
  };
  await persist(next);
  return next;
}

export async function forgetEverything(): Promise<MemoryState> {
  const state = await loadMemory();
  const now = Date.now();
  const next = {
    ...state,
    records: state.records.map((r) =>
      r.deleted ? r : { ...r, deleted: true, text: "", updatedAt: now, deviceId: deviceId() }),
  };
  await persist(next);
  return next;
}

/** Last-write-wins merge per memory item; newer tombstone beats older text. */
export function mergeRecords(local: MemoryRecord[], remote: MemoryRecord[]): MemoryRecord[] {
  const byId = new Map<string, MemoryRecord>();
  for (const r of [...local, ...remote]) {
    const existing = byId.get(r.id);
    if (!existing || winsOver(r, existing)) byId.set(r.id, r);
  }
  return [...byId.values()]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_RECORDS);
}

/** Cached retrieval index over decrypted records. Corpus is capped at
 *  MAX_RECORDS x MAX_TEXT and already in memory, so the index is derived
 *  in memory and never persisted: no plaintext terms at rest, rebuild is
 *  free, invalidation is a content fingerprint. See retrieval/index.ts
 *  for the scale gate on a persistent encrypted index. */
let indexCache: { fingerprint: string; index: RetrievalIndex } | null = null;
function retrievalIndex(all: MemoryRecord[]): RetrievalIndex {
  const fingerprint = recordsFingerprint(all as LedgerRecord[]);
  if (indexCache && indexCache.fingerprint === fingerprint) return indexCache.index;
  const index = new RetrievalIndex(all as LedgerRecord[]);
  indexCache = { fingerprint, index };
  return index;
}

/** Ranked recall (retrieval RRF over exact/roman/stem/trigram/entity).
 *  Current facts only, unless the question is about the past. */
export function recallMemories(all: MemoryRecord[], query: string, limit = 6): MemoryRecord[] {
  const result = retrievalIndex(all).search(query, {
    limit, includeSuperseded: detectTemporal(query),
  });
  return result.hits.map((h) => h.record as MemoryRecord);
}

/** Records that are the current truth (not deleted/superseded/quarantined). */
export const currentRecords = (records: MemoryRecord[]): MemoryRecord[] =>
  records.filter((r) => isCurrent(r as LedgerRecord));

/** Evidence pack for one question: answer / clarify / abstain, cited.
 *  Retrieval decision drives abstention; Ledger framing/citations wrap it. */
export function recallEvidence(all: MemoryRecord[], query: string): EvidencePack {
  const result = retrievalIndex(all).search(query, {
    limit: 8, includeSuperseded: detectTemporal(query),
  });
  return buildEvidencePack(all as LedgerRecord[], query, {
    budgetChars: SUMMARY_CHAR_CAP,
    hits: result.hits.map((h) => ({ record: h.record, score: h.score })),
    decision: result.decision,
  });
}

/** Strip model-cited [mem:] ids that retrieval never returned. */
export function verifyMemoryCitations(text: string, allowedIds: Iterable<string>) {
  return verifyCitations(text, allowedIds);
}

/** Sleep-consolidation diff proposals (never auto-applied). */
export function memoryConsolidationPlan(all: MemoryRecord[]) {
  return consolidationPlan(all as LedgerRecord[], { isSecret: looksSecret });
}

/**
 * Working memory for Live / dispatcher: a small cited set under budget,
 * query-focused when an intent is known, framed as data (not
 * instructions), omitted count stated outright — never a raw dump.
 */
export function memorySummary(all: MemoryRecord[], query?: string): string {
  const queryHitIds = query
    ? retrievalIndex(all).search(query, { limit: 12 }).hits.map((h) => h.record.id)
    : undefined;
  return buildWorkingMemory(all as LedgerRecord[], {
    query, budgetChars: SUMMARY_CHAR_CAP, queryHitIds,
  });
}

/** Portable export — one JSON file the user owns. */
export function exportMemory(state: MemoryState): string {
  return JSON.stringify({
    app: "starfall-memory",
    version: 1,
    exportedAt: new Date().toISOString(),
    records: visibleRecords(state.records),
    schedules: state.schedules.filter((s) => !s.deleted),
    settings: {
      memoryEnabled: state.settings.enabled,
      cloudMemory: state.settings.cloudEnabled,
      scheduling24: state.settings.cloud24,
      schedulesPaused: state.settings.schedulesPaused,
    },
  }, null, 2);
}

export async function importMemory(json: string): Promise<{ state: MemoryState; added: number; skipped: number }> {
  const parsed = JSON.parse(json) as { app?: string; records?: unknown[]; schedules?: unknown[] };
  if (!parsed || !Array.isArray(parsed.records)) {
    throw new Error("That file does not look like a Starfall memory export.");
  }
  const state = await loadMemory();
  const now = Date.now();
  const incoming: MemoryRecord[] = [];
  let skipped = 0;
  for (const raw of parsed.records.slice(0, MAX_RECORDS)) {
    if (!isRecord(raw)) { skipped++; continue; }
    const text = cleanMemoryText(raw.text);
    if (!text || looksSecret(text)) { skipped++; continue; }
    incoming.push({
      ...raw, text, id: newId(), source: "imported",
      createdAt: typeof raw.createdAt === "number" ? raw.createdAt : now,
      updatedAt: now,
      confidence: typeof raw.confidence === "number" ? raw.confidence : 0.8,
    });
  }
  // Import reconciles like a live write: duplicates skipped, contradictions
  // supersede instead of coexisting, provenance stamped import/unconfirmed.
  const reconciled = reconcileImport(
    state.records as LedgerRecord[], incoming as LedgerRecord[], now, { isSecret: looksSecret },
  );
  const incomingSchedules = (parsed.schedules ?? []).filter(isSchedule)
    .map((s) => ({ ...s, cloud: s.cloud !== false }));
  const next = {
    ...state,
    records: (reconciled.records as MemoryRecord[]).slice(0, MAX_RECORDS),
    schedules: mergeSchedules(state.schedules, incomingSchedules),
  };
  await persist(next);
  return { state: next, added: reconciled.added + reconciled.quarantined, skipped: skipped + reconciled.skipped };
}

/**
 * Clear durable statements worth auto-saving (Ledger extraction v2:
 * corrections, retractions, negation/allergy/dislike, Bangla + roman
 * Bangla, person/episode hints; questions, hypotheticals and third-party
 * attribution refused). Deliberately narrow — secrets refused.
 */
export function extractDurableFact(transcript: string): { kind: MemoryKind; text: string } | null {
  const fact = extractFactV2(transcript, { isSecret: looksSecret });
  return fact ? { kind: fact.kind, text: cleanMemoryText(fact.text) } : null;
}

/** Negation-guarded: "don't forget that X" remembers X, never deletes. */
export function isForgetRequest(transcript: string): boolean {
  return isForgetRequestV2(transcript);
}

/* ---- Optional sync through the user's own MCP memory server ---- */

export interface MemoryTools {
  read?: McpToolInfo;
  write?: McpToolInfo;
  remove?: McpToolInfo;
}

/** Discover memory tools on a paired server from its tools/list. */
export function findMemoryTools(server: McpServerConfig): MemoryTools {
  const tools = server.tools.filter((t) => t.allowed);
  const pick = (patterns: RegExp[]) =>
    tools.find((t) => patterns.some((p) => p.test(t.name.toLowerCase())));
  return {
    read: pick([/memory.*(read|search|recall|get|list)/, /(read|search|recall).*memory/, /^memory_read$/]),
    write: pick([/memory.*(write|save|add|store|create|update|suggest)/, /(write|save|add|store).*memory/, /^memory_write$/]),
    remove: pick([/memory.*(delete|forget|remove)/, /(delete|forget|remove).*memory/]),
  };
}

export function hasMemoryTools(server: McpServerConfig): boolean {
  const found = findMemoryTools(server);
  return Boolean(found.read || found.write);
}

/** Fill a memory tool's arguments from its own schema — generic, no server code. */
export function memoryToolArgs(tool: McpToolInfo, payload: string): Record<string, unknown> {
  const props = ((tool.inputSchema?.properties ?? {}) as Record<string, { type?: string }>);
  const keys = Object.keys(props);
  const args: Record<string, unknown> = {};
  const textKeys = ["content", "text", "memory", "value", "query", "input", "note", "observation"];
  let placed = false;
  for (const key of keys) {
    const lower = key.toLowerCase();
    if (!placed && textKeys.some((k) => lower.includes(k))) {
      args[key] = props[key]?.type === "array" ? [payload] : payload;
      placed = true;
    } else if (/name|title|key/.test(lower)) {
      args[key] = "Starfall memory";
    } else if (/type|kind|category/.test(lower)) {
      args[key] = "starfall";
    }
  }
  if (!placed) args.content = payload;
  return args;
}

/** Parse synced memory text back into records (JSON export shape or plain lines). */
export function parseSyncedMemory(text: string): { kind: MemoryKind; text: string }[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed) as { records?: unknown[] };
    if (Array.isArray(parsed.records)) {
      return parsed.records.filter(isRecord)
        .map((r) => ({ kind: r.kind, text: cleanMemoryText(r.text) }))
        .filter((r) => r.text && !looksSecret(r.text));
    }
  } catch { /* plain text below */ }
  return trimmed.split("\n")
    .map((line) => line.replace(/^[-*•]\s*/, "").trim())
    .filter((line) => line.length > 3 && line.length <= MAX_TEXT && !looksSecret(line))
    .slice(0, 100)
    .map((line) => ({ kind: "preference" as MemoryKind, text: line }));
}

/* ---- Vercel cloud memory (ciphertext only) ----
 * Memory lives in your Vercel cloud, encrypted. Only your devices can
 * read it. The sync code derives both the vault address and the
 * encryption key on-device; the server stores ciphertext + an auth hash.
 * Same code on another device = same memory, portable everywhere.
 */

const SYNC_SECRET_NAME = "starfall-sync-secret";

export function generateSyncCode(): string {
  const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  const groups = [0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join(""));
  return `starfall-${groups.join("-")}`;
}

export const normalizeSyncCode = (code: string) =>
  code.trim().toLowerCase().replace(/\s+/g, "");

export async function saveSyncSecret(code: string): Promise<void> {
  await saveSecret(SYNC_SECRET_NAME, normalizeSyncCode(code));
}
export async function loadSyncSecret(): Promise<string | null> {
  return loadSecret(SYNC_SECRET_NAME);
}
export async function removeSyncSecret(): Promise<void> {
  await removeSecret(SYNC_SECRET_NAME);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function cloudKeys(secret: string): Promise<{ vault: string; auth: string; key: CryptoKey }> {
  const vault = (await sha256Hex(`starfall-vault:${secret}`)).slice(0, 40);
  const auth = await sha256Hex(`starfall-auth:${secret}`);
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), "PBKDF2", false, ["deriveKey"],
  );
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: new TextEncoder().encode(vault), iterations: 210_000, hash: "SHA-256" },
    material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"],
  );
  return { vault, auth, key };
}

export interface CloudSyncResult {
  state: MemoryState;
  pulled: number;
  pushed: boolean;
  message: string;
}

/**
 * One sync round: pull cloud ciphertext → decrypt → last-write-wins merge
 * with local (tombstones included) → encrypt merged → push. Offline or
 * server failure keeps local memory and marks pendingSync for retry.
 */
export async function syncCloudMemory(
  secret: string, opts: { github?: boolean } = {},
): Promise<CloudSyncResult> {
  const state = await loadMemory();
  const { vault, auth, key } = await cloudKeys(normalizeSyncCode(secret));
  const headers = { "x-starfall-auth": auth };
  // GitHub mode: server derives the vault from the signed-in account;
  // the sync code remains the encryption key only your devices hold.
  const endpoint = opts.github ? "/api/memory?mode=github" : `/api/memory?vault=${vault}`;
  let remote: MemoryRecord[] = [];
  let remoteSchedules: ScheduleRecord[] = [];
  let remoteMessages: PendingMessage[] = [];
  const getRes = await fetch(endpoint, { headers, credentials: "same-origin" });
  if (getRes.ok) {
    const data = (await getRes.json()) as { iv: string; ciphertext: string };
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(data.iv) }, key, unb64(data.ciphertext),
    );
    const parsed = JSON.parse(new TextDecoder().decode(plain)) as { records?: unknown[]; schedules?: unknown[]; messages?: PendingMessage[] };
    remoteMessages = (parsed.messages ?? []).filter((m) => m && typeof m.text === "string");
    remote = (parsed.records ?? []).filter(isRecord);
    remoteSchedules = (parsed.schedules ?? []).filter(isSchedule);
  } else if (getRes.status === 401) {
    throw new Error("That code does not match your saved cloud copy. Check the code and try again.");
  } else if (getRes.status !== 404) {
    throw new Error(`Could not reach cloud memory (${getRes.status}). Everything on this device is safe.`);
  }
  const merged = mergeRecords(state.records, remote);
  const mergedSchedules = mergeSchedules(state.schedules, remoteSchedules);
  const mergedMessages = [...state.messages, ...remoteMessages]
    .filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
  const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, key,
    new TextEncoder().encode(JSON.stringify({ records: merged, schedules: mergedSchedules, messages: mergedMessages })),
  );
  const putRes = await fetch(endpoint, {
    method: "PUT", credentials: "same-origin",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ iv: b64(iv), ciphertext: b64(new Uint8Array(cipher)) }),
  });
  if (!putRes.ok) throw new Error(`Could not save to cloud memory (${putRes.status}). Everything on this device is safe.`);
  const next: MemoryState = {
    records: merged,
    schedules: mergedSchedules,
    messages: mergedMessages,
    settings: {
      ...state.settings, cloudEnabled: true, cloudMemoryExplicitOff: false, pendingSync: false, lastSyncAt: Date.now(),
    },
  };
  await persist(next);
  return {
    state: next,
    pulled: remote.filter((r) => !r.deleted).length,
    pushed: true,
    message: "Memory synced safely.",
  };
}

/** Delete the cloud copy (local memory stays). Used by forget-cloud + tests. */
export async function deleteCloudMemory(secret: string, opts: { github?: boolean } = {}): Promise<void> {
  const { vault, auth } = await cloudKeys(normalizeSyncCode(secret));
  const endpoint = opts.github ? "/api/memory?mode=github" : `/api/memory?vault=${vault}`;
  const res = await fetch(endpoint, {
    method: "DELETE", headers: { "x-starfall-auth": auth }, credentials: "same-origin",
  });
  if (!res.ok && res.status !== 404) throw new Error(`Could not delete cloud copy (${res.status}).`);
}

export function mergeSchedules(local: ScheduleRecord[], remote: ScheduleRecord[]): ScheduleRecord[] {
  const byId = new Map<string, ScheduleRecord>();
  for (const r of [...local, ...remote]) {
    const existing = byId.get(r.id);
    if (!existing || winsOver(r, existing)) byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 200);
}

export async function saveSchedules(schedules: ScheduleRecord[]): Promise<MemoryState> {
  const state = await loadMemory();
  const next = { ...state, schedules };
  await persist(next);
  return next;
}

/** Vault + auth for the 24/7 automation profile (same sync-code identity). */
export async function automationIdentity(
  secret: string, github: boolean,
): Promise<{ endpoint: string; headers: Record<string, string> }> {
  const { vault, auth } = await cloudKeys(normalizeSyncCode(secret));
  return {
    endpoint: github ? "/api/automation?mode=github" : `/api/automation?vault=${vault}`,
    headers: { "x-starfall-auth": auth },
  };
}

/* ---- GitHub account vault sync (default-on, no sync code needed) ---- */

/** Connector config as synced through the account vault (encrypted at rest). */
export type SyncedConnector = Omit<McpServerConfig, "status"> & {
  updatedAt: number;
  deleted?: boolean;
};

/** Last-write-wins per connector; tombstones stop deleted ones returning. */
export function mergeConnectors(
  local: SyncedConnector[], remote: SyncedConnector[],
): SyncedConnector[] {
  const byId = new Map<string, SyncedConnector>();
  for (const c of [...local, ...remote]) {
    if (!c || typeof c.id !== "string") continue;
    const existing = byId.get(c.id);
    if (!existing || winsOver(c, existing)) byId.set(c.id, c);
  }
  return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 50);
}

export interface AccountSyncResult {
  state: MemoryState;
  pulled: number;
  connectors: SyncedConnector[];
  /** Merged persistent chat thread for this account. */
  thread: ThreadMessage[];
  message: string;
}

/**
 * Sync with the auto-provisioned GitHub account vault: pull → merge
 * (last-write-wins, tombstones included) → push. Server settings win
 * for explicit opt-outs made on another device; local explicit opt-out
 * is pushed up. Account memory is server-side encrypted at rest.
 */
export async function syncAccountMemory(
  localConnectors: SyncedConnector[] = [], localThread: ThreadMessage[] = [],
  toolIndex?: { updatedAt: number; cards: unknown[] },
): Promise<AccountSyncResult> {
  const state = await loadMemory();
  const getRes = await fetch("/api/account", { credentials: "same-origin" });
  if (getRes.status === 401) throw new Error("Sign in to sync your memory.");
  if (!getRes.ok) throw new Error(`Could not load your synced memory (${getRes.status}). Everything on this device is safe.`);
  const data = (await getRes.json()) as {
    settings: { memoryEnabled: boolean; scheduling24Enabled: boolean; schedulesPaused: boolean; timezone: string };
    records: unknown[]; schedules: unknown[]; messages: PendingMessage[];
    connectors?: SyncedConnector[]; thread?: unknown;
  };
  const remote = (data.records ?? []).filter(isRecord);
  const remoteSchedules = (data.schedules ?? []).filter(isSchedule)
    .map((s) => ({ ...s, cloud: s.cloud !== false }));
  const merged = mergeRecords(state.records, remote);
  const mergedSchedules = mergeSchedules(
    state.schedules.map((s) => ({ ...s, cloud: s.cloud !== false })), remoteSchedules);
  const mergedMessages = [...state.messages, ...(data.messages ?? [])]
    .filter((m, i, all) => m && typeof m.text === "string" && all.findIndex((x) => x.id === m.id) === i)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
  const mergedConnectors = mergeConnectors(
    localConnectors, Array.isArray(data.connectors) ? data.connectors : []);
  const mergedThread = mergeThreadMessages(localThread, sanitizeThread(data.thread));
  // Explicit opt-out anywhere wins; otherwise defaults stay ON.
  const memoryEnabled = state.settings.enabled && data.settings.memoryEnabled !== false;
  const scheduling24 = state.settings.cloud24 && data.settings.scheduling24Enabled !== false;
  const settings: MemorySettings = {
    ...state.settings,
    enabled: memoryEnabled,
    cloudEnabled: state.settings.cloudEnabled && !state.settings.cloudMemoryExplicitOff,
    cloud24: scheduling24,
    scheduling24ExplicitOff: !scheduling24,
    schedulesPaused: state.settings.schedulesPaused || Boolean(data.settings.schedulesPaused),
    pendingSync: false, lastSyncAt: Date.now(), defaultsV2: true,
  };
  const putRes = await fetch("/api/account", {
    method: "PUT", credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      settings: {
        memoryEnabled: settings.enabled,
        scheduling24Enabled: settings.cloud24,
        schedulesPaused: settings.schedulesPaused,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka",
        quietStart: "21:30", quietEnd: "06:30",
      },
      records: merged, schedules: mergedSchedules, messages: mergedMessages,
      connectors: mergedConnectors, thread: mergedThread,
      ...(toolIndex ? { toolIndex } : {}),
    }),
  });
  if (!putRes.ok) throw new Error(`Could not save your synced memory (${putRes.status}). Everything on this device is safe.`);
  const next: MemoryState = {
    records: merged, schedules: mergedSchedules, messages: mergedMessages, settings,
  };
  await persist(next);
  return {
    state: next, pulled: remote.filter((r) => !r.deleted).length,
    connectors: mergedConnectors, thread: mergedThread,
    message: "Memory synced.",
  };
}

/** Delete all cloud account data (memory vault + automation profile). */
export async function deleteAccountData(): Promise<void> {
  const res = await fetch("/api/account", { method: "DELETE", credentials: "same-origin" });
  if (!res.ok) throw new Error(`Could not delete account data (${res.status}).`);
}
