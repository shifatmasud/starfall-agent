// Starfall 24/7 cloud executor — runs even when PWA/phone is closed.
//
// Triggered every 5 minutes by Cloudflare Cron + the owner Durable
// Object alarm heartbeat (self-re-arming, so a lost cron config does
// not kill background work). Same deterministic router as the client
// lane: due schedules route locally over allowlisted tools. Decision 2
// never chooses/calls tools. Profiles are auto-provisioned ON for
// every Cloudflare account (opt-out). Reminders push, read-only MCP
// tools may run, risky send/delete/pay queue a push confirm and never
// run silently. Quiet hours 21:30–06:30 (profile timezone) hold
// spoken reminders — held, never dropped: they deliver after quiet.
//
// Reliability (inversion): transient failures retry with backoff
// (bounded, api/_run-state.ts), a crash mid-run is retryable, the
// profile persists after every schedule so a killed tick neither
// duplicates nor loses completed work, and each tick has a soft
// deadline — leftover due work wakes the alarm again soon.
import {
  listDueProfiles, writeProfile, writeProfileRetry, decryptSecret, json, nextDueAt,
  type CloudProfile, type CloudSchedule, type CloudServer,
} from "../_cloud.js";
import { routeAndExecuteServer } from "../_dispatch.js";
import { mcpCallServer } from "../_mcp-call.js";
import { freshUpsyAccess, migrateUpsy, upsyHealthDue, upsyConnected, withUpsyRetry } from "../_upsy.js";
import { isOwnerProfile } from "../_owner.js";
import { readAccount } from "../_account.js";
import { assembleMemoryFirstContext } from "../_context-assembly.js";
import { storeConfigured } from "../_store.js";
import {
  decideRun, encodeRunState, backoffMs, MAX_ATTEMPTS, HEARTBEAT_MS,
} from "../_run-state.js";
import { formatRoutineOutput } from "../_routine-output.js";
import { consolidateIfOverdue } from "../_consolidate.js";

/* ---- auth: Cloudflare Cron internal secret only ---- */
async function authorized(req: Request): Promise<boolean> {
  return Boolean(process.env.CRON_SECRET && req.headers.get("authorization") === `Bearer ${process.env.CRON_SECRET}`);
}

/* ---- push ---- */
async function push(profile: CloudProfile, title: string, body: string): Promise<boolean> {
  if (!profile.pushSubscription || !process.env.VAPID_PUBLIC_KEY || !process.env.VAPID_PRIVATE_KEY) return false;
  try {
    const webpush = await import("web-push");
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || "mailto:starfall@example.com",
      process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
    await webpush.sendNotification(
      profile.pushSubscription as never,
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

/** One queue entry per schedule+action, capped — no daily duplicates. */
function queueConfirm(profile: CloudProfile, schedule: CloudSchedule): void {
  const exists = profile.confirmQueue.some(
    (q) => q.scheduleId === schedule.id && q.actionText === schedule.actionText);
  if (!exists) {
    profile.confirmQueue.push({
      id: `cf_${Date.now().toString(36)}_${schedule.id.slice(0, 8)}`,
      scheduleId: schedule.id, actionText: schedule.actionText, at: Date.now(),
    });
  }
  profile.confirmQueue = profile.confirmQueue.slice(-20);
}

async function runSchedule(
  profile: CloudProfile, schedule: CloudSchedule,
): Promise<string> {
  const action = schedule.actionText;
  const isReminder = REMINDER.test(action)
    || !/^(open|scroll|click|tap|send|type|search|play|check|read|list|get)\b/i.test(action);
  if (isReminder) {
    if (inQuietHours(profile.timezone)) return "held-quiet-hours";
    const r = formatRoutineOutput({ kind: "reminder", action });
    const sent = await push(profile, r.title, r.body);
    if (!sent) queueConfirm(profile, schedule); // visible next app open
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
    call: (srv, tool, args) => withUpsyRetry(profile, srv.id,
      () => mcpCallServer(srv, tool, args)),
    trusted: schedule.trusted,
    contextText: memoryFirst?.combined,
  });
  if (out.kind === "none" || out.kind === "clarify") {
    queueConfirm(profile, schedule);
    const r = formatRoutineOutput({ kind: "needs-yes", action });
    await push(profile, r.title, r.body);
    return "queued-confirm-ambiguous-route";
  }
  if (out.kind === "needs_confirmation") {
    queueConfirm(profile, schedule);
    const r = formatRoutineOutput({ kind: "needs-yes", action });
    await push(profile, r.title, r.body);
    return "queued-confirm-risky";
  }
  if (out.kind === "error") throw new Error(out.question ?? "Tool error");
  const r = formatRoutineOutput({ kind: "done", action, result: out.result ?? "" });
  await push(profile, r.title, r.body);
  return `ran:${out.serverName}/${out.tool} via server-dispatch`;
}

const TICK_DEADLINE_MS = 25_000;

async function handler(req: Request): Promise<Response> {
  if (!(await authorized(req))) return json({ error: "unauthorized" }, 401);
  if (!storeConfigured()) return json({ error: "cloud store not connected" }, 503);
  const now = Date.now();
  const profiles = await listDueProfiles(now); // idle tick reads no full profiles
  let due = 0; let ran = 0; const notes: string[] = [];
  let nextWakeAt = now + HEARTBEAT_MS;
  const wake = (at: number | null) => {
    if (at != null && at > now && at < nextWakeAt) nextWakeAt = at;
  };
  let deferred = false;
  for (const { vault, profile } of profiles) {
    // Owner-quota isolation: cron spends the deployment owner's
    // function/Blob quota, so only owner-stamped profiles run.
    // Unstamped legacy profiles wait until the owner next syncs.
    if (!isOwnerProfile(profile)) continue;
    // Upsy keepalive first, even when schedules are paused/off and
    // even with no due schedule: the grant proves + rotates itself
    // in the cloud so it never rots while the app is closed.
    let changed = migrateUpsy(profile);
    if (upsyConnected(profile) && upsyHealthDue(profile, now)) {
      const fresh = await freshUpsyAccess(profile);
      changed = changed || fresh.changed;
      notes.push(fresh.token ? "upsy-keepalive:ok" : "upsy-keepalive:retry-scheduled");
    }
    if (!profile.enabled || profile.pauseAll) {
      if (changed) await writeProfileRetry(vault, profile);
      wake(nextDueAt(profile));
      continue;
    }
    for (const schedule of profile.schedules) {
      if (schedule.deleted || !schedule.enabled || schedule.cloud === false) continue; // 24/7 default-on; explicit cloud:false opts out
      const isDue = schedule.kind === "time"
        ? schedule.nextRunAt != null && schedule.nextRunAt <= now
        : schedule.lastRunAt == null || now - schedule.lastRunAt >= (schedule.pollMinutes || 15) * 60_000;
      if (!isDue) continue;
      const runKey = `${schedule.id}:${schedule.kind === "time" ? schedule.nextRunAt : Math.floor(now / 300_000)}`;
      const decision = decideRun(profile.runs[runKey], now,
        { quiet: inQuietHours(profile.timezone) });
      if (decision.action === "skip") continue;
      if (decision.action === "wait") { wake(decision.wakeAt); continue; }
      if (Date.now() - now > TICK_DEADLINE_MS) {
        deferred = true; wake(now + 60_000); break;
      }
      due += 1;
      profile.runs[runKey] = encodeRunState("running", decision.attempt, Date.now());
      changed = true;
      // Persist the claim before executing: a killed tick leaves a
      // stale "running" that retries, never a silent duplicate.
      await writeProfile(vault, profile);
      let terminal = true;
      try {
        let status: string;
        if (schedule.kind === "event") {
          const server = profile.servers.find((s) => s.id === schedule.eventServerId);
          if (!server || !schedule.eventTool) status = "event-no-server";
          else {
            const seen = await withUpsyRetry(profile, server.id,
              () => mcpCallServer(server, schedule.eventTool, {}));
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
        if (status === "held-quiet-hours") {
          // Held, not dropped: keep the due time, deliver after quiet.
          profile.runs[runKey] = encodeRunState("held", 0, Date.now());
          terminal = false;
          wake(now + 30 * 60_000);
        } else {
          profile.runs[runKey] = status;
        }
        profile.history.push({ at: now, scheduleId: schedule.id, status, note: schedule.actionText.slice(0, 120) });
        ran += 1;
        notes.push(`${schedule.id}:${status}`);
      } catch (err) {
        const note = err instanceof Error ? err.message.slice(0, 120) : "failed";
        if (decision.attempt >= MAX_ATTEMPTS) {
          profile.runs[runKey] = encodeRunState("failed", decision.attempt, Date.now());
          profile.history.push({ at: now, scheduleId: schedule.id, status: "failed", note });
          queueConfirm(profile, schedule); // visible next app open
          const r = formatRoutineOutput({ kind: "failed", action: schedule.actionText });
          await push(profile, r.title, `${r.body} Tried ${MAX_ATTEMPTS} times.`);
          notes.push(`${schedule.id}:failed-final`);
        } else {
          profile.runs[runKey] = encodeRunState("failed", decision.attempt, Date.now());
          profile.history.push({
            at: now, scheduleId: schedule.id,
            status: `failed-retry-${decision.attempt}`, note,
          });
          terminal = false;
          wake(now + backoffMs(decision.attempt));
          notes.push(`${schedule.id}:failed-retry-${decision.attempt}`);
        }
      }
      schedule.lastRunAt = now;
      if (terminal && schedule.kind === "time") {
        schedule.nextRunAt = advance(schedule, now);
        if (schedule.recurrence === "once") schedule.enabled = false;
      }
      schedule.updatedAt = now;
      // Persist after every schedule: completed work survives a
      // killed tick; only the in-flight run can repeat, bounded.
      await writeProfile(vault, profile);
      changed = false;
    }
    // Prune old run keys.
    const keys = Object.keys(profile.runs);
    if (keys.length > 500) {
      for (const k of keys.slice(0, keys.length - 500)) delete profile.runs[k];
      changed = true;
    }
    if (changed) await writeProfile(vault, profile);
    wake(nextDueAt(profile));
    if (deferred) break;
  }
  // Memory consolidation is overdue-driven, not daily-cron-only.
  const memoryConsolidated = await consolidateIfOverdue(now).catch(() => 0);
  return json({
    ok: true, profiles: profiles.length, due, ran, notes,
    deferred, memoryConsolidated, nextWakeAt,
    store: "durable-object-sqlite automation/", at: new Date(now).toISOString(),
  });
}
export const GET = handler;
export const POST = handler;
