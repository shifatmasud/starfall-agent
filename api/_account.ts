// Starfall per-account cloud vault — GitHub OAuth identity, default-on.
//
// Every Cloudflare account gets, automatically on first login:
//   - persistent cloud memory (ON by default, opt-out toggle)
//   - 24/7 scheduling/automation profile (ON by default, opt-out toggle)
// No sync code is required for OAuth users. The account payload is
// AES-GCM encrypted at rest in the owner Durable Object SQLite vault with a key
// derived from AUTH_SECRET. Honest trade-off, said plainly in the UI:
// this is server-side encryption, NOT end-to-end — the Starfall server
// can decrypt it to sync devices and run 24/7 schedules. The optional
// sync code remains an extra end-to-end encrypted copy only the user's
// devices can read. Nothing plain is logged; accounts are isolated by
// Cloudflare account id (vault name is a hash of it, never the raw id).
import { del, get, isStoreTimeout, put } from "./_store.js";
import { SECRET_RE } from "./_secret.js";
import { sha256Hex } from "./_auth.js";
import {
  decryptSecret, encryptSecret, readProfile, writeProfile,
  type CloudProfile, type CloudSchedule,
} from "./_cloud.js";
import { UPSY_SERVER_ID, migrateUpsy } from "./_upsy.js";
import { capMemoryRecords, capTombstoned, sanitizeMemoryRecord } from "./_memory-policy.js";
import { sanitizeAiSettings, DEFAULT_AI_SETTINGS, type AiSettings } from "./_ai-settings.js";
import { fixMojibake } from "./_text.js";

export interface AccountSettings {
  memoryEnabled: boolean;
  scheduling24Enabled: boolean;
  schedulesPaused: boolean;
  /** Last pause-all change time; client merges it last-write-wins. */
  schedulesPausedAt: number;
  timezone: string;
  quietStart: string; // "21:30"
  quietEnd: string; // "06:30"
  /** Human preferences: cloud is source of truth, device is cache. */
  prefs: { preferredName:string; themeMode:string; voice:string; thinking:string; sounds:boolean; avatarUrl:string; ai:AiSettings; updatedAt:number };
}

export interface AccountData {
  version: 1;
  provisionedAt: number;
  updatedAt: number;
  settings: AccountSettings;
  records: Record<string, unknown>[];
  schedules: Record<string, unknown>[];
  messages: { id: string; text: string; createdAt: number }[];
  /** Persistent chats per account: every message carries chatId;
   *  tombstones + chat-delete/clear markers included. */
  thread: Record<string, unknown>[];
  /** Which chat is open, last-write-wins across devices. */
  activeChat: { id: string; updatedAt: number };
  /** Synced connector configs (incl. tokens, encrypted at rest like the rest). */
  connectors: Record<string, unknown>[];
  /**
   * Compact cloud tool index for this Cloudflare account: tool/argument
   * metadata only. Never URLs, tokens, private endpoints or schemas.
   * Refreshed on connector connect/change; used for deterministic
   * routing and Live schema injection across devices.
   */
  toolIndex: { updatedAt: number; cards: ToolIndexCard[] };
}

export interface ToolIndexCard {
  id?: string;
  serverId: string;
  serverName: string;
  tool: string;
  app?: string;
  appName?: string;
  description: string;
  args: string;
  destructive: boolean;
}

export const ACCOUNT_DEFAULTS: AccountSettings = {
  memoryEnabled: true,
  scheduling24Enabled: true,
  schedulesPaused: false,
  schedulesPausedAt: 0,
  timezone: "Asia/Dhaka",
  quietStart: "21:30",
  quietEnd: "06:30",
  prefs: { preferredName:"", themeMode:"system", voice:"Nika", thinking:"MINIMAL", sounds:true, avatarUrl:"", ai:{...DEFAULT_AI_SETTINGS}, updatedAt:0 },
};

export async function accountVault(sub: string): Promise<string> {
  return (await sha256Hex(`starfall-account:github:${sub}`)).slice(0, 40);
}
/** Automation profile vault for a Cloudflare account (same derivation as resolveVault). */
export async function automationVault(sub: string): Promise<{ vault: string; authHash: string }> {
  return {
    vault: (await sha256Hex(`starfall-vault:github:${sub}`)).slice(0, 40),
    authHash: await sha256Hex(await sha256Hex(`starfall-auth:github:${sub}`)),
  };
}

export function defaultAccount(now = Date.now()): AccountData {
  return {
    version: 1, provisionedAt: now, updatedAt: now,
    settings: { ...ACCOUNT_DEFAULTS }, records: [], schedules: [], messages: [], thread: [],
    activeChat: { id: "", updatedAt: 0 }, connectors: [],
    toolIndex: { updatedAt: 0, cards: [] },
  };
}

export async function readAccount(sub: string): Promise<AccountData | null> {
  try {
    const vault = await accountVault(sub);
    const result = await get(`accounts/${vault}.json`);
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const stored = JSON.parse(await new Response(result.stream).text()) as { enc?: string };
    if (!stored.enc) return null;
    const plain = await decryptSecret(stored.enc);
    if (!plain) return null;
    const parsed = JSON.parse(plain) as AccountData;
    return {
      ...defaultAccount(parsed.provisionedAt ?? Date.now()),
      ...parsed,
      settings: { ...ACCOUNT_DEFAULTS, ...(parsed.settings ?? {}), prefs: sanitizePrefs((parsed.settings as any)?.prefs) },
      records: Array.isArray(parsed.records) ? parsed.records : [],
      schedules: Array.isArray(parsed.schedules) ? parsed.schedules : [],
      messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      thread: Array.isArray(parsed.thread) ? parsed.thread : [],
      activeChat: parsed.activeChat && typeof parsed.activeChat.id === "string"
        ? { id: parsed.activeChat.id.slice(0, 100), updatedAt: Number(parsed.activeChat.updatedAt ?? 0) || 0 }
        : { id: "", updatedAt: 0 },
      connectors: Array.isArray(parsed.connectors) ? parsed.connectors : [],
      toolIndex: sanitizeToolIndex(parsed.toolIndex, { updatedAt: 0, cards: [] }),
    };
  } catch (e) {
    // STARFALL-7: busy is not "no account" — swallowing a timeout
    // here made ensureAccount provision a default over the real
    // account once the DO freed up. Absent/corrupt still null.
    if (isStoreTimeout(e)) throw e;
    return null;
  }
}

/** Tiny sidecar so conditional sync never decrypts the whole vault. */
export async function accountMeta(sub: string): Promise<{updatedAt:number}|null> {
  try {
    const vault = await accountVault(sub);
    const result = await get(`accounts/${vault}.meta.json`);
    if (!result?.stream) return null;
    const meta = JSON.parse(await new Response(result.stream).text()) as {updatedAt?:unknown};
    return { updatedAt: Number(meta.updatedAt ?? 0) || 0 };
  } catch (e) {
    // STARFALL-7: busy is not "no account" — swallowing a timeout
    // here made ensureAccount provision a default over the real
    // account once the DO freed up. Absent/corrupt still null.
    if (isStoreTimeout(e)) throw e;
    return null;
  }
}
export async function writeAccountMeta(sub: string, updatedAt: number): Promise<void> {
  const vault = await accountVault(sub);
  await put(`accounts/${vault}.meta.json`, JSON.stringify({ updatedAt, version: 1 }));
}
export async function writeAccount(sub: string, data: AccountData): Promise<AccountData> {
  data.updatedAt = Date.now();
  // Tombstone-safe caps everywhere: slicing newest-first dropped
  // delete markers first and deleted things resurrected from stale
  // devices. Records cap by value; other collections reserve markers.
  data.records = capMemoryRecords(
    data.records.map((r) => sanitizeMemoryRecord(r)).filter(Boolean) as never[], 500) as never[];
  data.schedules = capTombstoned(data.schedules, 200);
  data.messages = data.messages.slice(0, 50);
  data.thread = capTombstoned(data.thread ?? [], 650);
  data.connectors = capTombstoned(data.connectors ?? [], 50);
  data.toolIndex = sanitizeToolIndex(data.toolIndex, { updatedAt: 0, cards: [] });
  const vault = await accountVault(sub);
  const enc = await encryptSecret(JSON.stringify(data));
  // Parallel: two sequential DO puts were pure latency floor.
  await Promise.all([
    put(`accounts/${vault}.json`, JSON.stringify({ enc, updatedAt: data.updatedAt, version: 1 })),
    put(`accounts/${vault}.meta.json`, JSON.stringify({ updatedAt: data.updatedAt, version: 1 })),
  ]);
  return data;
}

export async function deleteAccount(sub: string): Promise<void> {
  const vault = await accountVault(sub);
  await del(`accounts/${vault}.json`).catch(() => undefined);
  await del(`accounts/${vault}.meta.json`).catch(() => undefined);
  // Starfall Computer workspace + browser session state go too.
  const computerVault = (await sha256Hex(`starfall-computer:github:${sub}`)).slice(0, 40);
  await del(`computer/${computerVault}.json`).catch(() => undefined);
  const auto = await automationVault(sub);
  await del(`automation/${auto.vault}.json`).catch(() => undefined);
}

/** Schedules are 24/7-cloud by default; only an explicit cloud:false opts out. */
export function asCloudSchedules(schedules: Record<string, unknown>[]): CloudSchedule[] {
  return schedules.slice(0, 200).map((s) => ({
    ...(s as unknown as CloudSchedule),
    cloud: (s as { cloud?: boolean }).cloud !== false,
  }));
}

/**
 * Keep the 24/7 executor profile in step with the account vault, so the
 * cron runs this account's schedules/events even if the PWA never opens
 * again. Preserves paired servers, push, key vault, history and queue.
 */
export async function syncAutomationFromAccount(sub: string, account: AccountData, login?: string): Promise<CloudProfile> {
  const { vault, authHash } = await automationVault(sub);
  const existing = await readProfile(vault);
  if (existing) migrateUpsy(existing);
  const profile: CloudProfile = {
    authHash,
    ownerLogin: login ?? existing?.ownerLogin,
    ownerSub: sub,
    enabled: account.settings.scheduling24Enabled,
    pauseAll: account.settings.schedulesPaused,
    timezone: account.settings.timezone || "Asia/Dhaka",
    schedules: asCloudSchedules(account.schedules),
    // Account connectors replace paired servers, but the one
    // server-side Upsy entry is never carried by the client and must
    // survive every sync (dropping it made Upsy never connect).
    servers: [
      ...((account.connectors ?? []).some((c) => !c.deleted && c.url)
        ? await Promise.all((account.connectors ?? [])
          .filter((c) => !c.deleted && c.url
            && String(c.id) !== UPSY_SERVER_ID && String(c.id) !== "upsy-mcp")
          .map(async (c) => {
            const prior = existing?.servers.find((x) => x.id === String(c.id));
            return {
              id: String(c.id), name: String(c.name ?? "Connector"), url: String(c.url),
              // Root-cause fix: browser strips secrets after server
              // save, so empty incoming token/headers must PRESERVE
              // the stored encrypted credential, never wipe it.
              // (Plaintext token/headers fields here also meant cron
              // read tokenEnc=undefined and header auth silently died.)
              tokenEnc: c.token
                ? await encryptSecret(String(c.token)) : prior?.tokenEnc,
              headersEnc: c.headers
                ? await encryptSecret(String(c.headers)) : prior?.headersEnc,
              scopes: (c.scopes as string[]) ?? [], paused: Boolean(c.paused),
              tools: (c.tools as never[]) ?? [],
            };
          }))
        : (existing?.servers ?? []).filter((s) => s.id !== UPSY_SERVER_ID)),
      ...(existing?.servers.filter((s) => s.id === UPSY_SERVER_ID) ?? []),
    ],
    nestedCache: existing?.nestedCache,
    routeCache: existing?.routeCache,
    pushSubscription: existing?.pushSubscription ?? null,
    byokEnc: existing?.byokEnc ?? null,
    keyOvernight: existing?.keyOvernight,
    // The one server-side Upsy grant (incl. a pending OAuth start)
    // survives account sync; only Connect/Disconnect may change it.
    upsy: existing?.upsy,
    chatgpt: existing?.chatgpt,
    history: existing?.history ?? [],
    runs: existing?.runs ?? {},
    confirmQueue: existing?.confirmQueue ?? [],
    updatedAt: existing?.updatedAt ?? Date.now(),
  };
  // Write-amplification guard: identical profile = no Blob write.
  if (!existing || JSON.stringify({ ...profile, updatedAt: 0 })
    !== JSON.stringify({ ...existing, updatedAt: 0 })) {
    await writeProfile(vault, profile);
  }
  return profile;
}

/** Auto-provision on login: memory + 24/7 scheduling ON by default. */
export async function ensureAccount(sub: string, login?: string): Promise<{ account: AccountData; created: boolean }> {
  const existing = await readAccount(sub);
  if (existing) {
    // Executor profile may predate the account vault; keep it in step,
    // but never override an explicit scheduling opt-out stored here.
    const { vault } = await automationVault(sub);
    const prof = await readProfile(vault);
    if (!prof || (login && !prof.ownerLogin)) await syncAutomationFromAccount(sub, existing, login);
    return { account: existing, created: false };
  }
  const account = await writeAccount(sub, defaultAccount());
  await syncAutomationFromAccount(sub, account, login);
  return { account, created: true };
}


/**
 * Conflict-safe merge: the stored copy and the incoming copy merge by
 * id, last-write-wins (updatedAt, deviceId tie-break), tombstones
 * included. Two devices syncing in the same second can no longer
 * overwrite each other's newer items — the server keeps the union.
 */
function mergeById(
  stored: Record<string, unknown>[], incoming: Record<string, unknown>[], cap: number,
): Record<string, unknown>[] {
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of [...stored, ...incoming]) {
    const id = String(item.id ?? "");
    if (!id) continue;
    const existing = byId.get(id);
    const aAt = Number(item.updatedAt ?? 0), bAt = Number(existing?.updatedAt ?? 0);
    if (!existing || aAt > bAt
      || (aAt === bAt && String(item.deviceId ?? "") >= String(existing.deviceId ?? ""))) {
      byId.set(id, item);
    }
  }
  return [...byId.values()]
    .sort((a, b) => Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0))
    .slice(0, cap);
}

const URL_RE = /https?:\/\/\S+|\b[a-z0-9-]+\.(?:ts\.net|vercel\.app)\S*/gi;

/**
 * Whitelist-sanitize the cloud tool index. Only compact metadata fields
 * survive; URLs/private endpoints/secrets are stripped from text, so a
 * buggy or hostile client cannot park credentials in the index.
 */
export function sanitizeToolIndex(
  input: unknown, base: AccountData["toolIndex"],
): AccountData["toolIndex"] {
  const raw = (input ?? {}) as { updatedAt?: unknown; cards?: unknown };
  if (!Array.isArray(raw.cards)) return base;
  const clean = (v: unknown, cap: number) =>
    fixMojibake(v).replace(URL_RE, "").replace(SECRET_RE, "").slice(0, cap).trim();
  const cards = raw.cards
    .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object"
      && typeof (c as Record<string, unknown>).tool === "string")
    .map((c) => ({
      id: clean(c.id, 240),
      serverId: clean(c.serverId, 80),
      serverName: clean(c.serverName, 80),
      tool: clean(c.tool, 120),
      app: clean(c.app, 80),
      appName: clean(c.appName, 80),
      description: clean(c.description, 160),
      args: clean(c.args, 240),
      destructive: Boolean(c.destructive),
    }))
    .filter((c) => c.tool.length > 0)
    .slice(0, 400);
  // Stable stamp when cards unchanged: a fresh timestamp every sync
  // forced a whole-vault rewrite every minute.
  const sameCards = JSON.stringify(cards) === JSON.stringify(base.cards ?? []);
  return { updatedAt: sameCards ? (base.updatedAt || Number(raw.updatedAt ?? 0) || Date.now()) : (Number(raw.updatedAt ?? 0) || Date.now()), cards };
}

export function sanitizePrefs(raw: unknown) {
  const r=(raw && typeof raw==="object" ? raw : {}) as Record<string,unknown>;
  return { preferredName:String(r.preferredName??"").slice(0,60),
    themeMode:r.themeMode==="light"||r.themeMode==="dark"?r.themeMode:"system",
    voice:String(r.voice??"Nika").slice(0,40)||"Nika",
    thinking:["MINIMAL","LOW","MEDIUM","HIGH"].includes(String(r.thinking))?String(r.thinking):"MINIMAL",
    sounds:r.sounds!==false, ai:sanitizeAiSettings(r.ai), avatarUrl:/^https:\/\/(lh3\.googleusercontent\.com|avatars\.githubusercontent\.com|www\.gravatar\.com|secure\.gravatar\.com)\//.test(String(r.avatarUrl??""))?String(r.avatarUrl).slice(0,500):"", updatedAt:Math.max(0,Number(r.updatedAt??0)||0) };
}
/** Validate + cap an account payload from the client. Secrets refused. */
export function sanitizeAccountInput(
  body: Record<string, unknown>, base: AccountData,
): AccountData {
  const settingsIn = (body.settings ?? {}) as Record<string, unknown>;
  const settings: AccountSettings = {
    memoryEnabled: typeof settingsIn.memoryEnabled === "boolean"
      ? settingsIn.memoryEnabled : base.settings.memoryEnabled,
    scheduling24Enabled: typeof settingsIn.scheduling24Enabled === "boolean"
      ? settingsIn.scheduling24Enabled : base.settings.scheduling24Enabled,
    schedulesPaused: typeof settingsIn.schedulesPaused === "boolean"
      ? settingsIn.schedulesPaused : base.settings.schedulesPaused,
    schedulesPausedAt: Math.max(0, Number(settingsIn.schedulesPausedAt ?? base.settings.schedulesPausedAt ?? 0) || 0),
    timezone: String(settingsIn.timezone ?? base.settings.timezone).slice(0, 60) || "Asia/Dhaka",
    quietStart: /^\d{2}:\d{2}$/.test(String(settingsIn.quietStart ?? ""))
      ? String(settingsIn.quietStart) : base.settings.quietStart,
    quietEnd: /^\d{2}:\d{2}$/.test(String(settingsIn.quietEnd ?? ""))
      ? String(settingsIn.quietEnd) : base.settings.quietEnd,
    prefs: (() => { const incoming = sanitizePrefs(settingsIn.prefs);
      return incoming.updatedAt >= (base.settings.prefs?.updatedAt ?? 0)
        ? incoming : sanitizePrefs(base.settings.prefs); })(),
  };
  // Whitelist every record field: junk fields bloat the encrypted
  // vault toward its payload cap and can silently stop all sync.
  const recordsIn = (Array.isArray(body.records) ? body.records : base.records)
    .map((r) => sanitizeMemoryRecord(r))
    .filter((r) => r !== null && !SECRET_RE.test(r.text)) as unknown as Record<string, unknown>[];
  const records = capMemoryRecords(
    mergeById(base.records, recordsIn, 1000) as never[], 500) as unknown as Record<string, unknown>[];
  const schedulesIn = (Array.isArray(body.schedules) ? body.schedules : base.schedules)
    .filter((s): s is Record<string, unknown> => Boolean(s) && typeof s === "object"
      && typeof (s as Record<string, unknown>).id === "string"
      && typeof (s as Record<string, unknown>).title === "string")
    .map((s) => ({ ...s, cloud: (s as { cloud?: boolean }).cloud !== false }))
    .slice(0, 400);
  const schedules = capTombstoned(mergeById(base.schedules, schedulesIn, 400), 200);
  const messagesIn = (Array.isArray(body.messages) ? body.messages : base.messages)
    .filter((m): m is AccountData["messages"][number] => Boolean(m)
      && typeof (m as { text?: unknown }).text === "string")
    .map((m) => ({ id: String(m.id ?? ""), text: String(m.text).slice(0, 500), createdAt: Number(m.createdAt ?? Date.now()) }))
    .slice(0, 50);
  const messages = [...base.messages, ...messagesIn]
    .filter((m, i, all) => m.id && all.findIndex((x) => x.id === m.id) === i)
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 50);
  const threadIn = (Array.isArray(body.thread) ? body.thread : base.thread ?? [])
    .filter((m): m is Record<string, unknown> => Boolean(m) && typeof m === "object"
      && typeof (m as Record<string, unknown>).id === "string")
    .map((m) => {
      const rawText = typeof m.text === "string" ? m.text : "";
      const deleted = Boolean(m.deleted) || SECRET_RE.test(rawText);
      return {
        id: String(m.id).slice(0, 100),
        chatId: typeof m.chatId === "string" && m.chatId ? m.chatId.slice(0, 100) : "chat_legacy",
        role: m.role === "assistant" ? "assistant" : "user",
        text: deleted ? "" : rawText.slice(0, 4000),
        createdAt: Number(m.createdAt ?? 0) || 0,
        updatedAt: Number(m.updatedAt ?? m.createdAt ?? 0) || 0,
        deviceId: String(m.deviceId ?? "").slice(0, 80),
        deleted,
        attachments: deleted || !Array.isArray(m.attachments) ? [] : m.attachments
          .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === "object")
          .map((a) => ({
            name: String(a.name ?? "file").slice(0, 200),
            size: Math.max(0, Number(a.size ?? 0) || 0),
            kind: ["image", "text", "audio", "video", "doc"].includes(String(a.kind)) ? String(a.kind) : "doc",
            note: String(a.note ?? "").slice(0, 300),
          })).slice(0, 5),
      };
    })
    .slice(0, 1300);
  const thread = capTombstoned(mergeById(base.thread ?? [], threadIn, 1300), 650);
  const connectorsIn = (Array.isArray(body.connectors) ? body.connectors : base.connectors ?? [])
    .filter((c): c is Record<string, unknown> => Boolean(c) && typeof c === "object"
      && typeof (c as Record<string, unknown>).id === "string"
      && typeof (c as Record<string, unknown>).url === "string")
    .map((c) => ({
      id: String(c.id).slice(0, 80), name: String(c.name ?? "Connector").slice(0, 80),
      url: String(c.url).slice(0, 500), token: String(c.token ?? "").slice(0, 2000),
      headers: String(c.headers ?? "").slice(0, 2000),
      proxyUrl: String(c.proxyUrl ?? "").slice(0, 500),
      scopes: Array.isArray(c.scopes) ? c.scopes.slice(0, 10) : [],
      paused: Boolean(c.paused), tools: Array.isArray(c.tools) ? c.tools.slice(0, 200) : [],
      serverSide: Boolean(c.serverSide),
      note: String(c.note ?? "").slice(0, 300),
      updatedAt: Number(c.updatedAt ?? 0), deleted: Boolean(c.deleted),
      deviceId: String(c.deviceId ?? "").slice(0, 80),
    }))
    .slice(0, 100);
  const connectors = capTombstoned(mergeById(base.connectors ?? [], connectorsIn, 100), 50);
  const toolIndex = sanitizeToolIndex(body.toolIndex, base.toolIndex ?? { updatedAt: 0, cards: [] });
  const activeIn = body.activeChat as { id?: unknown; updatedAt?: unknown } | undefined;
  const activeChat = activeIn && typeof activeIn.id === "string"
    && (Number(activeIn.updatedAt ?? 0) || 0) >= (base.activeChat?.updatedAt ?? 0)
    ? { id: activeIn.id.slice(0, 100), updatedAt: Number(activeIn.updatedAt ?? 0) || 0 }
    : (base.activeChat ?? { id: "", updatedAt: 0 });
  return { ...base, settings, records, schedules, messages, thread, activeChat, connectors, toolIndex };
}
