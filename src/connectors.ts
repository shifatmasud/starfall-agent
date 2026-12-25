// Unified connectors: Upsy + InstaBox free cloud computer + pods are
// the defaults, listed with instructions + links. No other presets.
// Anything else is a custom connector the person adds by link.
// Remote MCP servers only (Shifat, 2026-12-22 09:38 Dhaka: "No need
// local connectors. Only remote mcp servers. No local mcp") — every
// connector is a public HTTPS MCP server reached from Starfall's
// server: OAuth or Authorization: Bearer / custom headers.
//
// Upsy is ONE server-side connector, zero split (Shifat 2026-12-21
// 22:37 Dhaka: "It should be same server. No need extra cloud. No need
// client side."). One Connect tap starts server OAuth (api/upsy.ts);
// the token lives only on Starfall's server, encrypted per account.
// The browser talks to Starfall's own /api/upsy MCP endpoint and never
// holds an Upsy token or API key. The same server grant powers the
// live app and the 24/7 executor, machine on or off. Pods run on
// their device, so they need that machine on.
// Pure module — mock-tested in scripts/test-connectors.mjs.

/** Same-server Upsy MCP endpoint the browser talks to (no token client-side). */
export const UPSY_MCP_URL = "/api/upsy";
/** One Connect tap: server OAuth start (chains Cloudflare sign-in if needed). */
export const UPSY_CONNECT_PATH = "/api/upsy?action=start";
export const UPSY_STATUS_PATH = "/api/upsy?action=status";
export const UPSY_DISCONNECT_PATH = "/api/upsy?action=disconnect";

export interface ConnectorCatalogEntry {
  id: "upsy" | "instabox" | "droidpod" | "winpod" | "browserpod";
  name: string;
  helper: string;
  /** "cloud" = runs with machine off; "device" = needs that machine on. */
  cloud: "cloud" | "device";
  /** Prefilled hosted MCP link when the provider has one. */
  url?: string;
  instructions: string[];
  links: { label: string; url: string }[];
}

export const DEFAULT_CONNECTORS: ConnectorCatalogEntry[] = [
  {
    id: "upsy",
    name: "Upsy",
    helper: "Your apps and memory. Runs in the cloud, even when your machine is off.",
    cloud: "cloud",
    instructions: [
      "Tap Connect Upsy once and sign in — that is all.",
      "Starfall keeps it on the server, so it works everywhere, even when your machine is off.",
      "Your phone, mail, calendar and other Upsy apps work from anywhere.",
    ],
    links: [
      { label: "Upsy", url: "https://upsy.ai" },
      { label: "Upsy API guide", url: "https://upsy.ai/guides/upsy-api" },
    ],
  },
  {
    id: "instabox",
    name: "InstaBox (cloud computer)",
    helper: "Free cloud computer. 1 machine, pauses when idle.",
    cloud: "cloud",
    url: "https://api.instabox.sh/mcp",
    instructions: [
      "Free plan: 1 machine. Create a Full access InstaBox API key (a Restricted key needs machines:read + machines:write + images:read, or it connects with 0 actions), paste it in the Authorization: Bearer field below and tap Connect.",
      "The hosted link is filled for you. Your key is saved encrypted on your server, never shown again.",
      "Honest limit: the machine pauses after 30 minutes idle and wakes when used. It is a cloud hand, not your 24/7 home.",
    ],
    links: [
      { label: "InstaBox MCP guide", url: "https://instabox.sh/docs/mcp.md" },
      { label: "InstaBox", url: "https://instabox.sh" },
    ],
  },
  {
    id: "droidpod",
    name: "DroidPod (phone)",
    helper: "Control your Android phone. Needs the phone on.",
    cloud: "device",
    instructions: [
      "Install DroidPod on your Android phone and turn it on.",
      "Copy its remote connector link (https://…), paste it here, then tap Connect.",
      "Starfall asks before anything risky on your phone.",
    ],
    links: [{ label: "DroidPod on GitHub", url: "https://github.com/shifatmasud/droidpod" }],
  },
  {
    id: "winpod",
    name: "WinPod (computer)",
    helper: "Control your Windows computer. Needs the computer on.",
    cloud: "device",
    instructions: [
      "Install WinPod on your Windows computer and turn it on.",
      "Copy its remote connector link (https://…), paste it here, then tap Connect.",
      "You can pause or revoke it any time, here or in WinPod.",
    ],
    links: [{ label: "WinPod on GitHub", url: "https://github.com/shifatmasud/winpod" }],
  },
  {
    id: "browserpod",
    name: "BrowserPod (browser)",
    helper: "Control your browser. Needs the browser open.",
    cloud: "device",
    instructions: [
      "Install the BrowserPod extension and turn it on.",
      "Copy its remote connector link (https://…), paste it here, then tap Connect.",
      "Starfall asks before sending or deleting anything.",
    ],
    links: [
      { label: "BrowserPod on GitHub", url: "https://github.com/shifatmasud/browserpod" },
      { label: "BrowserPod for Firefox", url: "https://addons.mozilla.org/addon/browserpod/" },
    ],
  },
];

export const POD_PRESETS = DEFAULT_CONNECTORS.slice(1).map((c) => ({
  name: c.name,
  url: c.url ?? "",
  note: c.helper,
}));

/** Legacy preset names from before unification (empty ones are dropped). */
const LEGACY_EMPTY = new Set([
  "Phone", "Computer", "Browser", "Other app",
  "Web automation (builders)", "Files, read-only (builders)",
]);

interface ServerLike {
  id: string; name: string; url: string; note?: string; token?: string;
  headers?: string; serverSide?: boolean; status?: string; tools?: unknown[];
}

/** Which duplicate copy survives: discovered tools and a saved key beat
 * a bare copy — even one whose stale status says "connected" with
 * 0 tools (that copy must never shadow the keyed one). */
function copyScore(s: ServerLike): number {
  return (s.tools?.length ? 8 : 0)
    + (s.token || s.headers || s.serverSide ? 4 : 0)
    + (s.status === "connected" && s.tools?.length ? 2 : 0)
    + (s.url ? 1 : 0);
}

/**
 * One unified list: drop empty legacy presets, ensure each pod preset is
 * listed once, keep customs and anything the person connected.
 * Never deletes a connector that has a link. A legacy client-side Upsy
 * entry is migrated to the same-server endpoint with its token dropped —
 * the server grant is the only Upsy credential now.
 */
export function unifyServers<T extends ServerLike>(
  servers: T[],
  makePreset: (preset: (typeof POD_PRESETS)[number]) => T = (p) =>
    ({ id: `preset-${p.name}`, name: p.name, url: p.url, note: p.note }) as T,
): T[] {
  const migrated = servers.map((s) =>
    s.id === "upsy-mcp" ? { ...s, url: UPSY_MCP_URL, token: "" } : s);
  const filtered = migrated.filter((s) => s.url || !LEGACY_EMPTY.has(s.name));
  // Dedupe (2026-12-25 screenshot: InstaBox 4x): seeded presets get
  // fresh ids each mount and hydration merge appends them, so copies
  // accumulated in the saved list. Catalog presets collapse by name;
  // customs collapse only when name AND link are identical. The
  // connected/keyed copy wins so no credential or session is lost.
  const catalogNames = new Set(DEFAULT_CONNECTORS.map((c) => c.name));
  const byKey = new Map<string, T>();
  for (const s of filtered) {
    const key = catalogNames.has(s.name) ? `catalog:${s.name}` : `custom:${s.name}\n${s.url}`;
    const prev = byKey.get(key);
    if (!prev || copyScore(s) > copyScore(prev)) byKey.set(key, s);
  }
  const kept = [...byKey.values()];
  const names = new Set(kept.map((s) => s.name));
  const missing = POD_PRESETS.filter((p) => !names.has(p.name)).map(makePreset);
  // Pods first (catalog order), then customs in their existing order.
  const podNames = POD_PRESETS.map((p) => p.name);
  const pods = [...kept.filter((s) => podNames.includes(s.name)), ...missing]
    .sort((a, b) => podNames.indexOf(a.name) - podNames.indexOf(b.name));
  const rest = kept.filter((s) => !podNames.includes(s.name));
  return [...pods, ...rest];
}

const LEGACY_TO_CATALOG: Record<string, ConnectorCatalogEntry["id"]> = {
  Phone: "droidpod", Computer: "winpod", Browser: "browserpod",
};

export function catalogForServer(server: { name: string }): ConnectorCatalogEntry | null {
  return DEFAULT_CONNECTORS.find((c) => c.name === server.name)
    ?? DEFAULT_CONNECTORS.find((c) => c.id === LEGACY_TO_CATALOG[server.name])
    ?? null;
}

/** Plain cloud-readiness line for a connector row. */
export function cloudLabel(
  server: { id: string; name: string; url?: string },
): string {
  if (server.id === "upsy-mcp" || server.name === "Upsy") {
    return "Runs in the cloud — even when your machine is off.";
  }
  const catalog = catalogForServer(server);
  if (catalog?.cloud === "device") return "Needs that machine on.";
  return "Runs in the cloud — even when your machine is off.";
}

/**
 * ONE Upsy state: connected on the server, or not. No second step,
 * no client half, no cloud half.
 */
export function upsyState(
  connected: boolean,
): { pill: string; action: "connect" | "none" } {
  return connected
    ? { pill: "Connected", action: "none" }
    : { pill: "Not connected", action: "connect" };
}

/**
 * What may be uploaded to the 24/7 executor from the client. Upsy never:
 * it already lives on the same server, so there is nothing to upload
 * and no client token to leak or expire.
 */
export function isCloudUploadable(server: { id: string; url: string; token?: string }): boolean {
  if (server.id === "upsy-mcp") return false;
  return Boolean(server.url);
}

/** Remote-only law: public HTTPS MCP servers, never localhost/private. */
export function remoteMcpUrlError(raw: string): string | null {
  let url: URL;
  try { url = new URL(raw.trim()); } catch {
    return "That link does not look right. Paste the remote MCP server link (https://…).";
  }
  const host = url.hostname.toLowerCase();
  const privateHost = host === "localhost" || host.endsWith(".local")
    || host.endsWith(".internal") || host.includes(":")
    || /^\d+\.\d+\.\d+\.\d+$/.test(host);
  if (url.protocol !== "https:" || privateHost) {
    return "Remote MCP servers only — use a public https:// link. Local connectors are not supported.";
  }
  if (url.username || url.password) {
    return "Remove the username/password from the link; use the Authorization: Bearer field instead.";
  }
  return null;
}
export const isRemoteMcpUrl = (raw: string) => remoteMcpUrlError(raw) === null;

/** Prefilled hosted preset (InstaBox) needs the person's API key first:
 * auto-reconnect without it would falsely read "Can't reach". */
export function needsKeyBeforeConnect(server: { name: string; url?: string; token?: string; headers?: string; serverSide?: boolean }): boolean {
  const catalog = catalogForServer(server);
  return Boolean(catalog?.url && server.url === catalog.url && !server.token && !server.headers && !server.serverSide);
}

/** Plain next step when initialize succeeds but tools/list is empty:
 * the server answered, so this is almost always key permissions —
 * InstaBox filters its tool list by the key's scopes. Never call
 * that state "Connected". */
export function zeroToolsNote(server: { name: string; url?: string }): string {
  if (catalogForServer(server)?.id === "instabox") {
    return "InstaBox answered, but your key shows 0 actions. "
      + "Make a Full access key (or Restricted with machines:read + "
      + "machines:write + images:read), paste it above, then tap Connect.";
  }
  return "This server answered, but gave 0 actions. Check the key "
    + "permissions for this connector, then tap Connect again.";
}
