// Every Starfall API, exposed to the agent model for fine-grained
// control. UI stays clean; the model drives the same APIs the UI uses.
// Risk gates: read = free, confirm = spoken yes first, refuse = never
// (secrets, identity callbacks, cron internals, external URLs).
export interface ApiEntry { route: string; methods: string; does: string }
export const API_CATALOG: ApiEntry[] = [
  { route: "/api/account", methods: "GET PUT POST DELETE", does: "account cloud: memory, chats, schedules, connectors, prefs sync; DELETE wipes account data" },
  { route: "/api/auth/me", methods: "GET", does: "signed-in account, owner/entry mode, release" },
  { route: "/api/auth", methods: "GET POST", does: "Cloudflare sign-in start/logout (identity tap stays with person)" },
  { route: "/api/automation", methods: "GET PUT POST DELETE", does: "24/7 schedules profile read/write (vault auto-resolved from session)" },
  { route: "/api/chatgpt", methods: "GET DELETE", does: "ChatGPT plan status/models; DELETE disconnects" },
  { route: "/api/computer", methods: "GET POST", does: "cloud computer files, snapshots, export, browser read/screenshot/click/type" },
  { route: "/api/connector", methods: "GET POST DELETE", does: "connector status/save/remove, server dispatch/choose tools" },
  { route: "/api/cron", methods: "GET POST", does: "cron internals (refused to model)" },
  { route: "/api/gemini", methods: "GET POST DELETE", does: "Gemini key status, text reply, live token; key paste/delete gated" },
  { route: "/api/mcp", methods: "POST", does: "MCP client call to a connector server" },
  { route: "/api/mcp-server", methods: "GET POST", does: "Starfall as MCP server: OAuth/Bearer only, full platform tools" },
  { route: "/api/oauth", methods: "GET POST", does: "MCP OAuth 2.1 register/authorize/token/revoke" },
  { route: "/api/memory", methods: "GET PUT POST DELETE", does: "encrypted memory vault blob read/write (vault auto-resolved; use memory tools for records)" },
  { route: "/api/push-key", methods: "GET", does: "web-push public key/configured" },
  { route: "/api/upsy", methods: "GET POST DELETE", does: "Upsy status/connect/disconnect" },
];
const READ_ACTIONS = /^(status|list|read|search|test|choose|browser_read|browser_screenshot|export|recall|get|check)$/i;
const SECRET_KEY = /^(key|token|password|secret|authorization|api_?key|access|refresh)$/i;
export function apiCallGate(route: string, method: string, body: unknown): { risk: "read" | "confirm" | "refuse"; why: string } {
  const path = String(route ?? "").split("?")[0];
  if (!path.startsWith("/api/") || path.includes("..") || path.includes("//")) return { risk: "refuse", why: "only Starfall /api routes" };
  if (path.startsWith("/api/cron") || path.includes("/callback")) return { risk: "refuse", why: "internal/identity route" };
  if (!API_CATALOG.some((e) => path === e.route || path.startsWith(e.route + "/"))) return { risk: "refuse", why: "unknown route" };
  const m = String(method ?? "GET").toUpperCase();
  if (body && typeof body === "object") {
    for (const k of Object.keys(body as Record<string, unknown>)) {
      if (SECRET_KEY.test(k)) return { risk: "refuse", why: "secrets are never sent by the model" };
    }
  }
  if (m === "GET" || m === "HEAD") return { risk: "read", why: "read-only" };
  const action = String((body as { action?: unknown } | null)?.action ?? "");
  if (m === "POST" && READ_ACTIONS.test(action)) return { risk: "read", why: "read action" };
  return { risk: "confirm", why: "changes state" };
}

/** Vault routes need mode=github so the server derives the vault from
 * the signed-in session; bare /api/automation|memory got "bad vault". */
export function apiCallUrl(route: string): string {
  const [path, qs] = String(route ?? "").split("?");
  if (path !== "/api/automation" && path !== "/api/memory") return route;
  const q = new URLSearchParams(qs ?? "");
  q.delete("vault"); q.set("mode", "github");
  return `${path}?${q}`;
}
