// Starfall account API — persistent memory + 24/7 scheduling, default ON.
//
// GitHub OAuth session required. First call auto-provisions the account
// vault + 24/7 automation profile with both defaults ON; toggles are
// opt-out. GET returns the account payload for device sync, PUT merges
// by last-write-wins on the client and stores here, DELETE removes all
// account cloud data (memory vault + automation profile). Payload is
// AES-GCM encrypted at rest with an AUTH_SECRET-derived key — server
// can decrypt to sync/run schedules, so this is not end-to-end; the UI
// says so plainly. Sync code remains the optional end-to-end copy.
import { readSession } from "./_auth.js";
import { isDeploymentOwner, isHostedUser, ownerOnlyResponse } from "./_owner.js";
import { clientIp, json, rateLimited } from "./_cloud.js";
import {
  ACCOUNT_DEFAULTS, deleteAccount, ensureAccount, sanitizeAccountInput,
  syncAutomationFromAccount, writeAccount, accountMeta, writeAccountMeta,
} from "./_account.js";
import { storeConfigured } from "./_store.js";

async function handler(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const origin = req.headers.get("origin");
  if (origin && origin !== url.origin) return json({ error: "same-origin only" }, 403);
  const user = await readSession(req);
  if (!user) return json({ error: "sign in with GitHub first" }, 401);
  if (!storeConfigured()) {
    return json({ error: "cloud account store is not connected yet" }, 503);
  }
  if (rateLimited(`account:${clientIp(req)}:${user.sub}`)) {
    return json({ error: "slow down" }, 429);
  }

  if (req.method === "DELETE") {
    await deleteAccount(user.sub);
    return json({ ok: true, deleted: true });
  }
  if (!isDeploymentOwner(user) && !isHostedUser(user)) return ownerOnlyResponse();

  // Conditional pull: unchanged since client's stamp = tiny reply,
  // no whole-vault decrypt/serialize (the every-minute sync path).
  if (req.method === "GET") {
    const since = Number(url.searchParams.get("since") ?? 0) || 0;
    if (since > 0) {
      const meta = await accountMeta(user.sub);
      if (meta && meta.updatedAt > 0 && meta.updatedAt <= since)
        return json({ ok: true, notModified: true, updatedAt: meta.updatedAt });
    }
  }
  const { account, created } = await ensureAccount(user.sub, user.login);

  if (req.method === "GET") {
    return json({
      ok: true, provisioned: true, created,
      defaults: { memory: true, scheduling24: true, quietHours: "21:30-06:30" },
      settings: account.settings,
      records: account.records, schedules: account.schedules,
      messages: account.messages, thread: account.thread ?? [],
      activeChat: account.activeChat ?? { id: "", updatedAt: 0 },
      connectors: account.connectors ?? [], toolIndex: account.toolIndex ?? { updatedAt: 0, cards: [] },
      updatedAt: account.updatedAt,
      encryption: "server-side AES-GCM at rest (not end-to-end); sync code is the optional end-to-end copy",
    });
  }

  if (req.method === "PUT" || req.method === "POST") {
    const raw = await req.text();
    if (raw.length > 768 * 1024) return json({ error: "account payload too large" }, 413);
    let body: Record<string, unknown>;
    try { body = JSON.parse(raw) as Record<string, unknown>; } catch {
      return json({ error: "bad json" }, 400);
    }
    const next = sanitizeAccountInput(body, account);
    // Hosted = hosting/storage/session only (Shifat 2027-01-01): no
    // credit-consuming schedules/connectors on our quota, ever.
    if (isHostedUser(user)) { next.schedules = []; next.connectors = []; }
    // Unchanged merge = no encrypt, no vault write, no profile rewrite.
    const canonical = (d: typeof next) => JSON.stringify({ ...d, updatedAt: 0 });
    if (canonical(next) === canonical(account)) {
      await writeAccountMeta(user.sub, account.updatedAt).catch(()=>undefined);
      return json({ ok: true, unchanged: true, updatedAt: account.updatedAt });
    }
    const saved = await writeAccount(user.sub, next);
    // Executor profile follows account settings/schedules immediately,
    // so 24/7 runs even if the PWA closes right after this sync.
    if (!isHostedUser(user)) await syncAutomationFromAccount(user.sub, saved, user.login);
    return json({
      ok: true, provisioned: true,
      defaults: { memory: true, scheduling24: true },
      settings: saved.settings, updatedAt: saved.updatedAt,
      records: saved.records.length, schedules: saved.schedules.length,
      thread: (saved.thread ?? []).filter((m) => !m.deleted).length,
      chats: new Set((saved.thread ?? []).filter((m) => !m.deleted).map((m) => String(m.chatId ?? "chat_legacy"))).size,
      activeChat: saved.activeChat ?? { id: "", updatedAt: 0 },
      connectors: (saved.connectors ?? []).filter((c) => !c.deleted).length,
      toolIndexCards: saved.toolIndex?.cards.length ?? 0,
      cloudSchedules: saved.schedules.filter(
        (s) => !s.deleted && s.enabled && (s as { cloud?: boolean }).cloud !== false).length,
    });
  }

  return json({ error: "method not allowed" }, 405);
}

export const GET = handler;
export const PUT = handler;
export const POST = handler;
export const DELETE = handler;
export { ACCOUNT_DEFAULTS };
