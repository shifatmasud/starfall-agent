// 24/7 automation profile API — ON by default for every Cloudflare account
// (auto-provisioned, opt-out toggle); sync-code users upload from the PWA.
// PUT: schedules + paired MCP servers (+ tokens) + push subscription +
// optional BYOK cloud key vault. Secrets are encrypted at rest server
// side and NEVER returned. GET: redacted summary + run history +
// confirm queue. DELETE: forget cloud automation entirely.
import {
  resolveVault, readProfile, writeProfile, deleteProfile,
  encryptSecret, json, rateLimited, clientIp, type CloudProfile,
} from "./_cloud.js";
import { ensureAccount } from "./_account.js";
import { isDeploymentOwner, ownerOnlyResponse } from "./_owner.js";
import { sha256Hex } from "./_auth.js";
import { UPSY_SERVER_ID, migrateUpsy } from "./_upsy.js";
import { storeConfigured } from "./_store.js";

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  if (!storeConfigured()) return json({ error: "cloud store not connected" }, 503);
  const identity = await resolveVault(req);
  if (!identity) return json({ error: "bad vault or sign in first" }, 401);
  // Owner-quota isolation: only the deployment owner writes/runs 24/7
  // automation here. Sync-code vaults may read/delete what exists,
  // never create new storage or schedules on the owner's quota.
  const isOwner = Boolean(identity.sub && identity.login
    && isDeploymentOwner({ sub: identity.sub, login: identity.login, email: identity.email, accountId: identity.accountId }));
  if (!isOwner) {
    return ownerOnlyResponse();
  }
  if (rateLimited(`automation:${clientIp(req)}:${identity.vault}`)) {
    return json({ error: "slow down" }, 429);
  }
  const authHash = await sha256Hex(identity.auth);
  let existing = await readProfile(identity.vault);
  // Default-on: a Cloudflare account with no profile yet gets one now,
  // enabled, instead of an opt-in wall.
  if (!existing && identity.sub) {
    await ensureAccount(identity.sub, identity.login);
    existing = await readProfile(identity.vault);
  }
  if (existing && existing.authHash !== authHash) return json({ error: "wrong sync code" }, 401);

  if (req.method === "GET") {
    if (!existing) return json({ enabled: true, defaultOn: true, schedules: 0, history: [], confirmQueue: [] });
    return json({
      enabled: existing.enabled, pauseAll: existing.pauseAll,
      schedules: existing.schedules.filter((s) => !s.deleted).length,
      cloudSchedules: existing.schedules.filter((s) => !s.deleted && s.cloud !== false && s.enabled).length,
      hasPush: Boolean(existing.pushSubscription),
      hasCloudKey: Boolean(existing.byokEnc),
      history: existing.history.slice(-20),
      confirmQueue: existing.confirmQueue,
      updatedAt: existing.updatedAt,
    });
  }
  if (req.method === "DELETE") {
    if (existing) await deleteProfile(identity.vault);
    return json({ ok: true, deleted: Boolean(existing) });
  }
  if (req.method === "PUT" || req.method === "POST") {
    const raw = await req.text();
    if (raw.length > 512 * 1024) return json({ error: "profile too large" }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch {
      return json({ error: "bad json" }, 400);
    }
    // Clear one queued cloud confirm (Allow/Dismiss in Schedules UI)
    // without a full profile upload overwriting server state.
    if (typeof body.confirmDone === "string" && existing) {
      existing.confirmQueue = existing.confirmQueue.filter((q) => q.id !== body.confirmDone);
      await writeProfile(identity.vault, existing);
      return json({ ok: true, confirmQueue: existing.confirmQueue });
    }
    const serversIn = Array.isArray(body.servers) ? body.servers as Record<string, unknown>[] : [];
    if (existing) migrateUpsy(existing);
    const servers = await Promise.all(serversIn.slice(0, 20).map(async (s) => {
      const prior = existing?.servers.find((x) => x.id === String(s.id ?? ""));
      return {
      id: String(s.id ?? ""), name: String(s.name ?? "MCP server").slice(0, 80),
      url: String(s.url ?? "").slice(0, 500),
      // Server-side connectors: browser sends no token; keep stored secret.
      tokenEnc: s.token ? await encryptSecret(String(s.token)) : prior?.tokenEnc,
      headersEnc: s.headers ? await encryptSecret(String(s.headers)) : prior?.headersEnc,
      scopes: Array.isArray(s.scopes) ? s.scopes.map(String) : ["read"],
      paused: Boolean(s.paused),
      tools: (Array.isArray(s.tools) ? s.tools as Record<string, unknown>[] : []).slice(0, 200).map((t) => ({
        name: String(t.name ?? ""), description: String(t.description ?? "").slice(0, 300),
        scope: String(t.scope ?? "read"), allowed: t.allowed !== false,
        inputSchema: (t.inputSchema && typeof t.inputSchema === "object"
          && JSON.stringify(t.inputSchema).length <= 4000)
          ? t.inputSchema as Record<string, unknown> : undefined,
        })),
      };
    }));
    const profile: CloudProfile = {
      authHash,
      ownerLogin: identity.login ?? existing?.ownerLogin,
      ownerSub: identity.sub ?? existing?.ownerSub,
      enabled: body.enabled !== false,
      pauseAll: Boolean(body.pauseAll),
      timezone: String(body.timezone ?? "Asia/Dhaka").slice(0, 60),
      schedules: (Array.isArray(body.schedules) ? body.schedules : []).slice(0, 200)
        .map((s) => ({ ...(s as object), cloud: (s as { cloud?: boolean }).cloud !== false })) as CloudProfile["schedules"],
      // Upsy lives on this server already; client uploads never carry it.
      servers: [
        ...servers.filter((s) => s.id !== UPSY_SERVER_ID && s.id !== "upsy-mcp"),
        ...(existing?.servers.filter((s) => s.id === UPSY_SERVER_ID) ?? []),
      ],
      pushSubscription: body.pushSubscription ?? existing?.pushSubscription ?? null,
      // Gemini key lives on the server (api/gemini.ts); automation
      // uploads never clear it. A key sent here (legacy) still stores.
      byokEnc: body.byokKey
        ? await encryptSecret(String(body.byokKey))
        : existing?.byokEnc ?? null,
      keyOvernight: typeof body.keyOvernight === "boolean"
        ? body.keyOvernight : existing?.keyOvernight,
      // The one server-side Upsy grant survives client uploads.
      upsy: existing?.upsy,
      chatgpt: existing?.chatgpt,
      nestedCache: existing?.nestedCache,
      routeCache: existing?.routeCache,
      history: existing?.history ?? [],
      runs: existing?.runs ?? {},
      confirmQueue: existing?.confirmQueue ?? [],
      updatedAt: Date.now(),
    };
    await writeProfile(identity.vault, profile);
    return json({ ok: true, cloudSchedules: profile.schedules.filter((s) => s.cloud !== false && s.enabled && !s.deleted).length });
  }
  return json({ error: "method not allowed" }, 405);
}
export const GET = handler;
export const PUT = handler;
export const POST = handler;
export const DELETE = handler;
