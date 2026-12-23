// Sentry, lite: a zero-dependency envelope client instead of
// @sentry/cloudflare. The SDK's bundle + per-request init/tracing
// is real CPU against the Workers Free 10ms budget; an error event
// is one small JSON POST, sent fire-and-forget via waitUntil, only
// when something actually broke. No DSN = silent no-op, so
// provisioned user homes (which never receive a DSN) report
// nothing anywhere. Privacy law: error type, scrubbed message,
// stack function/file/line, route, method, status, release,
// environment only. Never request bodies, headers, cookies, user,
// chat, memory, typed text, or tokens.
export interface SentryEnv { [key: string]: unknown }
type FetchImpl = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<unknown>;

export function parseDsn(dsn: unknown): { origin: string; publicKey: string; projectId: string } | null {
  if (typeof dsn !== "string" || !dsn) return null;
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/\//g, "");
    if (u.protocol !== "https:" || !u.username || !/^\d+$/.test(projectId)) return null;
    return { origin: u.origin, publicKey: u.username, projectId };
  } catch { return null; }
}

export function scrubText(input: unknown): string {
  return String(input ?? "")
    .replace(/\bBearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/\b(token|secret|password|passwd|api[_-]?key|authorization|cookie|code|key)\s*[:=]\s*\S+/gi, "$1=[redacted]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[jwt]")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]")
    .replace(/(\bhttps?:\/\/[^\s?]+)\?\S*/g, "$1?[redacted]")
    .replace(/\b[0-9a-f]{24,}\b/gi, "[hex]")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "[long]")
    .slice(0, 300);
}

// Route template only: /api/<head>, /mcp, /assets, / — never a raw
// path that could carry an id or token.
export function routeName(pathname: string): string {
  if (pathname === "/mcp") return "/mcp";
  if (pathname.startsWith("/.well-known/")) return "/.well-known";
  if (pathname.startsWith("/assets/")) return "/assets";
  const m = pathname.match(/^\/api\/([a-z-]+)/);
  if (m) return `/api/${m[1]}`;
  return "/";
}

function frames(stack: unknown) {
  const out: { function: string; filename: string; lineno?: number; colno?: number; in_app: boolean }[] = [];
  for (const line of String(stack ?? "").split("\n").slice(1, 31)) {
    const m = line.match(/at\s+(?:async\s+)?([^\s(]+)?\s*\(?([^()\s]+):(\d+):(\d+)\)?/);
    if (!m) continue;
    out.push({
      function: scrubText(m[1] ?? "?").slice(0, 80),
      filename: (m[2].split("/").pop() ?? "?").slice(0, 80),
      lineno: Number(m[3]), colno: Number(m[4]), in_app: true,
    });
  }
  return out.reverse(); // Sentry wants oldest frame first
}

// In-isolate guard: same fingerprint at most once a minute, and a
// hard ceiling so a crash loop can never flood the quota or CPU.
const seen = new Map<string, number>();
let windowStart = 0, windowCount = 0;
export function resetSentryStateForTest() { seen.clear(); windowStart = 0; windowCount = 0; }
function allowed(fingerprint: string, now: number): boolean {
  if (now - windowStart > 60_000) { windowStart = now; windowCount = 0; }
  if (windowCount >= 30) return false;
  const last = seen.get(fingerprint) ?? 0;
  if (now - last < 60_000) return false;
  seen.set(fingerprint, now); windowCount++;
  if (seen.size > 200) seen.clear();
  return true;
}

function eventId(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return [...b].map(x => x.toString(16).padStart(2, "0")).join("");
}

async function send(env: SentryEnv, type: string, payload: Record<string, unknown>, fetchImpl: FetchImpl): Promise<boolean> {
  const dsn = parseDsn(env.SENTRY_DSN);
  if (!dsn) return false;
  const id = eventId();
  const body = [
    JSON.stringify({ event_id: id, sent_at: new Date().toISOString(), dsn: String(env.SENTRY_DSN) }),
    JSON.stringify({ type }),
    JSON.stringify(payload),
  ].join("\n");
  try {
    await fetchImpl(`${dsn.origin}/api/${dsn.projectId}/envelope/`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=starfall-sentry-lite/1.0.0, sentry_key=${dsn.publicKey}`,
      },
      body,
    });
    return true;
  } catch { return false; } // monitoring must never break the product
}

function base(env: SentryEnv) {
  const release = String(env.SENTRY_RELEASE ?? env.STARFALL_RELEASE_VERSION ?? "");
  return {
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: env.STARFALL_MODE === "entry" ? "entry" : "owner",
    ...(release ? { release } : {}),
    sdk: { name: "starfall-sentry-lite", version: "1.0.0" },
    contexts: { runtime: { name: "cloudflare-workers" } },
  };
}

export async function captureException(
  env: SentryEnv, error: unknown,
  ctx: { route: string; method?: string; status?: number; cron?: string },
  fetchImpl: FetchImpl = fetch as FetchImpl,
): Promise<boolean> {
  if (!parseDsn(env.SENTRY_DSN)) return false;
  const err = error instanceof Error ? error : new Error(scrubText(error));
  const type = scrubText(err.name || "Error").slice(0, 80);
  if (!allowed(`${ctx.route}:${type}:${scrubText(err.message).slice(0, 80)}`, Date.now())) return false;
  return send(env, "event", {
    ...base(env),
    transaction: ctx.route,
    fingerprint: [ctx.route, type],
    tags: { route: ctx.route, ...(ctx.method ? { method: ctx.method } : {}), ...(ctx.status ? { status: String(ctx.status) } : {}), ...(ctx.cron ? { cron: ctx.cron } : {}) },
    exception: { values: [{ type, value: scrubText(err.message), stacktrace: { frames: frames(err.stack) } }] },
  }, fetchImpl);
}

// Handler returned 5xx without throwing: still a break worth seeing.
// 4xx is expected traffic (auth, entry-only) and stays silent.
export async function captureHttpError(
  env: SentryEnv, ctx: { route: string; method?: string; status: number },
  fetchImpl: FetchImpl = fetch as FetchImpl,
): Promise<boolean> {
  if (ctx.status < 500 || !parseDsn(env.SENTRY_DSN)) return false;
  if (!allowed(`${ctx.route}:http:${ctx.status}`, Date.now())) return false;
  return send(env, "event", {
    ...base(env),
    transaction: ctx.route,
    fingerprint: [ctx.route, `http-${ctx.status}`],
    tags: { route: ctx.route, status: String(ctx.status), ...(ctx.method ? { method: ctx.method } : {}) },
    exception: { values: [{ type: `Http${ctx.status}`, value: `${ctx.method ?? ""} ${ctx.route} returned ${ctx.status}`.trim() }] },
  }, fetchImpl);
}

// Cron monitoring: a check-in per scheduled run auto-creates the
// monitor in Sentry; a missed check-in alerts even if the Worker
// never runs at all. That is the failure mode errors alone miss.
export async function captureCheckIn(
  env: SentryEnv,
  ctx: { slug: string; schedule: string; status: "ok" | "error"; durationMs?: number },
  fetchImpl: FetchImpl = fetch as FetchImpl,
): Promise<boolean> {
  if (!parseDsn(env.SENTRY_DSN)) return false;
  const id = eventId();
  return send(env, "check_in", {
    check_in_id: `${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`,
    monitor_slug: ctx.slug,
    status: ctx.status,
    ...(ctx.durationMs != null ? { duration: ctx.durationMs / 1000 } : {}),
    environment: env.STARFALL_MODE === "entry" ? "entry" : "owner",
    monitor_config: {
      schedule: { type: "crontab", value: ctx.schedule },
      checkin_margin: 5, max_runtime: 10, timezone: "UTC",
    },
  }, fetchImpl);
}
