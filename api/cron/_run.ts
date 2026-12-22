// Starfall 24/7 cloud executor — runs even when PWA/phone is closed.
//
// Triggered every 5 minutes by GitHub Actions (OIDC-authenticated, no
// stored secret) + Vercel daily cron backup (Bearer CRON_SECRET).
// Same deterministic router as the client lane: due schedules route
// locally over allowlisted tools. Decision 2 never chooses/calls tools —
// Profiles are auto-provisioned ON for every GitHub account (opt-out).
// reminders push, read-only MCP tools may run, risky send/delete/pay
// queue a push confirm and never run silently.
// Idempotency: runKey = scheduleId:dueAt, stored before execution.
// Quiet hours 21:30–06:30 (profile timezone) hold spoken reminders.
import * as webpush from "web-push";
import {
  listProfiles, writeProfile, decryptSecret, json,
  type CloudProfile, type CloudSchedule, type CloudServer,
} from "../_cloud.js";
import { routeAndExecuteServer } from "../_dispatch.js";
import { mcpCallServer } from "../_mcp-call.js";
import { freshUpsyAccess, migrateUpsy } from "../_upsy.js";
import { isOwnerProfile } from "../_owner.js";
import { readAccount } from "../_account.js";
import { assembleMemoryFirstContext } from "../_context-assembly.js";
import { storeConfigured } from "../_store.js";

/* ---- auth: Vercel cron secret OR GitHub Actions OIDC ---- */
async function verifyGithubOidc(token: string): Promise<boolean> {
  try {
    const [h, p, s] = token.split(".");
    if (!h || !p || !s) return false;
    const decode = (x: string) => JSON.parse(new TextDecoder().decode(
      Uint8Array.from(atob(x.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))));
    const header = decode(h); const payload = decode(p);
    if (payload.iss !== "https://token.actions.githubusercontent.com") return false;
    if (payload.aud !== "starfall-cron") return false;
    if (payload.repository !== "shifatmasud/starfall-agent") return false;
    if (payload.exp * 1000 < Date.now()) return false;
    const jwks = await (await fetch("https://token.actions.githubusercontent.com/.well-known/jwks")).json() as
      { keys: JsonWebKey[] & { kid?: string }[] };
    const jwk = (jwks.keys as (JsonWebKey & { kid?: string })[]).find((k) => k.kid === header.kid);
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const sig = Uint8Array.from(atob(s.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));
    return crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, sig,
      new TextEncoder().encode(`${h}.${p}`));
  } catch { return false; }
}
async function authorized(req: Request): Promise<boolean> {
  const auth = req.headers.get("authorization") ?? "";
  if (process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`) return true;
  if (auth.startsWith("Bearer ")) return verifyGithubOidc(auth.slice(7));
  return false;
}

/* ---- push ---- */
async function push(profile: CloudProfile, title: string, body: string): Promise<boolean> {
  if (!profile.pushSubscription || !process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return false;
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:starfall@example.com",
      process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
    await webpush.sendNotification(
      profile.pushSubscription as webpush.PushSubscription,
      JSON.stringify({ title, body, url: "/" }));
    return true;
  } catch { return false; }
}

/* ---- the one server-side Upsy grant (same as live app) ---- */
// api/_upsy.ts: refresh a minute before expiry, persist rotation.

/* ---- schedule helpers ---- */
function inQuietHours(timezone: string, now = new Date()): boolean {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      hour: "numeric", minute: "numeric", hour12: false, timeZone: timezone,
    }).formatToParts(now);
    const mins = Number(parts.find((x) => x.type === "hour")?.value ?? 0) * 60
      + Number(parts.find((x) => x.type === "minute")?.value ?? 0);
    return mins >= 21 * 60 + 30 || mins < 6 * 60 + 30; // 21:30–06:30
  } catch { return false; }
}
function advance(s: CloudSchedule, fromMs: number): number | null {
  if (s.recurrence === "once") return null;
  const step = s.recurrence === "daily" || s.recurrence === "weekdays" ? 86_400_000
    : s.recurrence === "weekly" ? 7 * 86_400_000 : 30 * 86_400_000;
  let next = (s.nextRunAt ?? fromMs) + step;
  while (next <= fromMs) next += step;
  return next;
}
const RISKY = /\b(send|delete|pay|buy|transfer|post|publish|remove)\b/i;
const REMINDER = /^remind|^call\b|^take\b|^drink\b/i;

async function runSchedule(
  profile: CloudProfile, schedule: CloudSchedule,
): Promise<string> {
  const action = schedule.actionText;
  const isReminder = REMINDER.test(action)
    || !/^(open|scroll|click|tap|send|type|search|play|check|read|list|get)\b/i.test(action);
  if (isReminder) {
    if (inQuietHours(profile.timezone)) return "held-quiet-hours";
    const sent = await push(profile, "Starfall reminder", action);
    return sent ? "reminder-pushed" : "reminder-no-push-subscription";
  }
  // Full-server dispatch core: routing, nested discovery, argument
  // planning and execution all run here — machine/browser off is
  // the normal case, not an exception. Destructive work queues for
  // a yes unless the schedule is trusted.
  // Memory-first law for scheduled/background agents: read saved
  // memories, then the chat thread, before acting — server-side,
  // machine off. No account vault = no context, never a guess.
  const account = profile.ownerSub
    ? await readAccount(profile.ownerSub).catch(() => null) : null;
  const memoryFirst = account ? assembleMemoryFirstContext({
    records: account.records as never[],
    thread: (account.thread ?? []) as never[],
    query: action, lane: "background",
    memoryEnabled: account.settings.memoryEnabled !== false,
      activeChatId: account.activeChat?.id || undefined,
  }) : null;
  const out = await routeAndExecuteServer(profile, action, {
    call: mcpCallServer,
    trusted: schedule.trusted,
    contextText: memoryFirst?.combined,
  });
  if (out.kind === "none" || out.kind === "clarify") {
    profile.confirmQueue.push({
      id: `cf_${Date.now().toString(36)}`, scheduleId: schedule.id,
      actionText: action, at: Date.now(),
    });
    await push(profile, "Starfall needs your yes",
      `${action} — open Starfall to confirm which hand to use.`);
    return "queued-confirm-ambiguous-route";
  }
  if (out.kind === "needs_confirmation") {
    profile.confirmQueue.push({
      id: `cf_${Date.now().toString(36)}`, scheduleId: schedule.id,
      actionText: action, at: Date.now(),
    });
    await push(profile, "Starfall needs your yes",
      `${action} — open Starfall to confirm. Risky steps never run silently.`);
    return "queued-confirm-risky";
  }
  if (out.kind === "error") throw new Error(out.question ?? "Tool error");
  await push(profile, "Starfall done", `${action} — ${(out.result ?? "").slice(0, 140)}`);
  return `ran:${out.serverName}/${out.tool} via server-dispatch`;
}

async function handler(req: Request): Promise<Response> {
  if (!(await authorized(req))) return json({ error: "unauthorized" }, 401);
  if (!storeConfigured()) return json({ error: "cloud store not connected" }, 503);
  const now = Date.now();
  const profiles = await listProfiles();
  let due = 0; let ran = 0; const notes: string[] = [];
  for (const { vault, profile } of profiles) {
    // Owner-quota isolation: cron spends the deployment owner's
    // function/Blob quota, so only owner-stamped profiles run.
    // Unstamped legacy profiles wait until the owner next syncs.
    if (!isOwnerProfile(profile)) continue;
    if (!profile.enabled || profile.pauseAll) continue;
    // Same server, same grant as the live app — refresh before running.
    let changed = migrateUpsy(profile);
    if (profile.upsy?.refreshEnc) {
      const fresh = await freshUpsyAccess(profile);
      changed = changed || fresh.changed;
    }
    for (const schedule of profile.schedules) {
      if (schedule.deleted || !schedule.enabled || schedule.cloud === false) continue; // 24/7 default-on; explicit cloud:false opts out
      const isDue = schedule.kind === "time"
        ? schedule.nextRunAt != null && schedule.nextRunAt <= now
        : schedule.lastRunAt == null || now - schedule.lastRunAt >= (schedule.pollMinutes || 15) * 60_000;
      if (!isDue) continue;
      due += 1;
      const runKey = `${schedule.id}:${schedule.kind === "time" ? schedule.nextRunAt : Math.floor(now / 300_000)}`;
      if (profile.runs[runKey]) continue; // idempotent
      profile.runs[runKey] = "running";
      changed = true;
      try {
        let status: string;
        if (schedule.kind === "event") {
          const server = profile.servers.find((s) => s.id === schedule.eventServerId);
          if (!server || !schedule.eventTool) status = "event-no-server";
          else {
            const seen = await mcpCallServer(server, schedule.eventTool, {});
            const conditionWords = (schedule.eventCondition || "").toLowerCase()
              .split(/[^a-z0-9]+/).filter((w) => w.length > 3);
            const matched = !conditionWords.length
              || conditionWords.some((w) => seen.toLowerCase().includes(w));
            status = matched
              ? await runSchedule(profile, schedule)
              : "event-not-matched";
          }
        } else {
          status = await runSchedule(profile, schedule);
        }
        if (profile.nestedCache) changed = true;
        profile.runs[runKey] = status;
        profile.history.push({ at: now, scheduleId: schedule.id, status, note: schedule.actionText.slice(0, 120) });
        ran += 1;
        notes.push(`${schedule.id}:${status}`);
      } catch (err) {
        profile.runs[runKey] = "failed";
        profile.history.push({
          at: now, scheduleId: schedule.id, status: "failed",
          note: err instanceof Error ? err.message.slice(0, 120) : "failed",
        });
        notes.push(`${schedule.id}:failed`);
      }
      schedule.lastRunAt = now;
      if (schedule.kind === "time") {
        schedule.nextRunAt = advance(schedule, now);
        if (schedule.recurrence === "once") schedule.enabled = false;
      }
      schedule.updatedAt = now;
    }
    // Prune old run keys.
    const keys = Object.keys(profile.runs);
    if (keys.length > 500) for (const k of keys.slice(0, keys.length - 500)) delete profile.runs[k];
    if (changed) await writeProfile(vault, profile);
  }
  return json({
    ok: true, profiles: profiles.length, due, ran, notes,
    store: "vercel-blob automation/", at: new Date(now).toISOString(),
  });
}
export const GET = handler;
export const POST = handler;
