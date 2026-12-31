// Starfall scheduling — time/day/date + event triggers, humane and honest.
//
// Execution reality (said plainly in UI): 24/7 scheduling is ON by
// default for every Cloudflare account. The Cloudflare executor runs due
// time/date + event schedules every ~5 minutes even when the PWA/phone
// is closed and pushes a notification; a closed browser cannot speak.
// Local timers also run while open. Quiet hours 21:30–06:30, risky
// steps confirm, pause-all anytime. Schedules sync through the
// account vault, so they are portable across devices.
import { deviceId, type ScheduleRecord } from "./memory";
import { parseSchedule, nextRunFor, DAY_NAMES } from "../api/_schedule.ts";
export { DAY_NAMES };

export const newScheduleId = () =>
  `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export function deviceTimezone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Dhaka"; }
  catch { return "Asia/Dhaka"; }
}

/** Next run for a time schedule, in the schedule timezone. */
export function computeNextRun(s: ScheduleRecord, from = new Date()): number | null {
  if (s.kind !== "time" || s.deleted) return null;
  return nextRunFor(s.recurrence, s.time, s.days, s.onceAt, from.getTime(),
    s.timezone || deviceTimezone());
}

/** One humane moment for settings cards: weekday, month, day, clock —
 * no seconds or year. Formatted in the schedule's own timezone when
 * given, so the clock beside "(Asia/Dhaka)" is that timezone's clock,
 * not the viewing device's (visual audit 2026-12-31). */
export function formatScheduleMoment(ms: number, timeZone?: string): string {
  try {
    return new Date(ms).toLocaleString([], {
      weekday: "short", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit",
      ...(timeZone ? { timeZone } : {}),
    });
  } catch {
    return new Date(ms).toLocaleString([], {
      weekday: "short", month: "short", day: "numeric",
      hour: "numeric", minute: "2-digit",
    });
  }
}

function scheduleWhen(s: ScheduleRecord): string {
  if (s.kind === "event") {
    return `When ${s.eventCondition || "the event happens"}`;
  }
  const [hh, mm] = s.time.split(":").map(Number);
  const hour12 = ((hh + 11) % 12) + 1;
  const ampm = hh >= 12 ? "PM" : "AM";
  const clock = `${hour12}:${String(mm || 0).padStart(2, "0")} ${ampm}`;
  return s.recurrence === "once" && s.onceAt
    ? formatScheduleMoment(s.onceAt, s.timezone)
    : s.recurrence === "daily" ? `Every day ${clock}`
    : s.recurrence === "weekdays" ? `Weekdays ${clock}`
    : s.recurrence === "weekly" ? `${s.days.map((d) => DAY_NAMES[d]).join(", ") || "Weekly"} ${clock}`
    : `Monthly on day ${s.days[0] ?? 1}, ${clock}`;
}

export function describeSchedule(s: ScheduleRecord): string {
  return `${scheduleWhen(s)} — ${s.actionText}`;
}

/** Card line under the title. The parser sets the title to the action
 * itself, so repeating the action here made
 * every card read the same words twice in its two largest lines —
 * title "Open WhatsApp", body "Weekdays 9:00 AM — open WhatsApp" —
 * and wrapped the body to 2 lines at 360px. When the title already
 * says the action, the card shows only when it runs; a distinct
 * title keeps the full action (visual audit 2026-12-31). */
export function scheduleCardLine(s: ScheduleRecord): string {
  const norm = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const title = norm(s.title);
  const action = norm(s.actionText);
  return title && title === action
    ? scheduleWhen(s)
    : describeSchedule(s);
}

export interface ParsedSchedule {
  title: string;
  actionText: string;
  recurrence: ScheduleRecord["recurrence"];
  time: string;
  days: number[];
  onceAt: number | null;
}

/**
 * Parse plain scheduling words. Returns null when no time is found —
 * Starfall then asks one small question instead of guessing.
 */
export function parseScheduleWords(words: string, now = new Date()): ParsedSchedule | null {
  const parsed = parseSchedule(words, { now: now.getTime(), timezone: deviceTimezone() });
  if (!parsed) return null;
  return { title: parsed.title, actionText: parsed.actionText,
    recurrence: parsed.recurrence, time: parsed.time, days: parsed.days,
    onceAt: parsed.onceAt };
}

export function makeSchedule(parsed: ParsedSchedule): ScheduleRecord {
  const now = Date.now();
  const base: ScheduleRecord = {
    id: newScheduleId(),
    title: parsed.title,
    actionText: parsed.actionText,
    kind: "time",
    recurrence: parsed.recurrence,
    time: parsed.time,
    days: parsed.days,
    onceAt: parsed.onceAt,
    timezone: deviceTimezone(),
    enabled: true,
    trusted: false,
    nextRunAt: null,
    lastRunAt: null,
    eventServerId: "",
    eventTool: "",
    eventCondition: "",
    pollMinutes: 15,
    createdAt: now,
    updatedAt: now,
    deviceId: deviceId(),
    cloud: true,
  };
  base.nextRunAt = computeNextRun(base);
  return base;
}

export function makeEventSchedule(input: {
  title: string; actionText: string; serverId: string; tool: string;
  condition: string; pollMinutes: number;
}): ScheduleRecord {
  const now = Date.now();
  return {
    id: newScheduleId(),
    title: input.title || input.actionText,
    actionText: input.actionText,
    kind: "event",
    recurrence: "once",
    time: "09:00",
    days: [],
    onceAt: null,
    timezone: deviceTimezone(),
    enabled: true,
    trusted: false,
    nextRunAt: null,
    lastRunAt: null,
    eventServerId: input.serverId,
    eventTool: input.tool,
    eventCondition: input.condition,
    pollMinutes: Math.max(5, input.pollMinutes || 15),
    createdAt: now,
    updatedAt: now,
    deviceId: deviceId(),
    cloud: true,
  };
}

/** Quiet hours 21:30–06:30 local: speak later, never wake the house. */
export function inQuietHours(date = new Date()): boolean {
  const mins = date.getHours() * 60 + date.getMinutes();
  return mins >= 21 * 60 + 30 || mins < 6 * 60 + 30;
}
