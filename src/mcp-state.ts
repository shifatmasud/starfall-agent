import type { McpServerConfig } from "./mcp";
import type { SyncedConnector } from "./memory";

/**
 * Pure MCP status/state transitions.
 *
 * Connection status is runtime state, while connector config is persisted and
 * synced. Keeping these transitions pure lets mock tests prove that a late
 * hydration, OAuth return, auto-reconnect, or account sync cannot overwrite a
 * newer successful connection with "Not connected".
 */

export function connectorConfigKey(server: Pick<McpServerConfig, "url" | "token" | "headers" | "proxyUrl">): string {
  return JSON.stringify([server.url, server.token, server.headers, server.proxyUrl]);
}

/** "Connected" with no discovered tools is not connected: discovery
 * returned empty (key permissions / stale copy), so it must retest
 * instead of sitting on a green pill with 0 actions forever. */
export function connectedWithoutTools(
  server: Pick<McpServerConfig, "status" | "tools">,
): boolean {
  return server.status === "connected" && server.tools.length === 0;
}

function hasRuntimeConnectionState(server: McpServerConfig): boolean {
  return server.status !== "not-tested" || server.tools.length > 0;
}

function wasEditedBeforeHydration(current: McpServerConfig, loaded: McpServerConfig): boolean {
  return hasRuntimeConnectionState(current)
    || connectorConfigKey(current) !== connectorConfigKey(loaded)
    || current.name !== loaded.name
    || current.paused !== loaded.paused
    || JSON.stringify(current.scopes) !== JSON.stringify(loaded.scopes);
}

/**
 * Merge deferred persisted config into whatever the person already did while
 * the vault was loading. A successful/connecting manual attempt is newer than
 * the persisted snapshot and must survive hydration.
 */
export function mergeLoadedServers(
  current: McpServerConfig[],
  loaded: McpServerConfig[],
): McpServerConfig[] {
  const currentById = new Map(current.map((server) => [server.id, server]));
  const merged = loaded.map((loadedServer) => {
    const live = currentById.get(loadedServer.id);
    if (!live) return loadedServer;
    currentById.delete(loadedServer.id);
    if (!wasEditedBeforeHydration(live, loadedServer)) return loadedServer;
    // If OAuth returned before the saved URL hydrated, keep the fresh token
    // and connecting state, but fill the missing config from persistence.
    return {
      ...loadedServer,
      ...live,
      url: live.url || loadedServer.url,
      token: live.token || loadedServer.token,
      headers: live.headers || loadedServer.headers,
      proxyUrl: live.proxyUrl || loadedServer.proxyUrl,
      tools: live.tools.length ? live.tools : loadedServer.tools,
    };
  });
  // Connectors added (or Upsy joined) before hydration are not in the saved
  // snapshot yet; dropping them was another "connected, then gone" path.
  return [...merged, ...currentById.values()];
}

export function patchServer(
  servers: McpServerConfig[],
  id: string,
  patch: Partial<McpServerConfig>,
): McpServerConfig[] {
  return servers.map((server) => (server.id === id ? { ...server, ...patch } : server));
}

export function isLatestConnectionAttempt(
  attempts: ReadonlyMap<string, number>,
  serverId: string,
  attempt: number,
): boolean {
  return attempts.get(serverId) === attempt;
}

/**
 * Apply an account-synced connector without losing a live connection when the
 * connection identity did not change. A changed identity needs a fresh test;
 * callers should reconnect it immediately instead of showing Not connected.
 */
export function mergeSyncedServer(
  current: McpServerConfig,
  remote: SyncedConnector,
): { server: McpServerConfig; needsReconnect: boolean } {
  const sameConnection = connectorConfigKey(current) === connectorConfigKey(remote);
  const tools = remote.tools?.length
    ? remote.tools.map((tool) => ({
      ...tool,
      allowed: current.tools.find((old) => old.name === tool.name)?.allowed ?? tool.allowed,
    }))
    : current.tools;
  if (sameConnection) {
    // Connected-but-0-tools must rediscover, not be preserved as-is.
    if (connectedWithoutTools(current) && remote.url && !remote.paused) {
      return {
        needsReconnect: true,
        server: {
          ...current, ...remote,
          status: "connecting", tools, note: "Connecting…", route: undefined,
        },
      };
    }
    return {
      needsReconnect: false,
      server: {
        ...current,
        ...remote,
        status: current.status,
        tools: current.status === "connected" && current.tools.length ? current.tools : tools,
        note: current.status === "connected" ? current.note : remote.note,
        route: current.route,
      },
    };
  }
  return {
    needsReconnect: Boolean(remote.url && !remote.paused),
    server: {
      ...current,
      ...remote,
      status: remote.url && !remote.paused ? "connecting" : "not-tested",
      tools,
      note: remote.url && !remote.paused ? "Connecting…" : remote.note,
      route: undefined,
    },
  };
}

/** Insert/update the Upsy MCP server while preserving a live session. */
export function upsertUpsyServer(
  servers: McpServerConfig[],
  candidate: McpServerConfig,
): McpServerConfig[] {
  const existing = servers.find((server) => server.id === candidate.id);
  const next = existing && connectorConfigKey(existing) === connectorConfigKey(candidate)
    ? {
      ...existing,
      ...candidate,
      status: existing.status,
      tools: existing.tools,
      note: existing.note,
      route: existing.route,
      paused: false,
    }
    : { ...candidate, status: "connecting" as const, note: "Connecting…" };
  return [next, ...servers.filter((server) => server.id !== candidate.id)];
}

/** Display label for Upsy: a saved credential must never read "Not connected"
 *  just because Settings mounted before its vault hydration finished. */
export function upsyDisplayStatus(
  credentialSaved: boolean,
  serverStatus: McpServerConfig["status"] | undefined,
): "Connected" | "Connecting…" | "Can't reach" | "Not connected" {
  if (serverStatus === "connected") return "Connected";
  if (serverStatus === "connecting") return "Connecting…";
  if (serverStatus === "unreachable" || serverStatus === "needs-https") return "Can't reach";
  return credentialSaved ? "Connecting…" : "Not connected";
}
