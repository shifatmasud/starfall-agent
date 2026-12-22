// Pure Live tool declarations — no browser imports, unit-testable.
// Live 1 calls tools. Deterministic local router helps choose. Ultra cost
// efficient: propose_action + execute_chosen + at most 12 compact core
// schemas; never all MCP schemas. For long-tail tools, the router picks
// from the cloud-index shortlist, the chosen schema is injected to
// Live, and Live emits execute_chosen with typed arguments.

export interface FunctionDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  behavior: "BLOCKING" | "NON_BLOCKING";
}

/**
 * Long-tail lane: Live proposes intent for tools that are not declared
 * natively (token budget) and for Starfall's own controls. The local
 * router chooses here; the argument planner +
 * executor validate before anything runs. NON_BLOCKING so the voice
 * loop never waits on execution.
 */
export function buildProposeDeclaration(capabilitySummary = ""): FunctionDeclaration[] {
  return [{
    name: "propose_action",
    description:
      "Propose an action that has no declared tool, including every " +
      "connected custom MCP server tool and every Upsy app tool " +
      "(nested apps such as My phone, GitHub, Gmail), or a Starfall app " +
      "control: memory, schedule, setting/theme/sound/name/voice, " +
      "connector/Upsy/account/key/install/notification, navigation, " +
      "setup, status, confirm or cancel. Never say a custom/Upsy app " +
      "tool is unavailable without calling this first; discovery checks " +
      "the live index. Include suggested_tool and args_json when clear." +
      (capabilitySummary ? ` Connected now: ${capabilitySummary}` : ""),
    parameters: {
      type: "OBJECT",
      properties: {
        intent: { type: "STRING", description: "The person's exact words / clear action text." },
        suggested_tool: { type: "STRING", description: "Obvious MCP/internal tool name when clear." },
        args_json: { type: "STRING", description: "JSON object string with only values the person said, e.g. {\"url\":\"https://google.com\"}, {\"section\":\"memory\"}, {\"theme\":\"dark\"}. Never secrets/keys/codes." },
        confirmed: { type: "BOOLEAN", description: "True only after the person said yes to a confirmation question for this exact action." },
        kind: { type: "STRING", description: "Optional memory kind: profile, preference, routine, person, place, episode, correction." },
      },
      required: ["intent"],
    },
    behavior: "NON_BLOCKING",
  }];
}

export interface LiveToolCandidate {
  id?: string;
  serverId: string;
  serverName: string;
  tool: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  destructive?: boolean;
  nested?: { app: string; appName: string; via: string };
}

/**
 * Compact capability awareness for Live: server/app names + counts,
 * never all schemas. This stops Live claiming custom/Upsy app tools
 * are unavailable just because they are behind propose_action.
 */
export function buildCapabilitySummary(candidates: LiveToolCandidate[]): string {
  const groups = new Map<string, number>();
  for (const c of candidates) {
    if (c.tool === "app_tools" || c.tool === "app_call") continue;
    groups.set(c.serverName, (groups.get(c.serverName) ?? 0) + 1);
  }
  const listed = [...groups.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 14)
    .map(([name, count]) => `${name} (${count})`)
    .join(", ");
  const more = groups.size > 14 ? `, +${groups.size - 14} more` : "";
  return (`${listed || "no connector tools yet"}${more}. ` +
    "Use propose_action for custom MCP and Upsy app tools; " +
    "discovery expands nested apps and executes in one step.").slice(0, 700);
}

/** Obvious, frequent, mostly read-only tools Live may call natively.
 *  Everything else stays in the compact catalog behind propose_action,
 *  so Live never carries all MCP schemas (ultra cost-efficient). */
export const LIVE_CORE_TOOLS = [
  "browser_navigate", "browser_snapshot", "files_search", "search_threads",
  "drive_search", "calendar_list_events", "calendar_find_free_time",
  "slack_search_channels", "telegram_search_messages", "memory_read",
  "files_list", "drive_recent",
] as const;

export const LIVE_DECLARATION_LIMIT = 14; // propose + execute_chosen + 12 core

function compactSchema(schema: Record<string, unknown> | undefined): Record<string, unknown> {
  const props = (schema?.properties && typeof schema.properties === "object")
    ? schema.properties as Record<string, Record<string, unknown>> : {};
  const required = Array.isArray(schema?.required)
    ? schema.required.filter((x): x is string => typeof x === "string") : [];
  const names = Object.keys(props).sort((a, b) =>
    Number(required.includes(b)) - Number(required.includes(a))).slice(0, 8);
  const convert = (s: Record<string, unknown>): Record<string, unknown> => {
    const rawType = typeof s.type === "string" ? s.type
      : Array.isArray(s.anyOf) ? "string" : "string";
    const out: Record<string, unknown> = { type: rawType.toUpperCase() };
    if (typeof s.description === "string") out.description = s.description.slice(0, 90);
    if (Array.isArray(s.enum)) out.enum = s.enum.slice(0, 12);
    if (rawType === "array" && s.items && typeof s.items === "object") {
      out.items = convert(s.items as Record<string, unknown>);
    }
    if (rawType === "object" && s.properties && typeof s.properties === "object") {
      const nested = s.properties as Record<string, Record<string, unknown>>;
      out.properties = Object.fromEntries(
        Object.entries(nested).slice(0, 6).map(([k, v]) => [k, convert(v)]));
    }
    return out;
  };
  return {
    type: "OBJECT",
    properties: Object.fromEntries(names.map((name) => [name, convert(props[name] ?? {})])),
    ...(required.filter((name) => names.includes(name)).length
      ? { required: required.filter((name) => names.includes(name)) } : {}),
  };
}

/** Declaration name for a candidate; unique even across connectors. */
export function liveDeclarationName(
  candidate: LiveToolCandidate,
  all: LiveToolCandidate[],
): string {
  const duplicates = all.filter((c) => c.tool === candidate.tool).length > 1;
  const raw = duplicates ? `${candidate.serverId}__${candidate.tool}` : candidate.tool;
  return raw.replace(/[^a-zA-Z0-9_]/g, "_").slice(0, 64);
}

/**
 * Compact native declarations for Live 1: propose_action + at most 12
 * core tools with trimmed schemas. Stable across turns (same order,
 * same text) so provider-side context caching can reuse the prefix.
 */
export function buildLiveDeclarations(
  candidates: LiveToolCandidate[],
  capabilitySummary = buildCapabilitySummary(candidates),
): FunctionDeclaration[] {
  const byTool = new Map<string, LiveToolCandidate>();
  for (const c of candidates) if (!byTool.has(c.tool)) byTool.set(c.tool, c);
  const core = LIVE_CORE_TOOLS
    .map((tool) => byTool.get(tool))
    .filter((c): c is LiveToolCandidate => Boolean(c))
    .slice(0, LIVE_DECLARATION_LIMIT - 2);
  return [
    ...buildProposeDeclaration(capabilitySummary),
    {
      // Router chose the tool and its schema was injected; Live now
      // emits the native call with typed arguments. Executor validates
      // against the full MCP schema before anything runs.
      name: "execute_chosen",
      description:
        "Call the tool the router chose, after its schema is given to you. " +
        "Put exactly the typed argument values the person asked for in arguments.",
      parameters: {
        type: "OBJECT",
        properties: {
          tool: { type: "STRING", description: "Chosen tool id, exactly as given (keeps custom/nested routing identity)." },
          arguments: { type: "OBJECT", description: "Typed arguments matching the injected schema." },
        },
        required: ["tool", "arguments"],
      },
      behavior: "NON_BLOCKING" as const,
    },
    ...core.map((c) => ({
      name: liveDeclarationName(c, candidates),
      description: `[${c.serverName}] ${(c.description || c.tool).slice(0, 140)}`,
      parameters: compactSchema(c.inputSchema),
      behavior: "NON_BLOCKING" as const,
    })),
  ];
}

/** Rough token estimate (chars/4), labelled as an estimate in reports. */
export function estimateDeclarationTokens(declarations: unknown): number {
  return Math.ceil(JSON.stringify(declarations).length / 4);
}

