// Canonical shared module lives under api/ so the Worker packages it with
// serverless functions; src/upsy-apps.ts is only a re-export (no drift).
// Upsy nested apps: most hands live INSIDE Upsy, not as top-level
// tools. Upsy's tool list only shows app_tools/app_call — each app's
// tools appear only after app_tools {app}. Real account check
// 2026-12-22: 45 nested apps, My phone alone has 13 tools. Expanding
// every app every turn would be slow/costly, so discovery is two-level:
// cache the app catalog, expand only relevant apps, cache their tools,
// and keep stable nested identity through execution. Pure parsing here.

export interface UpsyApp { id: string; name: string; description?: string }
export interface NestedTool { name: string; description: string; inputSchema: Record<string, unknown> }

/** Phone-control intent: expand nested phone tools before deciding. */
export function isPhoneIntent(text: string, suggestedTool?: string): boolean {
  if (suggestedTool?.startsWith("phone_")) return true;
  return /\b(phone|android|droidpod|my device|screen|tap|swipe|notification|whatsapp)\b/i.test(text)
    && /\b(phone|android|device|upsy|control|tap|open|screen|notification)\b/i.test(text);
}

/** Starfall's own MCP app inside Upsy: routing to it loops
 *  Starfall -> Upsy -> Starfall. Never a routable hand. */
export function isSelfUpsyApp(app: UpsyApp): boolean {
  return /^starfall$/i.test(app.name.trim())
    || /starfall\.page/i.test(`${app.name} ${app.description ?? ""}`);
}

/** Parse app_tools list text: "- mcp-xxxx: My phone, the user's own MCP server" */
export function parseUpsyApps(result: string): UpsyApp[] {
  const apps: UpsyApp[] = [];
  for (const line of result.split("\n")) {
    const m = line.match(/^-\s+([\w-]+):\s+([^,]+)(?:,\s*(.*))?$/);
    if (m) apps.push({ id: m[1], name: m[2].trim(), description: (m[3] ?? "").trim() });
  }
  return apps;
}

export function findPhoneApp(apps: UpsyApp[]): UpsyApp | undefined {
  return apps.find((a) => /phone|android|droid/i.test(a.name));
}

const APP_SYNONYMS: Record<string, string[]> = {
  phone: ["phone", "android", "droidpod", "device", "screen", "notification", "whatsapp"],
  github: ["github", "repo", "repository", "issue", "pull request", "pr"],
  gmail: ["gmail", "email", "mail", "inbox"],
  "google calendar": ["calendar", "event", "schedule", "meeting"],
  "google drive": ["drive", "docs", "sheets", "file"],
  slack: ["slack", "channel"],
  telegram: ["telegram"],
  linkedin: ["linkedin"],
  notion: ["notion", "page", "database"],
  vercel: ["vercel", "deploy", "deployment"],
  cloudflare: ["cloudflare", "worker", "dns"],
  supabase: ["supabase", "database", "postgres"],
  neon: ["neon", "postgres", "database"],
};

/**
 * Relevant nested apps for an intent. App-name/description match first;
 * phone intent always includes the phone app; an unknown suggested
 * tool expands a bounded set so discovery can prove availability
 * instead of Live guessing unavailable.
 */
export function relevantUpsyApps(
  apps: UpsyApp[],
  text: string,
  suggestedTool?: string,
  limit = 4,
): UpsyApp[] {
  const lower = ` ${text.toLowerCase()} `;
  const scored = apps.filter((app) => !isSelfUpsyApp(app)).map((app, i) => {
    const name = app.name.toLowerCase();
    let score = 0;
    if (lower.includes(name)) score += 20;
    for (const word of name.split(/[^a-z0-9]+/).filter((w) => w.length > 2)) {
      if (lower.includes(word)) score += 6;
    }
    for (const synonym of APP_SYNONYMS[name] ?? []) {
      if (lower.includes(synonym)) score += 8;
    }
    for (const word of (app.description ?? "").toLowerCase().split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3)) {
      if (lower.includes(word)) score += 1;
    }
    if (isPhoneIntent(text, suggestedTool) && /phone|android|droid/i.test(app.name)) score += 30;
    if (suggestedTool && app.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")
      .includes(suggestedTool.split("_")[0])) score += 10;
    return { app, i, score };
  }).sort((a, b) => b.score - a.score || a.i - b.i);
  const relevant = scored.filter((x) => x.score > 0).slice(0, limit).map((x) => x.app);
  if (relevant.length) return relevant;
  // Unknown/custom tool language: bounded discovery sweep. Cached after
  // first expansion, so this is not paid every turn.
  if (suggestedTool || /\b(custom|upsy app|connected app|tool)\b/i.test(text)) {
    return apps.filter((a) => !isSelfUpsyApp(a)).slice(0, Math.min(limit, apps.length));
  }
  return [];
}

/** Parse app_tools {app} result: JSON array of {name, description, inputSchema}. */
export function parseNestedTools(result: string): NestedTool[] {
  try {
    const start = result.indexOf("[");
    if (start < 0) return [];
    const parsed = JSON.parse(result.slice(start)) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((t): t is Record<string, unknown> =>
        !!t && typeof t === "object" && typeof (t as { name?: unknown }).name === "string")
      .map((t) => ({
        name: t.name as string,
        description: typeof t.description === "string" ? t.description : "",
        inputSchema: (t.inputSchema && typeof t.inputSchema === "object"
          ? t.inputSchema : {}) as Record<string, unknown>,
      }));
  } catch { return []; }
}

/** Nested tools that must wait for a spoken yes (send/type/delete class). */
export function nestedDestructive(toolName: string): boolean {
  return /reply|send|type|delete|remove|post|submit|pay|buy|share|transfer/i.test(toolName);
}
