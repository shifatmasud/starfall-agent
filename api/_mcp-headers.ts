// Canonical shared module lives under api/ so the Worker packages it with
// serverless functions; src/mcp-headers.ts is only a re-export (no drift).
// Custom MCP header auth (Shifat, 2026-12-22): any MCP server can
// connect without OAuth — the form prefills `Authorization: Bearer`
// and the person pastes only their key. Arbitrary custom headers are
// supported too, one `Name: value` per line. OAuth stays available
// where a server offers/requires it; this module is the header lane.
//
// Pure + shared by browser, connector proxy and cron executor so the
// three lanes can never drift. Secrets pass through here in memory
// only: never logged, never indexed, never returned by any API.

/** The prefilled header shown in the connector form. */
export const BEARER_HEADER_LABEL = "Authorization: Bearer";

const MAX_HEADERS = 20;
const MAX_HEADER_LINE = 2000;
const HEADER_NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
// Hop-by-hop / framing headers a connector must never set: they break
// the proxy or let a connector impersonate the Starfall server.
const FORBIDDEN = new Set([
  "host", "content-length", "connection", "transfer-encoding",
  "keep-alive", "te", "trailer", "upgrade", "proxy-authorization",
  "proxy-connection", "x-forwarded-for", "x-forwarded-host",
  "x-forwarded-proto", "forwarded",
]);

/** Accept a pasted key or a pasted full `Bearer <key>` value. */
export function stripBearerPrefix(value: string): string {
  return value.trim().replace(/^Bearer\s+/i, "").trim();
}

/**
 * Parse `Name: value` lines. Blank lines and `#` comments are
 * ignored; duplicate names (any case) keep the last value under one
 * entry. Invalid lines are dropped here — validateCustomHeaders is
 * the plain-error gate before saving/connecting.
 */
export function parseCustomHeaders(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const seen = new Map<string, string>();
  for (const raw of (text ?? "").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const i = line.indexOf(":");
    if (i <= 0) continue;
    const name = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim();
    if (!HEADER_NAME_RE.test(name) || !value) continue;
    if (FORBIDDEN.has(name.toLowerCase())) continue;
    const prior = seen.get(name.toLowerCase());
    if (prior && prior !== name) delete out[prior];
    seen.set(name.toLowerCase(), name);
    out[name] = value;
  }
  return out;
}

/** Plain validation error for the form, or null when headers are fine. */
export function validateCustomHeaders(text: string): string | null {
  const lines = (text ?? "").split("\n").map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"));
  if (lines.length > MAX_HEADERS) {
    return `Too many headers — keep it to ${MAX_HEADERS} or fewer.`;
  }
  for (const line of lines) {
    if (line.length > MAX_HEADER_LINE) return "One header is too long.";
    const i = line.indexOf(":");
    if (i <= 0) return "Each header needs the form Name: value, one per line.";
    const name = line.slice(0, i).trim();
    if (!HEADER_NAME_RE.test(name)) return `"${name}" is not a valid header name.`;
    if (FORBIDDEN.has(name.toLowerCase())) {
      return `The ${name} header is not allowed — Starfall sets it safely.`;
    }
    if (!line.slice(i + 1).trim()) return `The ${name} header needs a value.`;
  }
  return null;
}

/**
 * The exact headers sent to a connector: custom headers plus the
 * prefilled Authorization: Bearer from the key field. An explicit
 * Authorization custom header wins over the key field — one truth,
 * never two competing credentials.
 */
export function buildMcpHeaders(
  token: string,
  customHeaders: string,
): Record<string, string> {
  const headers = parseCustomHeaders(customHeaders);
  const hasAuth = Object.keys(headers)
    .some((name) => name.toLowerCase() === "authorization");
  const key = stripBearerPrefix(token ?? "");
  if (key && !hasAuth) headers.Authorization = `Bearer ${key}`;
  return headers;
}
