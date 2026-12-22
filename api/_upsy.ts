// The one server-side Upsy connection (Shifat 2026-12-21 22:37 Dhaka:
// "It should be same server. No need extra cloud. No need client side.").
//
// Zero split: a single OAuth grant lives on Starfall's server, encrypted
// per GitHub account. The live app reaches Upsy through /api/upsy (the
// browser never holds a token) and the 24/7 executor uses the very same
// grant, so Upsy works identically with the machine on or off.
import {
  encryptSecret, decryptSecret, type CloudProfile,
} from "./_cloud.js";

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
  return Boolean((profile.upsy ?? profile.upsyCloud)?.refreshEnc);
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
    const line = text.split("\n").find((l) => l.startsWith("data:"));
    return {
      parsed: JSON.parse(line ? line.slice(5) : text || "{}") as {
        result?: { tools?: { name: string; description?: string; inputSchema?: Record<string, unknown> }[] };
      },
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
  profile.upsy = {
    clientId: grant.clientId,
    accessEnc: await encryptSecret(grant.access),
    refreshEnc: grant.refresh
      ? await encryptSecret(grant.refresh)
      : profile.upsy?.refreshEnc,
    expiresAt: Date.now() + (grant.expiresIn ?? 900) * 1000,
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
 */
export async function freshUpsyAccess(
  profile: CloudProfile,
  force = false,
): Promise<{ token: string; changed: boolean }> {
  let changed = migrateUpsy(profile);
  const grant = profile.upsy;
  if (!grant?.refreshEnc) return { token: "", changed };
  if (!force && grant.expiresAt && grant.expiresAt > Date.now() + 60_000) {
    return { token: await decryptSecret(grant.accessEnc), changed };
  }
  const refresh = await decryptSecret(grant.refreshEnc);
  if (!refresh) return { token: "", changed };
  try {
    const res = await fetch(UPSY_TOKEN, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token", refresh_token: refresh,
        client_id: grant.clientId, resource: UPSY_CONNECT_URL,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    const data = await res.json().catch(() => null) as
      { access_token?: string; refresh_token?: string; expires_in?: number } | null;
    if (!res.ok || !data?.access_token) {
      // Refresh refused: fall back to the stored access token if it may
      // still work; upstream 401 will surface plainly to the caller.
      return { token: force ? "" : await decryptSecret(grant.accessEnc), changed };
    }
    grant.accessEnc = await encryptSecret(data.access_token);
    if (data.refresh_token) grant.refreshEnc = await encryptSecret(data.refresh_token);
    grant.expiresAt = Date.now() + (data.expires_in ?? 900) * 1000;
    const server = profile.servers.find((x) => x.id === UPSY_SERVER_ID);
    if (server) server.tokenEnc = grant.accessEnc;
    changed = true;
    return { token: data.access_token, changed };
  } catch {
    return { token: force ? "" : await decryptSecret(grant.accessEnc), changed };
  }
}
