// Canonical schedule parsing, shared server (MCP/cron) + client.
// Worker runs UTC; the person's timezone decides wall-clock time, so
// "tomorrow 9am" in Asia/Dhaka is 03:00 UTC, never 09:00 UTC.
// No time in the words = null. Starfall asks, never guesses 9am.
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

export interface ParsedSchedule {
  title: string;
  actionText: string;
  recurrence: "once" | "daily" | "weekdays" | "weekly" | "monthly";
  time: string;
  days: number[];
  onceAt: number | null;
  nextRunAt: number | null;
  describe: string;
}

/** Wall-clock parts of an epoch in a timezone. */
function safeTimezone(timezone: string): string {
  try { new Intl.DateTimeFormat("en-US", { timeZone: timezone }); return timezone; }
  catch { return "Asia/Dhaka"; }
}
function partsIn(epoch: number, timezone: string) {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone, year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric", hourCycle: "h23",
    weekday: "short",
  });
  const p: Record<string, string> = {};
  for (const part of fmt.formatToParts(new Date(epoch))) p[part.type] = part.value;
  return {
    year: Number(p.year), month: Number(p.month) - 1, day: Number(p.day),
    hour: Number(p.hour) % 24, minute: Number(p.minute),
    weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday),
  };
}

/** Epoch for a wall-clock date/time in a timezone (offset via Intl). */
export function epochInTimezone(
  year: number, month: number, day: number, hh: number, mm: number, timezone: string,
): number {
  let guess = Date.UTC(year, month, day, hh, mm);
  for (let i = 0; i < 3; i++) {
    const p = partsIn(guess, timezone);
    const asUtc = Date.UTC(p.year, p.month, p.day, p.hour, p.minute);
    const want = Date.UTC(year, month, day, hh, mm);
    if (asUtc === want) break;
    guess += want - asUtc;
  }
  return guess;
}

function clockText(hh: number, mm: number): string {
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, "0")} ${hh >= 12 ? "PM" : "AM"}`;
}

export function describeParsed(
  s: Pick<ParsedSchedule, "recurrence" | "time" | "days" | "onceAt" | "actionText">,
  timezone: string,
): string {
  const [hh, mm] = s.time.split(":").map(Number);
  const clock = clockText(hh, mm || 0);
  let when: string;
  if (s.recurrence === "once" && s.onceAt) {
    when = new Intl.DateTimeFormat("en-US", {
      timeZone: timezone, weekday: "short", month: "short", day: "numeric",
    }).format(new Date(s.onceAt)) + `, ${clock}`;
  } else if (s.recurrence === "daily") when = `Every day ${clock}`;
  else if (s.recurrence === "weekdays") when = `Weekdays ${clock}`;
  else if (s.recurrence === "weekly") {
    when = `${s.days.map((d) => DAY_NAMES[d]).join(", ") || "Weekly"} ${clock}`;
  } else when = `Monthly on day ${s.days[0] ?? 1}, ${clock}`;
  return `${when} (${timezone}) - ${s.actionText}`;
}

/** Next epoch strictly after `now` for a recurring wall-clock time. */
export function nextRunFor(
  recurrence: ParsedSchedule["recurrence"], time: string, days: number[],
  onceAt: number | null, now: number, timezoneIn: string,
): number | null {
  let timezone = timezoneIn;
  if (recurrence === "once") return onceAt && onceAt > now ? onceAt : null;
  const [hh, mm] = time.split(":").map(Number);
  if (Number.isNaN(hh)) return null;
  timezone = safeTimezone(timezone);
  const start = partsIn(now, timezone);
  for (let add = 0; add < 370; add++) {
    const base = new Date(Date.UTC(start.year, start.month, start.day + add));
    const y = base.getUTCFullYear(), mo = base.getUTCMonth(), d = base.getUTCDate();
    const epoch = epochInTimezone(y, mo, d, hh, mm || 0, timezone);
    if (epoch <= now) continue;
    const wd = partsIn(epoch, timezone).weekday;
    if (recurrence === "daily") return epoch;
    if (recurrence === "weekdays" && wd >= 1 && wd <= 5) return epoch;
    if (recurrence === "weekly" && (days.length ? days : [start.weekday]).includes(wd)) return epoch;
    if (recurrence === "monthly" && d === (days[0] ?? 1)) return epoch;
  }
  return null;
}

export function parseSchedule(
  words: string,
  opts: { now?: number; timezone?: string } = {},
): ParsedSchedule | null {
  const now = opts.now ?? Date.now();
  const timezone = safeTimezone(opts.timezone || "Asia/Dhaka");
  const text = words.trim();
  const lower = text.toLowerCase();
  const timeMatch = lower.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/)
    ?? lower.match(/\bat\s+(\d{1,2}):(\d{2})\b/);
  const hasDate = /\b(tomorrow|today|tonight|weekdays?|daily|monthly)\b/.test(lower)
    || /\bevery\s+(day|morning|evening|night|weekday|weekdays|sunday|monday|tuesday|wednesday|thursday|friday|saturday|month)\b/.test(lower)
    || /\b\d{4}-\d{2}-\d{2}\b/.test(lower)
    || /\b\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/.test(lower)
    || /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}\b/.test(lower);
  if (!timeMatch && !hasDate) return null;
  // Date words without a clock time: ask, do not silently pick 9am,
  // unless the words themselves imply morning/evening/night.
  let hh = -1, mm = 0;
  if (timeMatch) {
    hh = Number(timeMatch[1]); mm = Number(timeMatch[2] ?? 0);
    if (timeMatch[3] === "pm" && hh < 12) hh += 12;
    if (timeMatch[3] === "am" && hh === 12) hh = 0;
  } else if (/\bmorning\b/.test(lower)) hh = 9;
  else if (/\bevening\b/.test(lower)) hh = 18;
  else if (/\b(night|tonight)\b/.test(lower)) hh = 21;
  else return null;
  if (hh > 23 || mm > 59) return null;
  const time = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;

  let action = text;
  const remind = text.match(/remind me(?: to)?\s+(.+)$/i);
  if (remind) action = remind[1];
  action = action
    .replace(/\b(every|each)\s+(weekday|weekdays|day|morning|evening|night|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi, "")
    .replace(/\b(tomorrow|today|tonight|daily|monthly|weekdays?)\b/gi, "")
    .replace(/\bat\s+\d{1,2}(:\d{2})?\s*(am|pm)?\b/gi, "")
    .replace(/\b\d{1,2}(:\d{2})?\s*(am|pm)\b/gi, "")
    .replace(/\bon\s+\d{1,2}\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi, "")
    .replace(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}\b/gi, "")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/gi, "")
    .replace(/^(please\s+)?(schedule|remind me to|remind me)\s*/i, "")
    .replace(/\s+/g, " ").trim().replace(/^[.,\s]+|[.!?]+$/g, "");
  if (!action) action = "Reminder";
  const title = action.length > 60 ? `${action.slice(0, 57)}...` : action;
  const today = partsIn(now, timezone);

  const finish = (
    recurrence: ParsedSchedule["recurrence"], days: number[], onceAt: number | null,
  ): ParsedSchedule => {
    const base = { title, actionText: action, recurrence, time, days, onceAt };
    return {
      ...base,
      nextRunAt: nextRunFor(recurrence, time, days, onceAt, now, timezone),
      describe: describeParsed(base, timezone),
    };
  };

  const iso = lower.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  const dateA = lower.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/);
  const dateB = lower.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+(\d{1,2})\b/);
  if (iso || dateA || dateB) {
    let y = today.year, mo: number, d: number;
    if (iso) { y = Number(iso[1]); mo = Number(iso[2]) - 1; d = Number(iso[3]); }
    else if (dateA) { mo = MONTHS[dateA[2]]; d = Number(dateA[1]); }
    else { mo = MONTHS[dateB![1]]; d = Number(dateB![2]); }
    let onceAt = epochInTimezone(y, mo, d, hh, mm, timezone);
    if (onceAt <= now && !iso) onceAt = epochInTimezone(y + 1, mo, d, hh, mm, timezone);
    return finish("once", [], onceAt);
  }
  if (/\btomorrow\b/.test(lower)) {
    const base = new Date(Date.UTC(today.year, today.month, today.day + 1));
    return finish("once", [], epochInTimezone(
      base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hh, mm, timezone));
  }
  if (/\bweekdays?\b/.test(lower)) return finish("weekdays", [1, 2, 3, 4, 5], null);
  const dayMatch = lower.match(/\bevery\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/);
  if (dayMatch) {
    return finish("weekly", [DAY_NAMES.findIndex((d) => d.toLowerCase() === dayMatch[1])], null);
  }
  if (/\bevery\s+(day|morning|evening|night)\b|\bdaily\b/.test(lower)) {
    return finish("daily", [], null);
  }
  if (/\bmonthly\b|\bevery month\b/.test(lower)) {
    const dom = Number(lower.match(/\bon (?:the )?(\d{1,2})(?:st|nd|rd|th)?\b/)?.[1] ?? today.day);
    return finish("monthly", [Math.min(28, Math.max(1, dom))], null);
  }
  // Plain clock time / today / tonight: today if ahead, else tomorrow.
  let onceAt = epochInTimezone(today.year, today.month, today.day, hh, mm, timezone);
  if (onceAt <= now) {
    const base = new Date(Date.UTC(today.year, today.month, today.day + 1));
    onceAt = epochInTimezone(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hh, mm, timezone);
  }
  return finish("once", [], onceAt);
}
