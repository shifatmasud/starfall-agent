// Starfall 24/7 cloud automation store — private Vercel Blob database.
//
// Why Blob: Vercel tooling here exposes Blob provisioning only (no Neon /
// Upstash marketplace install tool), so automation records live as JSON
// documents in the private "starfall-memory" Blob store under
// automation/<vault>.json. Same $0 Hobby tier, server-side executor
// reads them even when the PWA/phone is closed.
//
// Security: 24/7 scheduling is ON by default for every GitHub account
// (auto-provisioned profile, opt-out toggle, pause-all). MCP tokens/headers and the optional BYOK
// cloud key vault are AES-GCM encrypted at rest with a key derived
// from AUTH_SECRET; plain values exist only in function memory during
// a run, never logged, never returned by any API.
import { del, get, list, put } from "@vercel/blob";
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
  /** Server nested-discovery cache (metadata only, no secrets). */
  nestedCache?: {
    at: number; catalog: string;
    tools: {
      app: string; appName: string; name: string;
      description: string; inputSchema: Record<string, unknown>;
    }[];
  };
  /** Legacy name for the same grant; migrated to `upsy` on first read. */
  upsyCloud?: UpsyGrant;
  updatedAt: number;
}

export const VAULT_RE = /^[a-f0-9]{32,64}$/;

export async function resolveVault(req: Request): Promise<{ vault: string; auth: string; sub?: string; login?: string } | null> {
  const url = new URL(req.url);
  if (url.searchParams.get("mode") === "github") {
    const user = await readSession(req);
    if (!user) return null;
    return {
      vault: (await sha256Hex(`starfall-vault:github:${user.sub}`)).slice(0, 40),
      auth: await sha256Hex(`starfall-auth:github:${user.sub}`),
      sub: user.sub, login: user.login,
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
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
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
    const result = await get(`automation/${vault}.json`, { access: "private" });
    if (!result || result.statusCode !== 200 || !result.stream) return null;
    const profile = JSON.parse(
      await new Response(result.stream).text()) as CloudProfile;
    profileCache.set(vault, { at: Date.now(), profile: structuredClone(profile) });
    return profile;
  } catch { return null; }
}
export async function writeProfile(vault: string, profile: CloudProfile): Promise<void> {
  profileCache.delete(vault);
  profile.updatedAt = Date.now();
  profile.history = profile.history.slice(-100);
  await put(`automation/${vault}.json`, JSON.stringify(profile), {
    access: "private", allowOverwrite: true, addRandomSuffix: false,
    contentType: "application/json", cacheControlMaxAge: 0,
  });
}
export async function deleteProfile(vault: string): Promise<void> {
  profileCache.delete(vault);
  await del(`automation/${vault}.json`);
}
export async function listProfiles(): Promise<{ vault: string; profile: CloudProfile }[]> {
  const { blobs } = await list({ prefix: "automation/", limit: 1000 });
  // Parallel bounded: sequential reads made cron O(profiles x Blob RTT).
  const { mapPool } = await import("../src/pool.ts");
  const rows = await mapPool(blobs, 8, async (blob) => {
    const vault = blob.pathname.replace("automation/", "").replace(".json", "");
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
