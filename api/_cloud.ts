// Starfall 24/7 cloud automation store — owner Durable Object SQLite database.
//
// Why SQLite in the owner DO: strong consistency (no Neon /
// Upstash marketplace install tool), so automation records live as JSON
// documents in the private "starfall-memory" Blob store under
// automation/<vault>.json. Same $0 Hobby tier, server-side executor
// reads them even when the PWA/phone is closed.
//
// Security: 24/7 scheduling is ON by default for every Cloudflare account
// (auto-provisioned profile, opt-out toggle, pause-all). MCP tokens/headers and the optional BYOK
// cloud key vault are AES-GCM encrypted at rest with a key derived
// from AUTH_SECRET; plain values exist only in function memory during
// a run, never logged, never returned by any API.
import { del, get, isStoreTimeout, list, put } from "./_store.js";
import type { ChatgptGrant } from "./_chatgpt.js";
import { readSession, serverSecret, sha256Hex } from "./_auth.js";

export interface CloudSchedule {
  id: string; title: string; actionText: string;
  kind: "time" | "event";
  recurrence: "once" | "daily" | "weekdays" | "weekly" | "monthly";
  time: string; days: number[]; onceAt: number | null; timezone: string;
  enabled: boolean; trusted: boolean; cloud: boolean;
  nextRunAt: number | null; lastRunAt: number | null;
  eventServerId: string; eventTool: string; eventCondition: string;
  pollMinutes: number; deleted?: boolean; updatedAt: number;
}
export interface CloudServer {
  id: string; name: string; url: string;
  tokenEnc?: string; headersEnc?: string;
  scopes: string[]; paused: boolean;
  tools: {
    name: string; description: string; scope: string; allowed: boolean;
    inputSchema?: Record<string, unknown>;
  }[];
}
export interface UpsyGrant {
  clientId: string;
  accessEnc?: string;
  refreshEnc?: string;
  expiresAt?: number;
  pendingEnc?: string;
  /** Grant version: rotation/connect/disconnect stamp. A stale whole-
   * profile write can never overwrite a newer grant (never-disconnect). */
  updatedAt?: number;
  pendingAt?: number;
  /** Explicit disconnect tombstone; only this may clear the grant. */
  disconnected?: boolean;
  lastOkAt?: number;
  healthAt?: number;
  failCount?: number;
  nextRetryAt?: number;
  needsReconnect?: boolean;
}
export interface CloudProfile {
  authHash: string;
  enabled: boolean;
  pauseAll: boolean;
  timezone: string;
  schedules: CloudSchedule[];
  servers: CloudServer[];
  pushSubscription: unknown | null;
  byokEnc: string | null;
  /** Overnight executor may use the stored Gemini key (default off). */
  keyOvernight?: boolean;
  history: { at: number; scheduleId: string; status: string; note: string }[];
  runs: Record<string, string>;
  confirmQueue: { id: string; scheduleId: string; actionText: string; at: number }[];
  /** The one server-side Upsy grant (api/upsy.ts): live app + 24/7, machine-off. */
  /** Owner stamp: cron only spends quota on the deployment owner. */
  ownerLogin?: string;
  ownerSub?: string;
  upsy?: UpsyGrant;
  /** Sign in with ChatGPT grant (api/chatgpt.ts); tokens encrypted. */
  chatgpt?: ChatgptGrant;
  /** Server nested-discovery cache (metadata only, no secrets). */
  nestedCache?: {
    at: number; catalog: string;
    tools: {
      app: string; appName: string; name: string;
      description: string; inputSchema: Record<string, unknown>;
    }[];
  };
  /** Learned successful routes (hashed signatures, no raw intent). */
  routeCache?: import("./_harness.js").LearnedRoute[];
  /** Redacted failure experience + augment-only hints (api/_experience.ts). */
  experience?: import("./_experience.js").ExperienceRecord[];
  /** Legacy name for the same grant; migrated to `upsy` on first read. */
  upsyCloud?: UpsyGrant;
  updatedAt: number;
}

export const VAULT_RE = /^[a-f0-9]{32,64}$/;

export async function resolveVault(req: Request): Promise<{ vault: string; auth: string; sub?: string; login?: string; email?: string; accountId?: string } | null> {
  const url = new URL(req.url);
  if (url.searchParams.get("mode") === "github") {
    const user = await readSession(req);
    if (!user) return null;
    return {
      vault: (await sha256Hex(`starfall-vault:github:${user.sub}`)).slice(0, 40),
      auth: await sha256Hex(`starfall-auth:github:${user.sub}`),
      sub: user.sub, login: user.login, email: user.email, accountId: user.accountId,
    };
  }
  const vault = url.searchParams.get("vault") ?? "";
  const auth = req.headers.get("x-starfall-auth") ?? "";
  if (!VAULT_RE.test(vault) || auth.length < 32 || auth.length > 200) return null;
  return { vault, auth };
}

// Bottleneck destroyed: key derivation ran on EVERY encrypt/decrypt
// (connector proxy decrypted token+headers per JSON-RPC request).
let aesKeyPromise: Promise<CryptoKey> | null = null;
const keyCache = () => (aesKeyPromise ??= (async () => {
  const secret = serverSecret() || "";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`starfall-cloud:${secret}`));
  return crypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
})());
const aesKey = keyCache;
const b64 = (bytes: Uint8Array) => {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(bin);
};
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export async function encryptSecret(plain: string): Promise<string> {
  if (!serverSecret()) throw new Error("server secret not configured");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, await aesKey(), new TextEncoder().encode(plain));
  return `${b64(iv)}.${b64(new Uint8Array(cipher))}`;
}
export async function decryptSecret(stored: string | undefined | null): Promise<string> {
  if (!stored) return "";
  try {
    const [iv, data] = stored.split(".");
    const plain = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: unb64(iv) }, await aesKey(), unb64(data));
    return new TextDecoder().decode(plain);
  } catch { return ""; }
}

// Brief per-instance profile cache: one MCP session is 4 JSON-RPC
// requests (initialize/initialized/list/call) and each used to pay a
// whole-profile Blob read. 2s TTL, invalidated on write/delete in
// this instance; pause/revoke lands within 2s everywhere.
const profileCache = new Map<string, { at: number; profile: CloudProfile }>();
export async function readProfile(vault: string): Promise<CloudProfile | null> {
  const cached = profileCache.get(vault);
  if (cached && Date.now() - cached.at < 2_000) {
    return structuredClone(cached.profile);
  }
  try {
    const result = await get(`automation/${vault}.json`);
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const profile = JSON.parse(
      await new Response(result.stream).text()) as CloudProfile;
    profileCache.set(vault, { at: Date.now(), profile: structuredClone(profile) });
    return profile;
  } catch (e) {
    // STARFALL-7: busy is not "no profile" — a swallowed timeout
    // let sync rebuild the profile without its Upsy grant.
    if (isStoreTimeout(e)) throw e;
    return null;
  }
}
/** Next moment cron must look at this profile; null = never (paused/off). */
/** When the Upsy grant next needs a health keepalive (null = none). */
export function upsyHealthAt(profile: CloudProfile): number | null {
  const g = profile.upsy ?? profile.upsyCloud;
  if (!g?.refreshEnc || g.disconnected) return null;
  if (g.nextRetryAt && g.nextRetryAt > Date.now()) return g.nextRetryAt;
  if (g.failCount || g.needsReconnect) return g.nextRetryAt ?? Date.now();
  if (!g.lastOkAt) return Date.now();
  return g.lastOkAt + 24 * 60 * 60_000;
}
export function nextDueAt(profile: CloudProfile): number | null {
  // Upsy keepalive wakes cron even when schedules are paused/off:
  // the connection must never rot while the app is closed.
  let next: number | null = upsyHealthAt(profile);
  if (!profile.enabled || profile.pauseAll) return next;
  for (const s of profile.schedules ?? []) {
    if (s.deleted || !s.enabled || s.cloud === false) continue;
    const due = s.kind === "time" ? s.nextRunAt
      : (s.lastRunAt == null ? 0 : s.lastRunAt + (s.pollMinutes || 15) * 60_000);
    if (due != null && (next == null || due < next)) next = due;
  }
  return next;
}
async function writeDueIndex(vault: string, profile: CloudProfile): Promise<void> {
  await put(`automation-index/${vault}.json`,
    JSON.stringify({ vault, nextDueAt: nextDueAt(profile),
      upsyHealthAt: upsyHealthAt(profile), updatedAt: profile.updatedAt }));
}
/**
 * Never-disconnect merge: whole-profile writes from stale clones
 * (account sync, connector save, cron) must not overwrite a newer
 * rotated Upsy grant, and an accidental missing grant never wipes a
 * stored one. Only an explicit disconnect tombstone with a newer
 * version clears it. Pending OAuth and health merge by their own
 * stamps so a reconnect start cannot resurrect dead tokens.
 */
function mergeUpsyOnWrite(profile: CloudProfile, current: CloudProfile | null): void {
  const cur = current?.upsy ?? current?.upsyCloud;
  if (!cur) return;
  const inc = profile.upsy ?? profile.upsyCloud;
  const tokenWinner = !inc || (cur.updatedAt ?? 0) > (inc.updatedAt ?? 0) ? cur : inc;
  const pendingWinner = !inc || (cur.pendingAt ?? 0) > (inc.pendingAt ?? 0) ? cur : inc;
  const healthWinner = !inc || (cur.healthAt ?? 0) > (inc.healthAt ?? 0) ? cur : inc;
  const merged: UpsyGrant = {
    ...tokenWinner,
    pendingEnc: pendingWinner.pendingEnc,
    pendingAt: pendingWinner.pendingAt,
    lastOkAt: healthWinner.lastOkAt,
    healthAt: healthWinner.healthAt,
    failCount: healthWinner.failCount,
    nextRetryAt: healthWinner.nextRetryAt,
    needsReconnect: healthWinner.needsReconnect,
  };
  if (merged.disconnected) {
    merged.accessEnc = undefined;
    merged.refreshEnc = undefined;
    merged.needsReconnect = false;
  }
  profile.upsy = merged;
  profile.upsyCloud = undefined;
  const entry = (tokenWinner === cur ? current : profile)
    ?.servers.find((x) => x.id === "upsy")
    ?? profile.servers.find((x) => x.id === "upsy")
    ?? current?.servers.find((x) => x.id === "upsy");
  profile.servers = profile.servers.filter((x) => x.id !== "upsy");
  if (!merged.disconnected && merged.refreshEnc && entry) {
    profile.servers.push({ ...entry, tokenEnc: merged.accessEnc });
  }
}
export async function writeProfile(vault: string, profile: CloudProfile): Promise<void> {
  profileCache.delete(vault);
  // Read current grant before overwriting: correctness over one tiny
  // local SQLite read; this is the no-wipe guarantee.
  let current: CloudProfile | null = null;
  try {
    const result = await get(`automation/${vault}.json`);
    if (result?.stream) {
      current = JSON.parse(await new Response(result.stream).text()) as CloudProfile;
    }
  } catch (e) {
    // Never blind-overwrite when the no-wipe read timed out.
    if (isStoreTimeout(e)) throw e;
    current = null;
  }
  mergeUpsyOnWrite(profile, current);
  profile.updatedAt = Date.now();
  profile.history = profile.history.slice(-100);
  await put(`automation/${vault}.json`, JSON.stringify(profile));
  await writeDueIndex(vault, profile);
}
/** Persist with bounded retries; rotation must land, never swallow. */
export async function writeProfileRetry(
  vault: string, profile: CloudProfile, attempts = 3,
): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    try { await writeProfile(vault, profile); return true; }
    catch { if (i + 1 < attempts) await new Promise((r) => setTimeout(r, 150 * (i + 1))); }
  }
  return false;
}
export async function deleteProfile(vault: string): Promise<void> {
  profileCache.delete(vault);
  await del(`automation/${vault}.json`);
  await del(`automation-index/${vault}.json`);
}
export async function listProfiles(): Promise<{ vault: string; profile: CloudProfile }[]> {
  const { blobs } = await list({ prefix: "automation/", limit: 1000 });
  // Parallel bounded: sequential reads made cron O(profiles x Blob RTT).
  const { mapPool } = await import("./_pool.js");
  const rows = await mapPool(blobs, 8, async (blob) => {
    const vault = blob.pathname.replace("automation/", "").replace(".json", "");
    const profile = await readProfile(vault);
    return profile ? { vault, profile } : null;
  });
  return rows.filter((r): r is { vault: string; profile: CloudProfile } => Boolean(r));
}
/**
 * Cron fast path: read tiny due-index entries, load only due profiles.
 * Idle tick = key lists + small index reads, never every full profile.
 * Legacy profiles without an index trigger one scan + backfill.
 */
export async function listDueProfiles(now = Date.now()): Promise<{ vault: string; profile: CloudProfile }[]> {
  const [{ blobs }, { blobs: indexBlobs }] = await Promise.all([
    list({ prefix: "automation/", limit: 1000 }),
    list({ prefix: "automation-index/", limit: 1000 }),
  ]);
  const { mapPool } = await import("./_pool.js");
  if (indexBlobs.length !== blobs.length) {
    // Backfill ONLY missing indexes. Rewriting every index on a
    // persistent count mismatch (stale index, legacy profile) made
    // every alarm tick a full-profile parse+write burst inside the
    // single DO — the sync CPU lock behind busy consent timeouts.
    const indexed = new Set(indexBlobs.map((b) =>
      b.pathname.replace("automation-index/", "").replace(".json", "")));
    const missing = blobs
      .map((b) => b.pathname.replace("automation/", "").replace(".json", ""))
      .filter((vault) => !indexed.has(vault));
    const rows = await mapPool(missing, 8, async (vault) => {
      const profile = await readProfile(vault);
      if (profile) await writeDueIndex(vault, profile);
      return profile ? { vault, profile } : null;
    });
    const backfilled = rows.filter((r): r is { vault: string; profile: CloudProfile } => Boolean(r));
    if (!missing.length) {
      // Stale indexes only: fall through to the indexed fast path.
    } else if (indexed.size === 0) {
      return backfilled.filter(({ profile }) => { const d = nextDueAt(profile); return d != null && d <= now; });
    }
    // Mixed: newly indexed profiles join the fast path next tick;
    // due ones from this backfill run now, never wait a heartbeat.
    const dueNow = backfilled.filter(({ profile }) => { const d = nextDueAt(profile); return d != null && d <= now; });
    if (!indexed.size) return dueNow;
    const rest = await listDueProfilesIndexed(indexBlobs, now);
    const seen = new Set(dueNow.map((r) => r.vault));
    return [...dueNow, ...rest.filter((r) => !seen.has(r.vault))];
  }
  return listDueProfilesIndexed(indexBlobs, now);
}

async function listDueProfilesIndexed(
  indexBlobs: { pathname: string }[], now: number,
): Promise<{ vault: string; profile: CloudProfile }[]> {
  const { mapPool } = await import("./_pool.js");
  const entries = await mapPool(indexBlobs, 8, async (blob) => {
    const result = await get(blob.pathname);
    if (!result?.stream) return null;
    try { return JSON.parse(await new Response(result.stream).text()) as { vault: string; nextDueAt: number | null; upsyHealthAt?: number | null }; }
    catch { return null; }
  });
  const dueVaults = entries.filter((e) => Boolean(e && (
    (e.nextDueAt != null && e.nextDueAt <= now)
    // Legacy index without the health field: load once to backfill,
    // so an idle Upsy grant starts keepalive without app open.
    || e.upsyHealthAt === undefined))).map((e) => e!.vault);
  const rows = await mapPool(dueVaults, 8, async (vault) => {
    const profile = await readProfile(vault);
    return profile ? { vault, profile } : null;
  });
  return rows.filter((r): r is { vault: string; profile: CloudProfile } => Boolean(r));
}
export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

/* ---- best-effort per-instance rate limit (account/automation APIs) ---- */
const hits = new Map<string, { count: number; resetAt: number }>();
export function rateLimited(key: string, limit = 120): boolean {
  const now = Date.now();
  const entry = hits.get(key);
  if (!entry || entry.resetAt < now) {
    hits.set(key, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}
export function clientIp(req: Request): string {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/* ---- SSRF guard: one canonical private-host check for every proxy ---- */
export function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal")) return true;
  if (h === "metadata.google.internal") return true;
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(h);
  if (m) {
    const a = Number(m[1]); const b = Number(m[2]);
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return h.includes(":");
}
