// Starfall MCP auth — OAuth 2.1 + Authorization: Bearer API key ONLY.
// No sync code, no cookie auth for MCP calls. The signed-in session is
// used only to consent to OAuth and to create/revoke API keys in
// Settings. Secrets are stored hashed (SHA-256) + encrypted at rest in
// the owner vault; plaintext keys/tokens are shown exactly once.
import { del, get, isStoreTimeout, put } from "./_store.js";
import { sha256Hex, signPayload, verifyPayload, type SessionUser } from "./_auth.js";
import { decryptSecret, encryptSecret } from "./_cloud.js";
import { isDeploymentOwner } from "./_owner.js";

export const MCP_SCOPE = "starfall.full";
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
export const randomToken = (prefix: string, bytes = 32) =>
  prefix + b64url(crypto.getRandomValues(new Uint8Array(bytes)));

async function save(path: string, value: unknown) {
  await put(path, JSON.stringify({ enc: await encryptSecret(JSON.stringify(value)), updatedAt: Date.now(), version: 1 }));
}
async function load<T>(path: string): Promise<T | null> {
  try {
    const r = await get(path);
    if (!r?.stream) return null;
    const stored = JSON.parse(await new Response(r.stream).text()) as { enc?: string };
    const plain = stored.enc ? await decryptSecret(stored.enc) : "";
    return plain ? JSON.parse(plain) as T : null;
  } catch (e) {
    // Locked store must surface as a retryable timeout, never as
    // "unknown client" on the consent Connect tap.
    if (isStoreTimeout(e)) throw e;
    return null;
  }
}
const hashPath = async (kind: string, secret: string) =>
  `mcp-auth/${kind}/${(await sha256Hex(`starfall-mcp:${kind}:${secret}`)).slice(0, 48)}.json`;

export interface McpIdentity { sub: string; login: string; email?: string; accountId?: string; via: "oauth" | "api-key"; scope: string }
type TokenRecord = { sub: string; login: string; email?: string; accountId?: string; scope: string; exp: number; clientId?: string };
interface ClientRecord { clientId: string; name: string; redirectUris: string[]; createdAt: number }
type CodeRecord = TokenRecord & { clientId: string; redirectUri: string; challenge: string; resource: string };
export interface ApiKeyMeta { id: string; name: string; prefix: string; createdAt: number; lastUsedAt?: number }

// Client metadata cache (agy 2026-12-25 consent busy): a ClientRecord
// never changes after registration, yet every authorize GET and POST
// paid a vault read on the single-threaded owner DO — exactly when
// Connect could least afford queueing. Small isolate cache, TTL +
// size bound, positive hits only (unknown ids always re-check).
const CLIENT_CACHE_TTL_MS = 5 * 60_000;
const CLIENT_CACHE_MAX = 128;
const clientCache = new Map<string, { client: ClientRecord; exp: number }>();
function cacheClient(client: ClientRecord) {
  clientCache.delete(client.clientId);
  clientCache.set(client.clientId, {
    client: { ...client, redirectUris: [...client.redirectUris] },
    exp: Date.now() + CLIENT_CACHE_TTL_MS,
  });
  while (clientCache.size > CLIENT_CACHE_MAX)
    clientCache.delete(clientCache.keys().next().value as string);
}

export async function registerClient(name: string, redirectUris: string[]): Promise<ClientRecord> {
  const client: ClientRecord = { clientId: randomToken("sf_client_", 18), name: name.slice(0, 80) || "MCP agent", redirectUris, createdAt: Date.now() };
  await save(`mcp-auth/clients/${client.clientId}.json`, client);
  cacheClient(client);
  return client;
}
export async function readClient(id: string): Promise<ClientRecord | null> {
  if (!/^sf_client_[A-Za-z0-9_-]+$/.test(id)) return null;
  const hit = clientCache.get(id);
  if (hit && hit.exp > Date.now())
    return { ...hit.client, redirectUris: [...hit.client.redirectUris] };
  if (hit) clientCache.delete(id);
  const client = await load<ClientRecord>(`mcp-auth/clients/${id}.json`);
  if (client) cacheClient(client);
  return client;
}

// Stateless authorization code (agy 2026-12-25 consent busy): the code
// IS a signed+encrypted payload (same signPayload as sf_consent), so
// the consent Connect POST pays NO Durable Object write — it was
// queueing behind the busy single-threaded owner vault and timing
// out as "Starfall was busy". PKCE still binds redemption to the
// client holding the verifier; expiry rides inside the payload.
// One-time use is best-effort per isolate (used-code set below):
// cross-isolate replay inside the 10-min TTL would need the code AND
// the PKCE verifier, both client-held, and mints the same identity.
const CODE_TTL_MS = 10 * 60_000;
const usedCodes = new Map<string, number>();
export async function createCode(user: SessionUser, clientId: string, redirectUri: string, challenge: string, resource: string): Promise<string> {
  const rec = { kind: "code", sub: user.sub, login: user.login, email: user.email ?? "", accountId: user.accountId ?? "", scope: MCP_SCOPE, clientId, redirectUri, challenge, resource, nonce: randomToken("", 18) };
  return `sf_code_${await signPayload(rec, CODE_TTL_MS)}`;
}
export async function redeemCode(code: string, clientId: string, redirectUri: string, verifier: string): Promise<TokenRecord | null> {
  let rec: CodeRecord | null = null;
  if (code.startsWith("sf_code_") && code.includes(".")) {
    const payload = await verifyPayload<CodeRecord & { kind: string } & Record<string, unknown>>(code.slice("sf_code_".length));
    if (payload?.kind === "code") {
      const key = await sha256Hex(`starfall-code-used:${code}`);
      const now = Date.now();
      for (const [k, exp] of usedCodes) if (exp < now) usedCodes.delete(k);
      if (usedCodes.has(key)) return null; // replay in this isolate
      usedCodes.set(key, now + CODE_TTL_MS);
      rec = payload;
    }
  }
  if (!rec) {
    // Legacy stored codes issued before the stateless switch.
    const path = await hashPath("codes", code);
    rec = await load<CodeRecord>(path);
    if (!rec) return null;
    await del(path).catch(() => undefined); // one-time, even on failure
  }
  if (rec.exp < Date.now() || rec.clientId !== clientId || rec.redirectUri !== redirectUri) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  if (b64url(new Uint8Array(digest)) !== rec.challenge) return null;
  return rec;
}
export async function issueTokens(rec: TokenRecord) {
  const access = randomToken("sf_at_", 32), refresh = randomToken("sf_rt_", 32);
  await save(await hashPath("access", access), { ...rec, exp: Date.now() + 3600_000 });
  await save(await hashPath("refresh", refresh), { ...rec, exp: Date.now() + 90 * 86_400_000 });
  return { access_token: access, token_type: "Bearer", expires_in: 3600, refresh_token: refresh, scope: MCP_SCOPE };
}
export async function rotateRefresh(refresh: string, clientId: string) {
  const path = await hashPath("refresh", refresh);
  const rec = await load<TokenRecord>(path);
  if (!rec) return null;
  await del(path).catch(() => undefined);
  if (rec.exp < Date.now() || (rec.clientId && rec.clientId !== clientId)) return null;
  return issueTokens(rec);
}
export async function revokeToken(token: string) {
  await del(await hashPath("access", token)).catch(() => undefined);
  await del(await hashPath("refresh", token)).catch(() => undefined);
}

/** API keys: index per user (metadata only) + hashed key records. */
const indexPath = async (sub: string) => `mcp-auth/keys-index/${(await sha256Hex(`starfall-mcp-user:${sub}`)).slice(0, 40)}.json`;
export async function listApiKeys(sub: string): Promise<ApiKeyMeta[]> {
  return (await load<ApiKeyMeta[]>(await indexPath(sub))) ?? [];
}
export async function createApiKey(user: SessionUser, name: string): Promise<{ meta: ApiKeyMeta; key: string }> {
  const key = randomToken("sf_", 32);
  const meta: ApiKeyMeta = { id: randomToken("key_", 9), name: name.slice(0, 60) || "API key", prefix: key.slice(0, 10), createdAt: Date.now() };
  const rec: TokenRecord & { keyId: string } = { sub: user.sub, login: user.login, email: user.email, accountId: user.accountId, scope: MCP_SCOPE, exp: Number.MAX_SAFE_INTEGER, keyId: meta.id };
  await save(await hashPath("keys", key), rec);
  const keys = [meta, ...(await listApiKeys(user.sub))].slice(0, 20);
  await save(await indexPath(user.sub), keys);
  return { meta, key };
}
export async function revokeApiKey(sub: string, id: string): Promise<boolean> {
  // Key records are addressed by key hash; scan is impossible by design,
  // so revocation marks the id in a deny record checked on every call.
  // Deny first, always: a key missing from the index (lost index write)
  // could otherwise still authenticate, and revoke must be idempotent.
  await save(`mcp-auth/revoked/${id}.json`, { at: Date.now() });
  const keys = await listApiKeys(sub);
  const meta = keys.find((k) => k.id === id);
  if (meta) await save(await indexPath(sub), keys.filter((k) => k.id !== id));
  return true;
}

/** The ONLY MCP credential check: Authorization: Bearer <oauth|api-key>. */
export async function authenticateMcp(req: Request): Promise<McpIdentity | null> {
  const header = req.headers.get("authorization") ?? "";
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const token = match[1];
  const kind = token.startsWith("sf_at_") ? "access" : token.startsWith("sf_") ? "keys" : null;
  if (!kind) return null;
  const rec = await load<TokenRecord & { keyId?: string }>(await hashPath(kind, token))
    .catch((e) => { if (isStoreTimeout(e)) return null; throw e; }); // fail closed, client retries
  if (!rec || rec.exp < Date.now()) return null;
  if (rec.keyId && await load(`mcp-auth/revoked/${rec.keyId}.json`)
    .catch((e) => { if (isStoreTimeout(e)) return { at: 0 }; throw e; })) return null;
  if (!isDeploymentOwner(rec)) return null;
  return { sub: rec.sub, login: rec.login, email: rec.email, accountId: rec.accountId, via: kind === "access" ? "oauth" : "api-key", scope: rec.scope };
}
