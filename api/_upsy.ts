// The one server-side Upsy connection (Shifat 2026-12-21 22:37 Dhaka:
// "It should be same server. No need extra cloud. No need client side.").
//
// Zero split: a single OAuth grant lives on Starfall's server, encrypted
// per Cloudflare account. The live app reaches Upsy through /api/upsy (the
// browser never holds a token) and the 24/7 executor uses the very same
// grant, so Upsy works identically with the machine on or off.
import {
  encryptSecret, decryptSecret, type CloudProfile,
} from "./_cloud.js";
import { parseMcpHttpResponse } from "./_mcp-call.js";
import { currentVault } from "./_store.js";

export const UPSY_CONNECT_URL = "https://upsy.ai/connect";
export const UPSY_AUTHORIZE = "https://upsy.ai/oauth/authorize";
export const UPSY_TOKEN = "https://upsy.ai/api/oauth/token";

/**
 * Client ID Metadata Document (CIMD): Starfall's OAuth client_id is
 * this deployment's own metadata URL. Upsy fetches it to learn the
 * redirect URI. No dynamic registration call — registration is
 * rate-limited 30/hour/IP and Vercel egress IPs are shared, so
 * registering on every Connect tap made Upsy never connect.
 */
export function upsyClientId(origin: string): string {
  return `${origin}/api/upsy?action=client-metadata`;
}
export function clientMetadata(origin: string) {
  return {
    client_id: upsyClientId(origin),
    client_name: "Starfall Agent",
    client_uri: origin,
    redirect_uris: [`${origin}/api/upsy`],
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  };
}
/** Server entry id in the executor profile. Legacy id was "upsy-cloud". */
export const UPSY_SERVER_ID = "upsy";
const LEGACY_SERVER_ID = "upsy-cloud";

/**
 * Migrate a legacy split-era profile in place: grant field and server
 * entry renamed to the one server-side Upsy. Returns true if changed.
 * A stale client-uploaded "upsy-mcp" entry is dropped — the server
 * grant supersedes any token a browser once held.
 */
export function migrateUpsy(profile: CloudProfile): boolean {
  let changed = false;
  if (!profile.upsy && profile.upsyCloud) {
    profile.upsy = profile.upsyCloud;
    changed = true;
  }
  if (profile.upsyCloud) {
    profile.upsyCloud = undefined;
    changed = true;
  }
  const before = profile.servers.length;
  profile.servers = profile.servers.filter((s) => s.id !== "upsy-mcp");
  if (profile.servers.length !== before) changed = true;
  for (const server of profile.servers) {
    if (server.id === LEGACY_SERVER_ID) {
      server.id = UPSY_SERVER_ID;
      server.name = "Upsy";
      changed = true;
    }
  }
  return changed;
}

export function upsyConnected(profile: CloudProfile): boolean {
  const g = profile.upsy ?? profile.upsyCloud;
  return Boolean(g?.refreshEnc && !g.disconnected);
}

/** Keepalive cadence: prove + rotate the grant at least this often,
 * even if nobody opens Starfall, so refresh tokens never rot idle. */
export const UPSY_KEEPALIVE_MS = 24 * 60 * 60_000; // refresh lives 30d (upstash/upsy docs); daily rotation is ample, hourly churn races reuse-cancellation
export function upsyHealthDue(profile: CloudProfile, now = Date.now()): boolean {
  const g = profile.upsy ?? profile.upsyCloud;
  if (!g?.refreshEnc || g.disconnected) return false;
  if (g.nextRetryAt && g.nextRetryAt > now) return false;
  if (g.failCount || g.needsReconnect) return true;
  // Access expiry (15m) is NOT health due: forcing refresh on every
  // status/cron made parallel isolates replay one refresh token;
  // Upsy reuse within 5m cancels the first rotation -> grant dies.
  if (!g.lastOkAt) return true;
  return g.lastOkAt <= now - UPSY_KEEPALIVE_MS;
}

function inferScope(toolName: string): string {
  const n = toolName.toLowerCase();
  if (/delete|remove|uninstall|wipe|erase|drop|kill/.test(n)) return "delete";
  if (/send|post|publish|submit|pay|buy|transfer|share/.test(n)) return "send";
  if (/type|write|input|fill|paste|set_|edit|create|save/.test(n)) return "type";
  if (/click|tap|press|scroll|swipe|open|launch|navigate|back|home/.test(n)) return "click";
  return "read";
}

/** Fetch Upsy tool list server-side so the executor has candidates. */
export async function fetchUpsyTools(accessToken: string) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    Authorization: `Bearer ${accessToken}`,
  };
  const rpc = async (payload: unknown, session?: string) => {
    const res = await fetch(UPSY_CONNECT_URL, {
      method: "POST",
      headers: { ...headers, ...(session ? { "Mcp-Session-Id": session } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    return {
      parsed: parseMcpHttpResponse<{
        result?: { tools?: { name: string; description?: string; inputSchema?: Record<string, unknown> }[] };
      }>(res.status, text, (payload as { id?: number }).id),
      session: res.headers.get("mcp-session-id") ?? session,
    };
  };
  const init = await rpc({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "starfall", version: "1.0" } },
  });
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, init.session).catch(() => undefined);
  const { parsed } = await rpc({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, init.session);
  return (parsed.result?.tools ?? []).slice(0, 200).map((t) => ({
    name: t.name,
    description: String(t.description ?? "").slice(0, 300),
    scope: inferScope(t.name),
    allowed: true,
    inputSchema: t.inputSchema,
  }));
}

/** Store/refresh the grant + its executor server entry (one Upsy). */
export async function storeUpsyGrant(
  profile: CloudProfile,
  grant: { clientId: string; access: string; refresh?: string; expiresIn?: number },
): Promise<void> {
  migrateUpsy(profile);
  const now = Date.now();
  profile.upsy = {
    clientId: grant.clientId,
    accessEnc: await encryptSecret(grant.access),
    refreshEnc: grant.refresh
      ? await encryptSecret(grant.refresh)
      : profile.upsy?.refreshEnc,
    expiresAt: now + (grant.expiresIn ?? 900) * 1000,
    updatedAt: now, pendingAt: now,
    lastOkAt: now, healthAt: now, failCount: 0,
    nextRetryAt: undefined, needsReconnect: false,
  };
  const tools = await fetchUpsyTools(grant.access).catch(() => []);
  const server = {
    id: UPSY_SERVER_ID, name: "Upsy", url: UPSY_CONNECT_URL,
    tokenEnc: profile.upsy.accessEnc,
    scopes: ["read", "click", "type", "send", "delete"], paused: false,
    tools: tools.length ? tools
      : profile.servers.find((s) => s.id === UPSY_SERVER_ID)?.tools ?? [],
  };
  profile.servers = [...profile.servers.filter((s) => s.id !== UPSY_SERVER_ID), server];
}

/**
 * A fresh access token for the one grant, refreshing (and rotating the
 * refresh token) when expiring or when forced after an upstream 401.
 * Caller persists the profile when `changed` is true.
 *
 * Never-disconnect rules:
 * - Concurrent refreshes are single-flight per refresh token: one
 *   provider call, every caller adopts the rotated grant. Replaying
 *   a just-rotated refresh token is how grants die.
 * - A stale clone arriving after rotation adopts the recent rotation
 *   from memory instead of replaying the dead token.
 * - Failures never clear the grant. Transient failures record a
 *   bounded retry; invalid_grant marks needsReconnect so the client
 *   auto-reconnects once (loop-guarded) instead of asking.
 */
interface RefreshOutcome {
  ok: boolean; token: string;
  accessEnc?: string; refreshEnc?: string; expiresAt?: number;
  updatedAt: number; invalidGrant?: boolean;
}
const inflight = new Map<string, Promise<RefreshOutcome>>();
const recentRotations = new Map<string, { outcome: RefreshOutcome; at: number }>();
const RECENT_TTL = 30 * 60_000;

function applyOutcome(profile: CloudProfile, outcome: RefreshOutcome): void {
  const grant = profile.upsy;
  if (!grant || !outcome.ok) return;
  grant.accessEnc = outcome.accessEnc;
  if (outcome.refreshEnc) grant.refreshEnc = outcome.refreshEnc;
  grant.expiresAt = outcome.expiresAt;
  grant.updatedAt = outcome.updatedAt;
  grant.lastOkAt = outcome.updatedAt;
  grant.healthAt = outcome.updatedAt;
  grant.failCount = 0;
  grant.nextRetryAt = undefined;
  grant.needsReconnect = false;
  const server = profile.servers.find((x) => x.id === UPSY_SERVER_ID);
  if (server) server.tokenEnc = grant.accessEnc;
  else if (grant.refreshEnc) {
    profile.servers.push({
      id: UPSY_SERVER_ID, name: "Upsy", url: UPSY_CONNECT_URL,
      tokenEnc: grant.accessEnc,
      scopes: ["read", "click", "type", "send", "delete"],
      paused: false, tools: [],
    });
  }
}

/** Adopt a rotation another request just made; true if adopted. */
export function adoptRecentRotation(profile: CloudProfile): boolean {
  migrateUpsy(profile);
  const grant = profile.upsy;
  if (!grant?.refreshEnc || grant.disconnected) return false;
  const hit = recentRotations.get(grant.refreshEnc);
  if (!hit || Date.now() - hit.at > RECENT_TTL) return false;
  if ((grant.updatedAt ?? 0) >= hit.outcome.updatedAt) return false;
  applyOutcome(profile, hit.outcome);
  return true;
}

async function refreshProvider(
  clientId: string, refreshEnc: string, refresh: string,
): Promise<RefreshOutcome> {
  const existing = inflight.get(refreshEnc);
  if (existing) return existing;
  const run = (async (): Promise<RefreshOutcome> => {
    const now = Date.now();
    try {
      const res = await fetch(UPSY_TOKEN, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token", refresh_token: refresh,
          client_id: clientId, resource: UPSY_CONNECT_URL,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      const data = await res.json().catch(() => null) as
        { access_token?: string; refresh_token?: string; expires_in?: number; error?: string } | null;
      if (!res.ok || !data?.access_token) {
        return {
          ok: false, token: "", updatedAt: now,
          invalidGrant: data?.error === "invalid_grant",
        };
      }
      const outcome: RefreshOutcome = {
        ok: true, token: data.access_token,
        accessEnc: await encryptSecret(data.access_token),
        refreshEnc: data.refresh_token
          ? await encryptSecret(data.refresh_token) : undefined,
        expiresAt: Date.now() + (data.expires_in ?? 900) * 1000,
        updatedAt: Date.now(), // completion stamp: latest rotation wins merge
      };
      if (recentRotations.size >= 32) {
        recentRotations.delete(recentRotations.keys().next().value as string);
      }
      recentRotations.set(refreshEnc, { outcome, at: now });
      return outcome;
    } catch {
      return { ok: false, token: "", updatedAt: now };
    } finally {
      inflight.delete(refreshEnc);
    }
  })();
  inflight.set(refreshEnc, run);
  return run;
}

/**
 * Bridge lesson (shifatmasud/upsy-oauth-bridge): tokens live in ONE
 * Durable Object store and refresh is lazy (expiry-90s). Starfall
 * keeps that, plus what the bridge lacks: a CAS lease in the owner
 * DO vault so parallel isolates (tabs/cron/proxy) can never replay
 * one rotating refresh token. Holder publishes the rotation
 * (encrypted fields only) before releasing; waiters adopt it.
 */
const LEASE_KEY = "upsy:refresh-lease";
const ROTATION_KEY = "upsy:last-rotation";
async function refreshHash(refreshEnc: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(refreshEnc));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, "0")).join("");
}
async function refreshOnce(
  clientId: string, refreshEnc: string, refresh: string,
): Promise<RefreshOutcome> {
  const vault = currentVault();
  if (!vault) return refreshProvider(clientId, refreshEnc, refresh);
  const hash = await refreshHash(refreshEnc);
  const readRotation = async (): Promise<RefreshOutcome | null> => {
    try {
      const raw = await vault.get(ROTATION_KEY);
      if (!raw) return null;
      const rec = JSON.parse(raw) as { hash?: string; outcome?: RefreshOutcome; at?: number };
      if (rec.hash !== hash || !rec.outcome || Date.now() - (rec.at ?? 0) > RECENT_TTL) return null;
      const o = rec.outcome;
      return { ...o, token: o.ok && o.accessEnc ? await decryptSecret(o.accessEnc) : "" };
    } catch { return null; }
  };
  const prior = await readRotation();
  if (prior) return prior;
  const mine = `${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const deadline = Date.now() + 25_000;
  for (;;) {
    const current = await vault.get(LEASE_KEY).catch(() => null);
    const heldAt = current ? Number(current.split(":")[0]) || 0 : 0;
    const free = !current || Date.now() - heldAt > 30_000;
    if (free && await vault.cas(LEASE_KEY, current, mine).catch(() => false)) break;
    const adopted = await readRotation();
    if (adopted) return adopted;
    if (Date.now() > deadline) {
      // Another isolate owns rotation; never replay. Bounded retry
      // in freshUpsyAccess will adopt or retry after lease expiry.
      return { ok: false, token: "", updatedAt: Date.now() };
    }
    await new Promise(r => setTimeout(r, 250));
  }
  try {
    const again = await readRotation();
    if (again) return again;
    const outcome = await refreshProvider(clientId, refreshEnc, refresh);
    const { token: _t, ...stored } = outcome;
    await vault.put(ROTATION_KEY, JSON.stringify({ hash, outcome: stored, at: Date.now() })).catch(() => undefined);
    return outcome;
  } finally {
    await vault.cas(LEASE_KEY, mine, "").catch(() => false);
  }
}

export async function freshUpsyAccess(
  profile: CloudProfile,
  force = false,
): Promise<{ token: string; changed: boolean }> {
  let changed = migrateUpsy(profile);
  if (adoptRecentRotation(profile)) changed = true;
  const grant = profile.upsy;
  if (!grant?.refreshEnc || grant.disconnected) return { token: "", changed };
  if (!force && grant.expiresAt && grant.expiresAt > Date.now() + 120_000) {
    return { token: await decryptSecret(grant.accessEnc), changed };
  }
  const refresh = await decryptSecret(grant.refreshEnc);
  if (!refresh) return { token: "", changed };
  const outcome = await refreshOnce(grant.clientId, grant.refreshEnc, refresh);
  if (outcome.ok) {
    applyOutcome(profile, outcome);
    return { token: outcome.token, changed: true };
  }
  // Failure: grant stays. Record health + bounded retry so cron and
  // status keep trying without hammering, and the client knows when
  // a true auto-reconnect is needed.
  const now = Date.now();
  grant.failCount = (grant.failCount ?? 0) + 1;
  grant.healthAt = now;
  grant.needsReconnect = Boolean(outcome.invalidGrant);
  grant.nextRetryAt = now + Math.min(
    6 * 60 * 60_000, 5 * 60_000 * 2 ** Math.min(grant.failCount - 1, 6));
  const accessStillValid = grant.expiresAt && grant.expiresAt > now + 30_000;
  return {
    token: !force && accessStillValid
      ? await decryptSecret(grant.accessEnc) : "",
    changed: true,
  };
}

/**
 * Run a server-side Upsy call; on an auth failure (access revoked
 * early, expiry clock skew) force-refresh once and replay. A 401
 * means the call never ran upstream, so replay cannot duplicate it.
 * Caller persists the profile afterwards (grant may have rotated).
 */
export async function withUpsyRetry<T>(
  profile: CloudProfile, serverId: string, run: () => Promise<T>,
): Promise<T> {
  try {
    return await run();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (serverId !== UPSY_SERVER_ID
      || !/401|403|unauthorized|sign-in|needs a key/i.test(msg)) throw err;
    const fresh = await freshUpsyAccess(profile, true);
    if (!fresh.token) throw err;
    return run();
  }
}
