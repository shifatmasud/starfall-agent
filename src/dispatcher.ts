// Tool dispatcher lane — parallel to voice, ultra cost-efficient.
//
// Contract (Shifat, 2026-12-22): Decision 2 is OUT of tool discovery,
// routing and calling entirely. Live 1 native function calling owns
// declared tools + typed arguments; the deterministic compact router
// (src/tool-router.ts) owns long-tail choice over top-level, nested
// Upsy-app and custom MCP tools plus internal actions. Decision 2 is
// classification only — it cannot discover tools, generate arguments
// or call anything — so it must never gate a working connector.
// Ambiguous routes clarify plainly instead of guessing. Every lane
// passes the argument planner and executor permission/spoken-yes gate.
import type { ToolCandidate } from "./gemini.ts";
import { APP_TOOL_DESCRIPTIONS, parseAppCommand } from "./app-tools.ts";
import {
  compactToolResult, plainToolError, planToolArguments,
} from "./tool-args.ts";
import { assessRoute } from "./tool-router.ts";
import { schemaSummary } from "./tool-args.ts";
import {
  isPhoneIntent, nestedDestructive, parseNestedTools, parseUpsyApps,
  relevantUpsyApps, type UpsyApp,
} from "./upsy-apps.ts";
import {
  candidateId, dedupeCandidates, withCandidateId,
} from "./tool-candidates.ts";

export interface DispatchIntent {
  /** Person's words / action text. */
  text: string;
  /** Optional exact tool name Live suggests; router verifies it exists. */
  suggestedTool?: string;
  args?: Record<string, unknown>;
  kind?: string;
  source: "live" | "typed" | "demo" | "schedule" | "event";
  heardAt: number;
}

export interface DispatchCandidate extends ToolCandidate {
  id?: string;
  destructive: boolean;
  /** Tool lives inside a Upsy app; execution goes via app_call. */
  nested?: { app: string; appName: string; via: string };
}

export type DispatchStage =
  | "heard" | "decided" | "tool_started" | "done" | "queued"
  | "needs_confirm" | "blocked" | "cancelled" | "waiting";

export interface DispatchEvent {
  stage: DispatchStage;
  message: string;
  /** ms since heardAt, for the latency trail in the activity feed. */
  latencyMs: number;
  speak?: string;
}

export interface DispatchDeps {
  candidates: () => DispatchCandidate[];
  executeTool: (c: DispatchCandidate, args: Record<string, unknown>, why: string) =>
    Promise<Record<string, unknown>>;
  executeInternal: (action: string, intent: DispatchIntent) =>
    Promise<Record<string, unknown>>;
  onEvent: (e: DispatchEvent) => void;
  /** Nested Upsy app tools discovered; App refreshes index/Live tools. */
  onDiscovered?: (candidates: DispatchCandidate[], apps: UpsyApp[]) => void;
}

// Full PWA catalog: memory/schedules + every settings/connector/account
// control, so the LLM operates Starfall itself on demand (src/app-tools.ts).
const INTERNAL: Record<string, string> = APP_TOOL_DESCRIPTIONS;

const INTERNAL_REQUIRED: Record<string, string[]> = {
  browser_open: ["url"], browser_screenshot: ["url"],
  browser_click: ["target"], browser_type: ["target", "text"],
  computer_read_file: ["path"], computer_delete: ["path"],
  computer_write_file: ["path", "text"], computer_run: ["command"],
  internal_run_code: ["code"], internal_connector_add: ["url"],
};

/** Pseudo-schema for a built-in action, from its catalog description. */
function internalSchema(action: string): Record<string, unknown> {
  const desc = INTERNAL[action] ?? "";
  const listed = desc.match(/\(args:\s*([^)]+)\)/)?.[1] ?? "";
  const fields = listed.split(",").map((x) => x.trim().split(/\s+/)[0])
    .filter((x) => /^[a-z_]+$/i.test(x));
  for (const f of INTERNAL_REQUIRED[action] ?? []) {
    if (!fields.includes(f)) fields.push(f);
  }
  const properties: Record<string, unknown> = {};
  for (const f of fields) {
    properties[f] = {
      type: /^(enabled|open|start|paused|allow|allowed)$/.test(f)
        ? "boolean" : "string",
    };
  }
  return {
    type: "object", properties,
    required: INTERNAL_REQUIRED[action] ?? [],
  };
}

function isInternalAction(action: string): boolean {
  return action in INTERNAL
    && !["ask_confirm", "wait", "do_nothing"].includes(action);
}

export class Dispatcher {
  private generation = 0;
  private writeChains = new Map<string, Promise<unknown>>();
  private queued: DispatchIntent[] = [];
  private nestedCache = new Map<string, { at: number; tools: DispatchCandidate[] }>();
  private appCatalogCache = new Map<string, { at: number; apps: UpsyApp[] }>();
  private discoveryInFlight = new Map<string, Promise<DispatchCandidate[]>>();
  private deps: DispatchDeps;

  constructor(deps: DispatchDeps) { this.deps = deps; }

  get queuedCount(): number { return this.queued.length; }

  /** Voice interrupt / stop: cancel queued + ignore in-flight results. */
  cancelAll(reason = "Stopped — nothing else will run."): void {
    this.generation += 1;
    const had = this.queued.length;
    this.queued = [];
    this.deps.onEvent({
      stage: "cancelled", latencyMs: 0,
      message: had ? `Stopped (${had} pending cancelled).` : reason,
      speak: "Okay, stopped.",
    });
  }

  private emit(intent: DispatchIntent, stage: DispatchStage, message: string, speak?: string) {
    this.deps.onEvent({ stage, message, speak, latencyMs: Date.now() - intent.heardAt });
  }

  /** Fire-and-forget from Live: returns instantly, work runs in parallel. */
  dispatch(intent: DispatchIntent): void {
    void this.run(intent).catch((err) => {
      this.emit(intent, "blocked",
        `Something went wrong: ${err instanceof Error ? err.message : "unknown"}`,
        "That hit a problem. Nothing else was touched.");
    });
  }

  /** Top-level + already-discovered nested candidates, stable ids. */
  allCandidates(): DispatchCandidate[] {
    const nested = [...this.nestedCache.values()].flatMap((x) => x.tools);
    return dedupeCandidates([...this.deps.candidates(), ...nested]);
  }

  discoveredCandidates(): DispatchCandidate[] {
    return dedupeCandidates(
      [...this.nestedCache.values()].flatMap((x) => x.tools));
  }

  /**
   * Two-level Upsy discovery: cache the app catalog (45 apps on the
   * real account), expand only relevant apps, cache their tools for
   * 10 minutes. Every nested candidate keeps app identity for app_call.
   */
  async discoverNested(intent: DispatchIntent): Promise<DispatchCandidate[]> {
    const all = this.deps.candidates();
    const appTools = all.find((c) => c.tool === "app_tools");
    const appCall = all.find((c) => c.tool === "app_call" && c.serverId === appTools?.serverId);
    if (!appTools || !appCall) return [];
    const flightKey = `${appTools.serverId}\n${intent.text}\n${intent.suggestedTool ?? ""}`;
    const inFlight = this.discoveryInFlight.get(flightKey);
    if (inFlight) return inFlight;
    const run = (async (): Promise<DispatchCandidate[]> => {
      try {
        let catalog = this.appCatalogCache.get(appTools.serverId);
        if (!catalog || Date.now() - catalog.at > 10 * 60_000) {
          const listed = await this.deps.executeTool(appTools, {}, intent.text);
          const apps = parseUpsyApps(String(listed.result ?? ""));
          if (!apps.length) return this.discoveredCandidates();
          catalog = { at: Date.now(), apps };
          this.appCatalogCache.set(appTools.serverId, catalog);
        }
        const relevant = relevantUpsyApps(
          catalog.apps, intent.text, intent.suggestedTool, 4);
        const cachedTools = this.nestedCache.get(appTools.serverId)?.tools ?? [];
        const missing = relevant.filter((app) =>
          !cachedTools.some((t) => t.nested?.app === app.id));
        if (missing.length) {
          const batches: UpsyApp[][] = [];
          for (let i = 0; i < missing.length; i += 4) batches.push(missing.slice(i, i + 4));
          const discovered: DispatchCandidate[] = [];
          for (const batch of batches) {
            const results = await Promise.all(batch.map(async (app) => {
              try {
                const detailed = await this.deps.executeTool(
                  appTools, { app: app.id }, intent.text);
                return parseNestedTools(String(detailed.result ?? "")).map((t) =>
                  withCandidateId({
                    serverId: appTools.serverId,
                    serverName: `${appTools.serverName} · ${app.name}`,
                    tool: t.name,
                    description: t.description,
                    inputSchema: t.inputSchema,
                    destructive: nestedDestructive(t.name),
                    nested: { app: app.id, appName: app.name, via: "app_call" },
                  }));
              } catch { return []; }
            }));
            discovered.push(...results.flat());
          }
          const merged = dedupeCandidates([...cachedTools, ...discovered]).slice(0, 400);
          this.nestedCache.set(appTools.serverId, { at: Date.now(), tools: merged });
          this.deps.onDiscovered?.(merged, catalog.apps);
        } else if (relevant.length) {
          this.deps.onDiscovered?.(cachedTools, catalog.apps);
        }
        const relevantIds = new Set(relevant.map((a) => a.id));
        return this.discoveredCandidates()
          .filter((t) => t.nested && relevantIds.has(t.nested.app));
      } catch {
        return this.discoveredCandidates();
      }
    })();
    this.discoveryInFlight.set(flightKey, run);
    try { return await run; } finally { this.discoveryInFlight.delete(flightKey); }
  }

  /** Prewarm app catalog + phone tools after Upsy connects / Live starts. */
  async prewarmDiscovery(): Promise<DispatchCandidate[]> {
    return this.discoverNested({
      text: "use Upsy to control my phone", suggestedTool: "phone_status",
      source: "live", heardAt: Date.now(),
    });
  }

  /** Plan + validate + execute one MCP candidate. Never calls the
   *  connector with invalid arguments; clarifies instead. One bounded
   *  repair retry if the connector still rejects the arguments. */
  private async executeCandidate(
    intent: DispatchIntent,
    candidate: DispatchCandidate,
    gen: number,
  ): Promise<Record<string, unknown>> {
    const plan = planToolArguments({
      tool: candidate.tool,
      description: candidate.description,
      inputSchema: candidate.inputSchema,
      intent: intent.text,
      provided: intent.args ?? {},
    });
    if (!plan.ok) {
      const question = plan.question ?? "I need one more detail before I can do that.";
      this.emit(intent, "waiting",
        `Needs one detail for ${candidate.tool.replaceAll("_", " ")}: ${plan.missing.join(", ")}`,
        question);
      return { needs_clarification: true, missing: plan.missing, question };
    }
    const wrap = (args: Record<string, unknown>) => candidate.nested
      ? { app: candidate.nested.app, tool: candidate.tool, arguments: args }
      : args;
    const execute = async (): Promise<Record<string, unknown>> => {
      this.emit(intent, "tool_started",
        `Running ${candidate.tool.replaceAll("_", " ")} on ${candidate.serverName}` +
        (plan.summary ? ` (${plan.summary})` : ""),
        `Working on it — ${candidate.tool.replaceAll("_", " ")}.`);
      let result = await this.deps.executeTool(candidate, wrap(plan.args), intent.text);
      if (gen !== this.generation) {
        this.emit(intent, "cancelled", "Action was stopped before finishing.");
        return { cancelled: true };
      }
      // Bounded repair: connector rejected arguments -> re-derive from
      // intent once and retry. Invalid-args means nothing ran, so this
      // cannot duplicate a completed action.
      if (result.error && !result.needs_confirmation) {
        const classified = plainToolError(result.error);
        const explicit = result.errorKind === "invalid-args";
        if (explicit || classified.kind === "invalid-args") {
          const repaired = planToolArguments({
            tool: candidate.tool,
            description: candidate.description,
            inputSchema: candidate.inputSchema,
            intent: intent.text,
            provided: intent.args ?? {},
            repair: true,
          });
          const changed = JSON.stringify(repaired.args) !== JSON.stringify(plan.args);
          if (repaired.ok && (explicit || changed)) {
            this.emit(intent, "waiting",
              `Repairing ${candidate.tool.replaceAll("_", " ")} arguments and retrying once.`);
            result = await this.deps.executeTool(candidate, wrap(repaired.args), intent.text);
            if (gen !== this.generation) return { cancelled: true };
          }
        }
      }
      if (result.needs_confirmation) {
        this.emit(intent, "needs_confirm",
          `Waiting for your yes: ${candidate.tool.replaceAll("_", " ")} on ${candidate.serverName}`,
          String(result.message ?? "Should I go ahead?").slice(0, 240));
        return result;
      }
      if (result.error) {
        const plain = plainToolError(result.error);
        const alreadyPlain = /^(That|I could not|I did not|That connector|That action)/.test(String(result.error));
        const message = alreadyPlain ? String(result.error) : plain.message;
        this.emit(intent, "blocked",
          `${candidate.tool.replaceAll("_", " ")}: ${message}`, message);
        return { error: message, errorKind: plain.kind };
      }
      const summary = String(result.result ?? "Done.").slice(0, 300);
      this.emit(intent, "done",
        `${candidate.serverName} · ${candidate.tool.replaceAll("_", " ")}: ${summary}`,
        "Done.");
      return { ...result, result: String(result.result ?? "Done.").slice(0, 2000) };
    };
    if (candidate.destructive) {
      const key = candidate.serverId;
      const prior = this.writeChains.get(key) ?? Promise.resolve();
      const next = prior.then(execute, execute);
      this.writeChains.set(key, next.catch(() => undefined));
      return next;
    }
    return execute();
  }

  /** Execute a built-in action with planner-enriched arguments. */
  private async executeInternalPlanned(
    intent: DispatchIntent,
    action: string,
    gen: number,
  ): Promise<Record<string, unknown>> {
    const plan = planToolArguments({
      tool: action,
      description: INTERNAL[action],
      inputSchema: internalSchema(action),
      intent: intent.text,
      provided: intent.args ?? {},
    });
    if (!plan.ok) {
      const question = plan.question ?? "I need one more detail before I can do that.";
      this.emit(intent, "waiting",
        `Needs one detail for ${action.replaceAll("_", " ")}: ${plan.missing.join(", ")}`,
        question);
      return { needs_clarification: true, missing: plan.missing, question };
    }
    const label = action.replace(/^internal_/, "").replaceAll("_", " ");
    this.emit(intent, "tool_started", `Working on: ${label}`);
    const result = await this.deps.executeInternal(action, {
      ...intent,
      args: { ...(intent.args ?? {}), ...plan.args },
    });
    if (gen !== this.generation) return { cancelled: true };
    if (result.error) {
      const plain = plainToolError(result.error);
      const alreadyPlain = /^(That|I could not|I did not|Which|What|Who|When)/.test(String(result.error));
      const message = alreadyPlain ? String(result.error).slice(0, 300) : plain.message;
      this.emit(intent, "blocked", `${label}: ${message}`, message);
      return { error: message, errorKind: plain.kind };
    }
    const msg = String(result.result ?? result.message ?? "Done.").slice(0, 1200);
    this.emit(intent,
      result.needs_confirmation ? "needs_confirm" : "done",
      `${label}: ${msg.slice(0, 300)}`,
      result.needs_confirmation ? msg.slice(0, 240) : msg.slice(0, 300));
    return result;
  }

  private findCandidate(name: string): DispatchCandidate | undefined {
    const candidates = this.allCandidates();
    return candidates.find((c) => candidateId(c) === name)
      ?? candidates.find((c) => c.tool === name)
      ?? candidates.find((c) =>
        `${c.serverId}__${c.tool}`.replace(/[^a-zA-Z0-9_]/g, "_") === name);
  }

  /**
   * Live 1 native function call: Live owns tool name + typed args.
   * Destructive calls park for spoken yes in the executor. No other
   * model sits between Live and the tool.
   */
  async runLiveToolCall(
    name: string,
    args: Record<string, unknown>,
    intentText: string,
  ): Promise<Record<string, unknown>> {
    const gen = this.generation;
    const intent: DispatchIntent = {
      text: intentText || name.replaceAll("_", " "),
      suggestedTool: name,
      args,
      source: "live",
      heardAt: Date.now(),
    };
    this.emit(intent, "heard", `Live called ${name.replaceAll("_", " ")}.`);
    if (isInternalAction(name)) {
      const raw = await this.executeInternalPlanned(intent, name, gen);
      // Outputs ride beside the compact result for chat rendering;
      // App strips them before anything reaches Live (no base64).
      return { ...compactToolResult(raw), ...(raw.outputs ? { outputs: raw.outputs } : {}) };
    }
    let candidate = this.findCandidate(name);
    if (!candidate) {
      await this.discoverNested(intent);
      candidate = this.findCandidate(name);
    }
    if (!candidate) {
      const message = "I checked your connected tools and Upsy apps, and that tool isn't available right now. Nothing ran.";
      this.emit(intent, "blocked", message, message);
      return { status: "blocked", result: message };
    }
    intent.suggestedTool = candidate.tool;
    const result = await this.executeCandidate(intent, candidate, gen);
    if (result.needs_clarification) {
      return { status: "needs_detail", question: result.question };
    }
    return { ...compactToolResult(result),
      ...(result.outputs ? { outputs: result.outputs } : {}) };
  }

  /** Internal actions as routable candidates beside MCP tools. */
  private internalCandidates(): DispatchCandidate[] {
    return Object.entries(INTERNAL)
      .filter(([id]) => !["ask_confirm", "wait", "do_nothing"].includes(id))
      .map(([id, description]) => ({
        id, serverId: "starfall", serverName: "Starfall", tool: id,
        description, inputSchema: internalSchema(id),
        destructive: /forget_everything|account_delete|connector_remove|upsy_disconnect|key_remove|computer_delete|computer_restore|computer_reset/.test(id),
      }));
  }

  /**
   * Deterministic route over every discovered tool. Discovery expands
   * relevant nested Upsy apps first; custom MCP tools are already in
   * deps.candidates(). No model call, no key, no quota in this path.
   */
  private async route(intent: DispatchIntent) {
    const exact = parseAppCommand(intent.text);
    if (exact && !intent.suggestedTool) {
      intent.suggestedTool = exact.action;
      intent.args = { ...exact.args, ...(intent.args ?? {}) };
    }
    const knownCandidates = () => dedupeCandidates([
      ...this.allCandidates().filter((c) => c.tool !== "app_tools" && c.tool !== "app_call"),
      ...this.internalCandidates(),
    ]);
    // Bottleneck destroyed (2026-12-22): discovery used to run in
    // series before EVERY route, so a clear custom/top-level winner
    // waited on Upsy app expansion. Route known tools first; only
    // discover when the route is not clear or the words point inside
    // a Upsy app (phone, named app, unknown suggested tool).
    const known = assessRoute(knownCandidates(), intent.text, intent.suggestedTool);
    const nestedSignal = isPhoneIntent(intent.text, intent.suggestedTool)
      || /\b(upsy|github|gmail|slack|telegram|linkedin|notion|vercel|supabase|neon|google drive|google calendar|custom tool|connected app)\b/i
        .test(intent.text)
      || Boolean(intent.suggestedTool && !this.findCandidate(intent.suggestedTool));
    if (known.kind === "clear" && !nestedSignal) return known;
    await this.discoverNested(intent);
    return assessRoute(knownCandidates(), intent.text, intent.suggestedTool);
  }

  private clarifyFor(ranked: { tool: DispatchCandidate; score: number }[]): string {
    const options = ranked.filter((x) => x.score >= 9).slice(0, 3)
      .map((x) => `${x.tool.serverName} ${x.tool.tool.replaceAll("_", " ")}`);
    return options.length > 1
      ? `Which one should I use: ${options.join(", ")}?`
      : "Could you tell me a little more about what you would like me to do?";
  }

  /**
   * Long-tail lane: deterministic router chooses, chosen schema is
   * injected to Live, Live emits execute_chosen with typed arguments.
   * Ambiguity clarifies; nothing guesses and no Decision call is made.
   */
  async chooseTool(intent: DispatchIntent): Promise<{
    id: string;
    tool: string;
    serverId: string;
    serverName: string;
    schema: string;
    destructive: boolean;
    decisionUsed: boolean;
    confidence?: number;
  } | { clarify: string }> {
    if (intent.suggestedTool && !this.findCandidate(intent.suggestedTool)
      && !isInternalAction(intent.suggestedTool)) {
      await this.discoverNested(intent);
      if (!this.findCandidate(intent.suggestedTool)) {
        return { clarify: `I checked your connected tools and Upsy apps, and ${intent.suggestedTool.replaceAll("_", " ")} isn't available right now. Which app should I use instead?` };
      }
    }
    const route = await this.route(intent);
    if (route.kind !== "clear") return { clarify: this.clarifyFor(route.ranked) };
    const candidate = route.winner.tool;
    return {
      id: candidateId(candidate), tool: candidate.tool,
      serverId: candidate.serverId, serverName: candidate.serverName,
      schema: schemaSummary(candidate.inputSchema, candidate.tool),
      destructive: candidate.destructive, decisionUsed: false,
      confidence: Math.min(0.99, 0.6 + route.margin / 100),
    };
  }

  async run(intent: DispatchIntent): Promise<Record<string, unknown>> {
    const gen = this.generation;
    this.emit(intent, "heard", `Heard: “${intent.text}”`);
    const route = await this.route(intent);
    if (gen !== this.generation) {
      this.emit(intent, "cancelled", "Action was stopped before finishing.");
      return { cancelled: true };
    }
    if (route.kind === "none") {
      this.emit(intent, "waiting", "No tool action needed.");
      return { waiting: true };
    }
    if (route.kind === "ambiguous") {
      const question = this.clarifyFor(route.ranked);
      this.emit(intent, "waiting", "Ambiguous route — asking instead of guessing.", question);
      return { needs_clarification: true, question };
    }
    const candidate = route.winner.tool;
    this.emit(intent, "decided",
      `Routed locally: ${candidate.serverName} · ${candidate.tool.replaceAll("_", " ")} (score ${route.winner.score}, margin ${route.margin}).`);
    if (isInternalAction(candidate.tool) && candidate.serverId === "starfall") {
      return this.executeInternalPlanned(intent, candidate.tool, gen);
    }
    return this.executeCandidate(intent, candidate, gen);
  }
}
