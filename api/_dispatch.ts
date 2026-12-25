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
import { sanitizeOutputs, type OutputPart } from "./_output.js";
import {
  compactResultText, forgetRoute, learnRoute, lookupRoute,
} from "./_harness.js";
import type { CloudProfile, CloudServer } from "./_cloud.js";
import { isObserveTool, observeHash, screenshotArgs, selectObserveBatch, wantsDetail } from "./_pod-observe.js";
import { fixMojibake } from "./_text.js";
import {
  activeHints, appendExperience, errorClassFromMessage, experienceFromReceipt,
} from "./_experience.js";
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
) => Promise<string | { text: string; outputs?: unknown }>;

export interface ServerDispatchResult {
  kind: "done" | "clarify" | "none" | "needs_confirmation" | "error";
  tool?: string;
  serverName?: string;
  result?: string;
  outputs?: OutputPart[];
  question?: string;
  /** Augment-only caution from past failures in this scope, if any. */
  experienceHint?: string;
  /** Profile changed (nested cache) — caller persists. */
  changed?: boolean;
}

async function callText(
  call: ServerCall, server: CloudServer, tool: string,
  args: Record<string, unknown>,
): Promise<string> {
  const out = await call(server, tool, args);
  return typeof out === "string" ? out : out.text;
}

const RISKY = /\b(send|delete|pay|buy|transfer|post|publish|remove)\b/i;

/** Routable candidates from the stored profile. No secrets, ever. */
export function candidatesFromProfile(profile: CloudProfile): ServerCandidate[] {
  const out: ServerCandidate[] = [];
  for (const server of profile.servers) {
    if (server.paused || !server.url.startsWith("https://")) continue;
    // Self-loop guard: Starfall's own MCP (via Upsy or direct) is
    // never a hand Starfall routes to.
    if (/starfall\.page/i.test(server.url) || /^starfall$/i.test(server.name)) continue;
    for (const tool of server.tools ?? []) {
      if (tool.name.startsWith("starfall_")) continue;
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
  let catalogText = cache && Date.now() - cache.at < 10 * 60_000 ? cache.catalog : "";
  let tools: NestedCacheTool[] = cache?.tools ?? [];
  let changed = false;
  try {
    if (!catalogText) {
      catalogText = fixMojibake(await callText(call, upsy, "app_tools", {}));
      changed = true;
    }
    const apps = parseUpsyApps(catalogText);
    const relevant = relevantUpsyApps(apps, text, suggestedTool, 4);
    const missing = relevant.filter(
      (app) => !tools.some((t) => t.app === app.id));
    if (missing.length) {
      const batches = await mapPool(missing, 4, async (app) => {
        try {
          const detailed = await callText(call, upsy, "app_tools", { app: app.id });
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
      .filter((t) => relevantIds.has(t.app) && !t.name.startsWith("starfall_")
        && !/^starfall$/i.test(t.appName))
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
  candidates: ServerCandidate[];
}> {
  const known = candidatesFromProfile(profile);
  // Learned route (harness pattern): a repeat command that already
  // succeeded skips nested discovery — the slowest decision step.
  // Safety gates after routing are unchanged; stale entries expire
  // in 7 days and are forgotten on execution error.
  const learnedRaw = lookupRoute(profile.routeCache, text);
  const learned = learnedRaw && !learnedRaw.tool.startsWith("starfall_")
    && !/starfall/i.test(learnedRaw.serverName) ? learnedRaw : null;
  if (learned && (!suggestedTool || suggestedTool === learned.tool
    || suggestedTool === learned.id)) {
    const direct = known.find((c) => c.id === learned.id);
    const upsy = profile.servers.find(
      (s) => s.id === UPSY_SERVER_ID && !s.paused);
    const candidate: ServerCandidate | undefined = direct
      ?? (learned.nested && upsy ? {
        id: learned.id,
        serverId: upsy.id,
        serverName: learned.serverName,
        tool: learned.tool,
        description: learned.description ?? "",
        inputSchema: learned.inputSchema,
        destructive: nestedDestructive(learned.tool),
        scope: "read",
        server: upsy,
        nested: learned.nested,
      } : undefined);
    if (candidate) {
      const winner = { tool: candidate, score: 99, card: "" };
      // Learned route must still batch observe siblings: rebuild
      // them from nested cache + known, else batch collapses to 1.
      const cache = (profile as CloudProfile & { nestedCache?: { tools: NestedCacheTool[] } }).nestedCache;
      const sibs: ServerCandidate[] = learned.nested && upsy
        ? (cache?.tools ?? []).filter((t) => t.app === learned.nested!.app && !t.name.startsWith("starfall_")).map((t) => {
            const c: ServerCandidate = { id: "", serverId: upsy.id,
              serverName: `Upsy · ${t.appName}`, tool: t.name,
              description: t.description, inputSchema: t.inputSchema,
              destructive: nestedDestructive(t.name), scope: "read",
              server: upsy, nested: { app: t.app, appName: t.appName, via: "app_call" } };
            c.id = candidateId(c); return c; }) : [];
      return {
        route: { kind: "clear", ranked: [winner], winner, margin: 99 },
        changed: false, candidates: [...known, ...sibs],
      };
    }
  }
  let route = assessRoute(known, text, suggestedTool);
  const nestedSignal = isPhoneIntent(text, suggestedTool)
    || /\b(upsy|github|gmail|slack|telegram|linkedin|notion|vercel|supabase|neon|google drive|google calendar|custom tool|connected app)\b/i
      .test(text)
    || Boolean(suggestedTool
      && !known.some((c) => c.tool === suggestedTool || c.id === suggestedTool));
  let changed = false; let all = known;
  if (route.kind !== "clear" || nestedSignal) {
    const discovered = await discoverNestedServer(profile, call, text, suggestedTool);
    changed = discovered.changed;
    if (discovered.candidates.length) {
      all = [...known, ...discovered.candidates];
      route = assessRoute(all, text, suggestedTool);
    }
  }
  return { route, changed, candidates: all };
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
  // Internal intent, deterministic: "list connectors" is about
  // Starfall's own hands, never a nested app tool. Routing it to
  // candidates clarified among Gmail/Calendar list tools.
  if (/\b(list|show|what|which)\b[^.?!]*\b(connectors|connected apps|hands)\b/i.test(text)
    && !opts.suggestedTool) {
    const lines = profile.servers.map((s) =>
      `${fixMojibake(s.name)} - ${s.paused ? "paused" : s.url ? "connected" : "not connected"} (${(s.tools ?? []).length} tools)`);
    return { kind: "done", tool: "internal_connectors_list", serverName: "Starfall",
      result: lines.length ? lines.join("\n") : "No connectors yet. Connect Upsy or a pod in Settings, then Connectors.",
      changed: false };
  }
  const routed = await routeServerCandidate(
    profile, text, opts.call, opts.suggestedTool);
  const { route } = routed;
  let { changed } = routed;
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
  const experienceScope = candidate.nested
    ? `app:${candidate.nested.app}` : `tool:${candidate.tool}`;
  const experienceHint = activeHints(profile, experienceScope, Date.now())[0]?.action;
  try {
    // Pod observe batch: status+tree+screenshot in parallel, one
    // agent trip instead of three; unchanged hash skips re-vision.
    const batch = isObserveTool(candidate.tool)
      ? selectObserveBatch(candidate, routed.candidates) : [candidate];
    const detail = wantsDetail(text);
    const raws = await Promise.all(batch.map(async (c) => {
      const a = /screenshot|screen/.test(c.tool)
        ? { ...plan.args, ...screenshotArgs(c.inputSchema, detail) } : plan.args;
      try {
        const raw = await opts.call(c.server, c.nested ? "app_call" : c.tool,
          c.nested ? { app: c.nested.app, tool: c.tool, arguments: a } : a);
        return { c, text: typeof raw === "string" ? raw : raw.text,
          outputs: typeof raw === "string" ? [] : sanitizeOutputs(raw.outputs) };
      } catch (e) { return { c, text: "", outputs: [] as OutputPart[], error: plainToolError(e).message,
        rawError: e instanceof Error ? e.message : String(e ?? "") }; }
    }));
    if (raws.every((r) => r.error)) throw new Error(raws[0].rawError ?? raws[0].error);
    const grounded = raws.filter((r) => !/screenshot|screen/.test(r.c.tool))
      .map((r) => r.text).join("\n");
    const hash = observeHash(grounded || raws.map((r) => r.text).join("\n"));
    const prof = profile as CloudProfile & { lastObserveHash?: string };
    const unchanged = !detail && prof.lastObserveHash === hash;
    prof.lastObserveHash = hash;
    const result = (unchanged ? "Screen unchanged since last observe.\n" : "")
      + raws.map((r) => `[${r.c.tool}] ${r.error ?? r.text}`).join("\n");
    const outputs = unchanged ? [] : raws.flatMap((r) => r.outputs);
    // Learn only proven routes: clear winner + successful execution.
    profile.routeCache = learnRoute(profile.routeCache, text, {
      id: candidate.id, tool: candidate.tool,
      serverId: candidate.serverId, serverName: candidate.serverName,
      description: candidate.description,
      inputSchema: candidate.inputSchema,
      ...(candidate.nested ? { nested: candidate.nested } : {}),
    });
    changed = true;
    return {
      kind: "done", tool: candidate.tool,
      serverName: candidate.serverName,
      result: compactResultText(String(result), 2000),
      ...(outputs.length ? { outputs } : {}),
      ...(experienceHint ? { experienceHint } : {}),
      changed,
    };
  } catch (err) {
    // A learned route that fails is forgotten, never retried blindly.
    const before = profile.routeCache?.length ?? 0;
    profile.routeCache = forgetRoute(profile.routeCache, text);
    if ((profile.routeCache?.length ?? 0) !== before) changed = true;
    // Pod-contract receipt -> experience record on the profile vault
    // document (both callers persist it). Redacted: class + scope +
    // candidate id only, never raw intent, args, or screen text.
    // Uncertain failures are recorded, never auto-retried here.
    const now = Date.now();
    const record = experienceFromReceipt({
      ok: false,
      verb: isObserveTool(candidate.tool) ? "pod_observe" : "pod_act",
      jobId: candidate.id, stepsRun: 1,
      errorClass: errorClassFromMessage(err instanceof Error ? err.message : String(err ?? "")),
      retryable: false,
      redaction: { shapes: ["otp", "bd_mobile", "card"], storedRaw: false },
      scope: experienceScope, at: now,
    });
    if (record) { appendExperience(profile, record, now); changed = true; }
    return {
      kind: "error", tool: candidate.tool,
      serverName: candidate.serverName,
      question: plainToolError(err).message,
      ...(experienceHint ? { experienceHint } : {}),
      changed,
    };
  }
}
