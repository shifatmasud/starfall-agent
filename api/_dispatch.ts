// Server-side dispatch core — full-server law (Shifat, 2026-12-22
// 09:37 Dhaka: "Full server side. No more client side ok?").
//
// Signed-in Starfall routing, nested discovery, argument planning
// and MCP execution live HERE, on the owner's deployment, tied to
// GitHub OAuth. Background schedules/agents therefore keep working
// with his machine/browser off. The browser is a thin shell only:
// mic, speaker, render, input, cache. Guest demo routing stays
// local and honest; localhost connectors are the one plainly
// isolated exception (a server cannot reach his localhost).
//
// One core, two callers: the 24/7 cron executor and the signed-in
// /api/connector?action=dispatch endpoint. No duplicate router.
import { assessRoute } from "./_tool-router.js";
import { planToolArguments, plainToolError, schemaSummary } from "./_tool-args.js";
import {
  isPhoneIntent, nestedDestructive, parseNestedTools, parseUpsyApps,
  relevantUpsyApps,
} from "./_upsy-apps.js";
import { candidateId } from "./_tool-candidates.js";
import { mapPool } from "./_pool.js";
import type { CloudProfile, CloudServer } from "./_cloud.js";
const UPSY_SERVER_ID = "upsy"; // api/_upsy.ts canonical id

export interface ServerCandidate {
  id: string;
  serverId: string;
  serverName: string;
  tool: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  destructive: boolean;
  scope: string;
  server: CloudServer;
  nested?: { app: string; appName: string; via: string };
}

export type ServerCall = (
  server: CloudServer,
  tool: string,
  args: Record<string, unknown>,
) => Promise<string>;

export interface ServerDispatchResult {
  kind: "done" | "clarify" | "none" | "needs_confirmation" | "error";
  tool?: string;
  serverName?: string;
  result?: string;
  question?: string;
  /** Profile changed (nested cache) — caller persists. */
  changed?: boolean;
}

const RISKY = /\b(send|delete|pay|buy|transfer|post|publish|remove)\b/i;

/** Routable candidates from the stored profile. No secrets, ever. */
export function candidatesFromProfile(profile: CloudProfile): ServerCandidate[] {
  const out: ServerCandidate[] = [];
  for (const server of profile.servers) {
    if (server.paused || !server.url.startsWith("https://")) continue;
    for (const tool of server.tools ?? []) {
      if (!tool.allowed || !server.scopes.includes(tool.scope)) continue;
      if (tool.name === "app_tools" || tool.name === "app_call") continue;
      const candidate: ServerCandidate = {
        id: "",
        serverId: server.id,
        serverName: server.name,
        tool: tool.name,
        description: tool.description ?? "",
        inputSchema: (tool as { inputSchema?: Record<string, unknown> }).inputSchema,
        destructive: tool.scope === "send" || tool.scope === "delete",
        scope: tool.scope,
        server,
      };
      candidate.id = candidateId(candidate);
      out.push(candidate);
    }
  }
  return out;
}

interface NestedCacheTool {
  app: string; appName: string; name: string;
  description: string; inputSchema: Record<string, unknown>;
}

/**
 * Nested Upsy discovery on the server: catalog + relevant apps only,
 * parallel bounded, cached 10 minutes in the profile so background
 * runs do not re-expand 45 apps every schedule.
 */
async function discoverNestedServer(
  profile: CloudProfile,
  call: ServerCall,
  text: string,
  suggestedTool?: string,
): Promise<{ candidates: ServerCandidate[]; changed: boolean }> {
  const upsy = profile.servers.find((s) => s.id === UPSY_SERVER_ID && !s.paused);
  if (!upsy) return { candidates: [], changed: false };
  const cache = (profile as CloudProfile & {
    nestedCache?: { at: number; catalog: string; tools: NestedCacheTool[] };
  }).nestedCache;
  const cacheFresh = Boolean(cache && Date.now() - cache.at < 10 * 60_000);
  let catalogText = cacheFresh ? cache!.catalog : "";
  let tools: NestedCacheTool[] = cacheFresh ? (cache!.tools ?? []) : [];
  let changed = false;
  try {
    if (!catalogText) {
      catalogText = await call(upsy, "app_tools", {});
      changed = true;
    }
    const apps = parseUpsyApps(catalogText);
    const relevant = relevantUpsyApps(apps, text, suggestedTool, 4);
    const missing = relevant.filter(
      (app) => !tools.some((t) => t.app === app.id));
    if (missing.length) {
      const batches = await mapPool(missing, 4, async (app) => {
        try {
          const detailed = await call(upsy, "app_tools", { app: app.id });
          return parseNestedTools(detailed).map((t) => ({
            app: app.id, appName: app.name, name: t.name,
            description: t.description, inputSchema: t.inputSchema,
          }));
        } catch { return [] as NestedCacheTool[]; }
      });
      tools = [...tools, ...batches.flat()].slice(0, 400);
      changed = true;
    }
    if (changed) {
      (profile as CloudProfile & { nestedCache?: unknown }).nestedCache = {
        at: Date.now(), catalog: catalogText.slice(0, 20_000), tools,
      };
    }
    const relevantIds = new Set(relevant.map((a) => a.id));
    const candidates = tools
      .filter((t) => relevantIds.has(t.app))
      .map((t) => {
        const candidate: ServerCandidate = {
          id: "",
          serverId: upsy.id,
          serverName: `Upsy · ${t.appName}`,
          tool: t.name,
          description: t.description,
          inputSchema: t.inputSchema,
          destructive: nestedDestructive(t.name),
          scope: "read",
          server: upsy,
          nested: { app: t.app, appName: t.appName, via: "app_call" },
        };
        candidate.id = candidateId(candidate);
        return candidate;
      });
    return { candidates, changed };
  } catch {
    return { candidates: [], changed };
  }
}

/**
 * Route + plan + execute one intent entirely on the server.
 * Destructive work needs trusted schedule or explicit confirmation;
 * ambiguous routes clarify; conversation routes to no tool.
 */
async function routeServerCandidate(
  profile: CloudProfile,
  text: string,
  call: ServerCall,
  suggestedTool?: string,
): Promise<{
  route: ReturnType<typeof assessRoute<ServerCandidate>>;
  changed: boolean;
}> {
  const known = candidatesFromProfile(profile);
  let route = assessRoute(known, text, suggestedTool);
  const nestedSignal = isPhoneIntent(text, suggestedTool)
    || /\b(upsy|github|gmail|slack|telegram|linkedin|notion|vercel|supabase|neon|google drive|google calendar|custom tool|connected app)\b/i
      .test(text)
    || Boolean(suggestedTool
      && !known.some((c) => c.tool === suggestedTool || c.id === suggestedTool));
  let changed = false;
  if (route.kind !== "clear" || nestedSignal) {
    const discovered = await discoverNestedServer(profile, call, text, suggestedTool);
    changed = discovered.changed;
    if (discovered.candidates.length) {
      route = assessRoute([...known, ...discovered.candidates], text, suggestedTool);
    }
  }
  return { route, changed };
}

/** Choose-only lane for Live propose_action: server routes, Live types args. */
export async function chooseServerTool(
  profile: CloudProfile,
  text: string,
  opts: { call: ServerCall; suggestedTool?: string },
): Promise<{
  kind: "chosen" | "clarify" | "none";
  id?: string; tool?: string; serverName?: string;
  schema?: string; destructive?: boolean; question?: string;
  changed?: boolean;
}> {
  const { route, changed } = await routeServerCandidate(
    profile, text, opts.call, opts.suggestedTool);
  if (route.kind === "none") return { kind: "none", changed };
  if (route.kind === "ambiguous") {
    const options = route.ranked.filter((x) => x.score >= 9).slice(0, 3)
      .map((x) => `${x.tool.serverName} ${x.tool.tool.replaceAll("_", " ")}`);
    return {
      kind: "clarify", changed,
      question: options.length > 1
        ? `Which one should I use: ${options.join(", ")}?`
        : "Could you tell me a little more about what you would like me to do?",
    };
  }
  const candidate = route.winner.tool;
  return {
    kind: "chosen", id: candidate.id, tool: candidate.tool,
    serverName: candidate.serverName,
    schema: schemaSummary(candidate.inputSchema, candidate.tool),
    destructive: candidate.destructive, changed,
  };
}


export async function routeAndExecuteServer(
  profile: CloudProfile,
  text: string,
  opts: {
    call: ServerCall;
    suggestedTool?: string;
    args?: Record<string, unknown>;
    trusted?: boolean;
    confirmed?: boolean;
    /** Memory-first context (memories, then thread) read before acting. */
    contextText?: string;
  },
): Promise<ServerDispatchResult> {
  const { route, changed } = await routeServerCandidate(
    profile, text, opts.call, opts.suggestedTool);
  if (route.kind === "none") return { kind: "none", changed };
  if (route.kind === "ambiguous") {
    const options = route.ranked.filter((x) => x.score >= 9).slice(0, 3)
      .map((x) => `${x.tool.serverName} ${x.tool.tool.replaceAll("_", " ")}`);
    return {
      kind: "clarify",
      question: options.length > 1
        ? `Which one should I use: ${options.join(", ")}?`
        : "Could you tell me a little more about what you would like me to do?",
      changed,
    };
  }
  const candidate = route.winner.tool;
  const plan = planToolArguments({
    tool: candidate.tool,
    description: candidate.description,
    inputSchema: candidate.inputSchema,
    // Memory-first: context read before the current request; routing
    // above stays on the request alone so memories never hijack it.
    intent: opts.contextText ? `${opts.contextText}\n\nCurrent request: ${text}` : text,
    provided: opts.args ?? {},
  });
  if (!plan.ok) {
    return {
      kind: "clarify",
      question: plan.question ?? "I need one more detail before I can do that.",
      tool: candidate.tool, serverName: candidate.serverName, changed,
    };
  }
  const destructive = candidate.destructive || RISKY.test(text);
  if (destructive && !opts.trusted && !opts.confirmed) {
    return {
      kind: "needs_confirmation",
      tool: candidate.tool, serverName: candidate.serverName,
      question: `Just to be safe: ${text} — should I go ahead?`,
      changed,
    };
  }
  try {
    const args = candidate.nested
      ? { app: candidate.nested.app, tool: candidate.tool, arguments: plan.args }
      : plan.args;
    const result = await opts.call(
      candidate.server,
      candidate.nested ? "app_call" : candidate.tool,
      args,
    );
    return {
      kind: "done", tool: candidate.tool,
      serverName: candidate.serverName,
      result: String(result).slice(0, 2000), changed,
    };
  } catch (err) {
    return {
      kind: "error", tool: candidate.tool,
      serverName: candidate.serverName,
      question: plainToolError(err).message, changed,
    };
  }
}
