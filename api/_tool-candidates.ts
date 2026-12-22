// Canonical shared module lives under api/ so the Worker packages it with
// serverless functions; src/tool-candidates.ts is only a re-export (no drift).
// Stable tool identity + candidate construction.
//
// A tool name alone is not an identity: custom MCP servers can expose
// the same name, and Upsy nested app tools only execute through
// app_call with an app id. Every candidate therefore carries a stable
// id (server + nested app + tool) from discovery -> deterministic router
// -> chosen schema -> Live execute_chosen -> executor. Losing that id
// was the root cause of "custom tool isn't showing up" for phone tools.

export interface NestedToolRef {
  app: string;
  appName: string;
  via: string;
}

export interface ToolCandidateLike {
  id?: string;
  serverId: string;
  serverName: string;
  tool: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  destructive?: boolean;
  nested?: NestedToolRef;
}

const enc = (value: string) => encodeURIComponent(value);

export function candidateId(candidate: ToolCandidateLike): string {
  if (candidate.id) return candidate.id;
  return [
    enc(candidate.serverId),
    enc(candidate.nested?.app ?? "-"),
    enc(candidate.tool),
  ].join("::");
}

export function withCandidateId<T extends ToolCandidateLike>(candidate: T): T {
  return candidate.id ? candidate : { ...candidate, id: candidateId(candidate) };
}

export function dedupeCandidates<T extends ToolCandidateLike>(candidates: T[]): T[] {
  const byId = new Map<string, T>();
  for (const candidate of candidates) {
    const withId = withCandidateId(candidate);
    if (!byId.has(withId.id!)) byId.set(withId.id!, withId);
  }
  return [...byId.values()];
}

interface ServerToolLike {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  scope: string;
  allowed: boolean;
}

interface ServerLike {
  id: string;
  name: string;
  url: string;
  paused: boolean;
  status: string;
  scopes: string[];
  tools: ServerToolLike[];
}

/**
 * Known tools from saved custom/pods/Upsy connectors are candidates
 * even while reconnecting. Status is a connection state, not proof a
 * tool stopped existing; the executor reconnects and fails plainly if
 * the server is truly gone. Empty presets and paused servers stay out.
 */
export function candidatesFromServers<T extends ServerLike>(servers: T[]) {
  return servers
    .filter((s) => Boolean(s.url) && !s.paused && s.status !== "needs-https")
    .flatMap((s) => s.tools
      .filter((t) => t.allowed && s.scopes.includes(t.scope))
      .map((t) => withCandidateId({
        serverId: s.id,
        serverName: s.name,
        tool: t.name,
        description: t.description ?? "",
        inputSchema: t.inputSchema ?? {},
        destructive: t.scope === "delete" || t.scope === "send",
      })));
}
