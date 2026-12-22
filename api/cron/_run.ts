// Starfall 24/7 cloud executor — runs even when PWA/phone is closed.
//
// Triggered every 5 minutes by GitHub Actions (OIDC-authenticated, no
// stored secret) + Vercel daily cron backup (Bearer CRON_SECRET).
// Same Decision 2 dispatcher brain as the client lane: due schedules
// and event polls are decided (choice/noul/score) when the user opted
// into the BYOK cloud key vault; without it, safe actions only —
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
import { decide } from "../../server/decide.js";
import { freshUpsyAccess, migrateUpsy } from "../_upsy.js";
import { isOwnerProfile } from "../_owner.js";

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

/* ---- MCP JSON-RPC (Streamable HTTP, server-side) ---- */
async function mcpCall(server: CloudServer, tool: string, args: Record<string, unknown>): Promise<string> {
  const token = await decryptSecret(server.tokenEnc);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const extra = await decryptSecret(server.headersEnc);
  for (const line of extra.split("\n")) {
    const i = line.indexOf(":");
    if (i > 0) headers[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const rpc = async (payload: unknown, session?: string) => {
    const res = await fetch(server.url, {
      method: "POST",
      headers: { ...headers, ...(session ? { "Mcp-Session-Id": session } : {}) },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    const dataLine = text.split("\n").find((l) => l.startsWith("data:"));
    const parsed = JSON.parse(dataLine ? dataLine.slice(5) : text || "{}") as
      { result?: { content?: { type: string; text?: string }[]; isError?: boolean }; error?: { message?: string } };
    return { parsed, session: res.headers.get("mcp-session-id") ?? session };
  };
  const init = await rpc({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "starfall-cloud", version: "1.0" } },
  });
  await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, init.session).catch(() => undefined);
  const { parsed } = await rpc({
    jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: tool, arguments: args },
  }, init.session);
  if (parsed.error) throw new Error(parsed.error.message ?? "MCP error");
  const text = (parsed.result?.content ?? []).filter((c) => c.type === "text")
    .map((c) => c.text ?? "").join("\n").trim();
  if (parsed.result?.isError) throw new Error(text || "Tool error");
  return text || "Done.";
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
  profile: CloudProfile, schedule: CloudSchedule, byokKey: string,
): Promise<string> {
  const action = schedule.actionText;
  const isReminder = REMINDER.test(action)
    || !/^(open|scroll|click|tap|send|type|search|play|check|read|list|get)\b/i.test(action);
  if (isReminder) {
    if (inQuietHours(profile.timezone)) return "held-quiet-hours";
    const sent = await push(profile, "Starfall reminder", action);
    return sent ? "reminder-pushed" : "reminder-no-push-subscription";
  }
  // Candidate MCP tools (allowlisted, scoped, unpaused).
  const candidates: { id: string; server: CloudServer; tool: string; scope: string; desc: string }[] = [];
  for (const server of profile.servers) {
    if (server.paused || !server.url.startsWith("https://")) continue;
    for (const tool of server.tools) {
      if (!tool.allowed || !server.scopes.includes(tool.scope)) continue;
      candidates.push({
        id: `tool_${candidates.length}`, server, tool: tool.name, scope: tool.scope,
        desc: `[${server.name}] ${tool.name.replaceAll("_", " ")} — ${tool.description}`,
      });
    }
  }
  if (!candidates.length) {
    await push(profile, "Starfall", `Schedule due: ${action}. No cloud hands paired to run it.`);
    return "no-cloud-hands";
  }
  // Decision 2 dispatcher decides when BYOK cloud vault is enabled.
  let chosen = candidates[0];
  let decidedBy = "safe-keyword";
  if (byokKey) {
    const descriptions: Record<string, string> = {
      ask_confirm: "Risky or unclear — ask the person first",
      do_nothing: "Do not act",
    };
    for (const c of candidates) descriptions[c.id] = c.desc;
    const verdict = await decide({
      candidates: Object.keys(descriptions),
      candidateDescriptions: descriptions,
      contextText: `24/7 cloud schedule due. Trusted routine: ${schedule.trusted}.`,
      state: {
        gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
        mouth: { open: 0, smile: 0, speaking: false },
        voice: { transcript: action, isFinal: true, msSinceSpeechEnd: 0 },
        screen: { openApp: "starfall-cloud", scrollMode: false, recentActions: [] },
        trigger: "cloud_schedule",
      },
    }, byokKey);
    if (verdict.source === "gemini-decision-2") {
      decidedBy = "gemini-decision-2";
      if (verdict.action === "do_nothing" || verdict.action === "ask_confirm"
        || verdict.safeToProceed < 0.6) {
        profile.confirmQueue.push({
          id: `cf_${Date.now().toString(36)}`, scheduleId: schedule.id,
          actionText: action, at: Date.now(),
        });
        await push(profile, "Starfall needs your yes", `${action} — open Starfall to confirm.`);
        return "queued-confirm-decision2";
      }
      chosen = candidates.find((c) => c.id === verdict.action) ?? chosen;
    }
  } else {
    // No cloud key: keyword match, safe scopes only.
    const words = new Set(action.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    const scored = candidates.map((c) => ({
      c, score: c.desc.toLowerCase().split(/[^a-z0-9]+/).filter((w) => words.has(w)).length,
    })).sort((a, b) => b.score - a.score);
    if (!scored[0] || scored[0].score === 0) {
      await push(profile, "Starfall", `Schedule due: ${action}. I could not match it to a cloud hand safely.`);
      return "no-safe-match";
    }
    chosen = scored[0].c;
  }
  const destructive = chosen.scope === "send" || chosen.scope === "delete" || RISKY.test(action);
  if (destructive && !schedule.trusted) {
    profile.confirmQueue.push({
      id: `cf_${Date.now().toString(36)}`, scheduleId: schedule.id,
      actionText: action, at: Date.now(),
    });
    await push(profile, "Starfall needs your yes", `${action} — open Starfall to confirm. Risky steps never run silently.`);
    return "queued-confirm-risky";
  }
  const result = await mcpCall(chosen.server, chosen.tool, {});
  await push(profile, "Starfall done", `${action} — ${result.slice(0, 140)}`);
  return `ran:${chosen.server.name}/${chosen.tool} via ${decidedBy}`;
}

async function handler(req: Request): Promise<Response> {
  if (!(await authorized(req))) return json({ error: "unauthorized" }, 401);
  if (!process.env.BLOB_READ_WRITE_TOKEN) return json({ error: "cloud store not connected" }, 503);
  const now = Date.now();
  const profiles = await listProfiles();
  let due = 0; let ran = 0; const notes: string[] = [];
  for (const { vault, profile } of profiles) {
    // Owner-quota isolation: cron spends the deployment owner's
    // function/Blob quota, so only owner-stamped profiles run.
    // Unstamped legacy profiles wait until the owner next syncs.
    if (!isOwnerProfile(profile)) continue;
    if (!profile.enabled || profile.pauseAll) continue;
    const byokKey = profile.keyOvernight ? await decryptSecret(profile.byokEnc) : "";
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
            const seen = await mcpCall(server, schedule.eventTool, {});
            const conditionWords = (schedule.eventCondition || "").toLowerCase()
              .split(/[^a-z0-9]+/).filter((w) => w.length > 3);
            const matched = !conditionWords.length
              || conditionWords.some((w) => seen.toLowerCase().includes(w));
            status = matched
              ? await runSchedule(profile, schedule, byokKey)
              : "event-not-matched";
          }
        } else {
          status = await runSchedule(profile, schedule, byokKey);
        }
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
