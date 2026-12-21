// Tool dispatcher lane — parallel to voice, ultra cost-efficient.
//
// Contract (Shifat, 2026-12-22): Live 1 native function calling owns
// tool name + typed arguments for declared core tools. Decision 2 only
// helps decide routing/risk/confidence for ambiguous or risky intents
// (its API is choice/noul/score classification — it cannot generate
// arguments or call tools). Obvious safe calls skip Decision 2
// entirely: no serial bottleneck, no wasted tokens. Every lane passes
// the deterministic argument planner (src/tool-args.ts) and the
// executor's permission/spoken-yes gate before MCP runs. Progress and
// bounded results stream back for Live to speak briefly.
import { decide, type DecideResponse } from "./gemini.ts";
import type { ToolCandidate } from "./gemini.ts";
import { APP_TOOL_DESCRIPTIONS } from "./app-tools.ts";
import {
  compactToolResult, plainToolError, planToolArguments,
  type ToolArgPlan,
} from "./tool-args.ts";
import { retrieveTools, scoreToolCard } from "./tool-index.ts";
import { schemaSummary } from "./tool-args.ts";
import {
  findPhoneApp, isPhoneIntent, nestedDestructive, parseNestedTools, parseUpsyApps,
} from "./upsy-apps.ts";

export interface DispatchIntent {
  /** Person's words / action text. */
  text: string;
  /** Optional tool name Live suggests; Decision 2 still decides. */
  suggestedTool?: string;
  args?: Record<string, unknown>;
  kind?: string;
  source: "live" | "typed" | "demo" | "schedule" | "event";
  heardAt: number;
}

export interface DispatchCandidate extends ToolCandidate {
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
  /** May be async: a saved key still loading from the vault must be
   *  awaited, never read as "no key" (that made Live ask for the key). */
  apiKey: () => string | undefined | Promise<string | undefined>;
  candidates: () => DispatchCandidate[];
  contextText: (intentText?: string) => string;
  executeTool: (c: DispatchCandidate, args: Record<string, unknown>, why: string) =>
    Promise<Record<string, unknown>>;
  executeInternal: (action: string, intent: DispatchIntent) =>
    Promise<Record<string, unknown>>;
  onEvent: (e: DispatchEvent) => void;
  onCycles: () => void;
}

// Full PWA catalog: memory/schedules + every settings/connector/account
// control, so the LLM operates Starfall itself on demand (src/app-tools.ts).
const INTERNAL: Record<string, string> = APP_TOOL_DESCRIPTIONS;

const CORE_INTERNAL = [
  "internal_confirm", "internal_cancel", "ask_confirm", "wait", "do_nothing",
];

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

/** Obvious safe call: exact tool named by Live, planner-valid, not
 *  destructive, and the words clearly match the tool's job. */
function isObviousSafe(
  intent: DispatchIntent,
  candidate: DispatchCandidate,
  plan: ToolArgPlan,
): boolean {
  if (candidate.destructive || !plan.ok) return false;
  if (intent.suggestedTool !== candidate.tool) return false;
  const t = intent.text.toLowerCase();
  if (candidate.tool === "browser_navigate") {
    return /\b(search|open|go to|visit|google|look up)\b/.test(t);
  }
  const toolWords = candidate.tool.split("_").filter((w) => w.length > 2);
  return toolWords.some((w) => t.includes(w))
    || /\b(search|find|list|show|read|check|open)\b/.test(t);
}

export class Dispatcher {
  private generation = 0;
  private writeChains = new Map<string, Promise<unknown>>();
  private queued: DispatchIntent[] = [];
  private nestedCache = new Map<string, { at: number; tools: DispatchCandidate[] }>();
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

  /** One Decision 2 attempt over a ranked shortlist (cap = total candidates). */
  private async decideOnce(
    intent: DispatchIntent,
    apiKey: string | undefined,
    cap: number,
    extra: DispatchCandidate[] = [],
  ): Promise<{ verdict: DecideResponse; byId: Map<string, DispatchCandidate> }> {
    const allTools = [...extra, ...this.deps.candidates()];
    // Local compact index retrieval (zero model tokens): Decision 2
    // sees only the relevant candidate cards, never all schemas.
    const toolBudget = Math.max(4, Math.floor((cap - CORE_INTERNAL.length) * 0.6));
    const retrieved = retrieveTools(
      allTools, intent.text, toolBudget, intent.suggestedTool);
    const rankedInternal = Object.entries(INTERNAL)
      .filter(([id]) => !CORE_INTERNAL.includes(id))
      .map(([id, desc], i) => ({
        id, desc, i,
        score: scoreToolCard({
          tool: {
            serverId: "starfall", serverName: "Starfall", tool: id,
            description: desc, inputSchema: internalSchema(id),
          },
          card: desc,
          haystack: `${id} ${desc}`.toLowerCase(),
        }, intent.text, intent.suggestedTool),
      }))
      .sort((a, b) => b.score - a.score || a.i - b.i);
    const descriptions: Record<string, string> = {};
    for (const id of CORE_INTERNAL) descriptions[id] = INTERNAL[id];
    const internalBudget = Math.max(0, cap - CORE_INTERNAL.length - retrieved.length);
    for (const { id, desc } of rankedInternal.slice(0, internalBudget)) {
      descriptions[id] = desc.slice(0, 140);
    }
    const byId = new Map<string, DispatchCandidate>();
    retrieved.forEach(({ tool: c, card }, i) => {
      const id = `tool_${i}`;
      byId.set(id, c);
      descriptions[id] = card;
    });
    const verdict = await decide({
      candidates: Object.keys(descriptions),
      candidateDescriptions: descriptions,
      // Compact context only: candidate descriptions already carry the
      // catalog + argument contracts; repeating them wastes tokens.
      contextText: this.deps.contextText(intent.text).slice(0, 1200) +
        (intent.suggestedTool ? `\nLive suggested tool: ${intent.suggestedTool} (advice only).` : ""),
      state: {
        gazeTarget: null, gazePoint: { x: 0.5, y: 0.5 }, dwellMs: 0, blink: "none",
        mouth: { open: 0, smile: 0, speaking: false },
        voice: { transcript: intent.text, isFinal: true, msSinceSpeechEnd: 0 },
        screen: { openApp: "starfall-dispatcher", scrollMode: false, recentActions: [] },
        trigger: `dispatch_${intent.source}`,
      },
    }, apiKey);
    this.deps.onCycles();
    return { verdict, byId };
  }

  /** Expand Upsy nested phone tools (app_tools/app_call) into candidates.
   *  Shifat's phone is connected inside Upsy as "My phone"; without this
   *  Decision 2 only ever sees app_tools/app_call and cannot pick phone_*. */
  private async expandNestedPhone(intent: DispatchIntent): Promise<DispatchCandidate[]> {
    if (!isPhoneIntent(intent.text, intent.suggestedTool)) return [];
    const all = this.deps.candidates();
    const appTools = all.find((c) => c.tool === "app_tools");
    const appCall = all.find((c) => c.tool === "app_call" && c.serverId === appTools?.serverId);
    if (!appTools || !appCall) return [];
    const cached = this.nestedCache.get(appTools.serverId);
    if (cached && Date.now() - cached.at < 5 * 60_000) return cached.tools;
    try {
      const listed = await this.deps.executeTool(appTools, {}, intent.text);
      const phone = findPhoneApp(parseUpsyApps(String(listed.result ?? "")));
      if (!phone) return [];
      const detailed = await this.deps.executeTool(appTools, { app: phone.id }, intent.text);
      const tools = parseNestedTools(String(detailed.result ?? "")).map((t) => ({
        serverId: appTools.serverId,
        serverName: `${appTools.serverName} · ${phone.name}`,
        tool: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
        destructive: nestedDestructive(t.name),
        nested: { app: phone.id, appName: phone.name, via: "app_call" },
      }));
      if (tools.length) this.nestedCache.set(appTools.serverId, { at: Date.now(), tools });
      return tools;
    } catch { return []; }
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

  /**
   * Live 1 native function call: Live owns tool name + typed args.
   * Obvious safe calls execute immediately (Decision 2 skipped);
   * destructive calls still park for spoken yes in the executor, with
   * Decision 2 advice running async only where risk warrants it.
   * Returns a bounded result for Live's toolResponse.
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
      return compactToolResult(await this.executeInternalPlanned(intent, name, gen));
    }
    const candidates = this.deps.candidates();
    const candidate = candidates.find((c) => c.tool === name)
      ?? candidates.find((c) =>
        `${c.serverId}__${c.tool}`.replace(/[^a-zA-Z0-9_]/g, "_") === name);
    if (!candidate) {
      const message = "That tool is not connected anymore. Nothing ran.";
      this.emit(intent, "blocked", message, message);
      return { status: "blocked", result: message };
    }
    intent.suggestedTool = candidate.tool;
    if (candidate.destructive) {
      // Advice async, never a serial bottleneck; spoken-yes gate in
      // the executor is the hard stop either way.
      void Promise.resolve(this.deps.apiKey())
        .then((key) => this.decideOnce(intent, key, 16))
        .then(({ verdict }) => {
          if (gen === this.generation) {
            this.emit(intent, "decided",
              `Decision 2 advice: ${verdict.action} (confidence ${verdict.confidence.toFixed(2)}, safe ${verdict.safeToProceed.toFixed(2)}).`);
          }
        })
        .catch(() => undefined);
    }
    const result = await this.executeCandidate(intent, candidate, gen);
    if (result.needs_clarification) {
      return { status: "needs_detail", question: result.question };
    }
    return compactToolResult(result);
  }

  /**
   * Exact Starfall sequence, step 2: Decision 2 chooses the tool from
   * the cloud-index shortlist (compact cards only). It does NOT execute
   * and cannot generate arguments. The chosen schema is returned so it
   * can be injected to Live, which then emits execute_chosen with typed
   * arguments. Obvious safe named tools skip Decision 2 (cost).
   */
  async chooseTool(intent: DispatchIntent): Promise<{
    tool: string;
    serverName: string;
    schema: string;
    destructive: boolean;
    decisionUsed: boolean;
    confidence?: number;
  } | { clarify: string }> {
    const candidates = this.deps.candidates();
    if (intent.suggestedTool) {
      const candidate = candidates.find((c) => c.tool === intent.suggestedTool);
      if (candidate && !candidate.destructive) {
        const plan = planToolArguments({
          tool: candidate.tool, description: candidate.description,
          inputSchema: candidate.inputSchema, intent: intent.text,
          provided: intent.args ?? {},
        });
        if (isObviousSafe(intent, candidate, plan)) {
          return {
            tool: candidate.tool, serverName: candidate.serverName,
            schema: schemaSummary(candidate.inputSchema, candidate.tool),
            destructive: false, decisionUsed: false,
          };
        }
      }
      if (isInternalAction(intent.suggestedTool)) {
        return {
          tool: intent.suggestedTool, serverName: "Starfall",
          schema: schemaSummary(internalSchema(intent.suggestedTool), intent.suggestedTool),
          destructive: false, decisionUsed: false,
        };
      }
    }
    const apiKey = await this.deps.apiKey();
    const nested = await this.expandNestedPhone(intent);
    const { verdict, byId } = await this.decideOnce(intent, apiKey, 32, nested);
    if (verdict.source !== "gemini-decision-2" && intent.source !== "demo") {
      return { clarify: "I could not decide that safely just now. Could you say it a little more clearly?" };
    }
    const action = verdict.action;
    if (action === "internal_clarify" || action === "internal_none" || verdict.intentNow < 0.35) {
      return { clarify: "Could you tell me a little more about what you would like me to do?" };
    }
    const candidate = byId.get(action);
    if (candidate) {
      return {
        tool: candidate.tool, serverName: candidate.serverName,
        schema: schemaSummary(candidate.inputSchema, candidate.tool),
        destructive: candidate.destructive, decisionUsed: true,
        confidence: verdict.confidence,
      };
    }
    if (isInternalAction(action)) {
      return {
        tool: action, serverName: "Starfall",
        schema: schemaSummary(internalSchema(action), action),
        destructive: false, decisionUsed: true, confidence: verdict.confidence,
      };
    }
    return { clarify: "Could you tell me a little more about what you would like me to do?" };
  }

  async run(intent: DispatchIntent): Promise<Record<string, unknown>> {
    const gen = this.generation;
    this.emit(intent, "heard", `Heard: “${intent.text}”`);
    // Deterministic fast path: obvious safe intent with a named tool
    // and planner-valid arguments skips Decision 2 entirely (tokens,
    // latency, free-tier quota). Ambiguous/risky intents still get
    // Decision 2 routing/risk advice below.
    if (intent.suggestedTool && intent.source !== "demo") {
      const candidate = this.deps.candidates()
        .find((c) => c.tool === intent.suggestedTool);
      if (candidate) {
        const plan = planToolArguments({
          tool: candidate.tool,
          description: candidate.description,
          inputSchema: candidate.inputSchema,
          intent: intent.text,
          provided: intent.args ?? {},
        });
        if (isObviousSafe(intent, candidate, plan)) {
          this.emit(intent, "decided",
            `Obvious safe call: ${candidate.tool.replaceAll("_", " ")} (Decision 2 skipped).`);
          return this.executeCandidate(intent, candidate, gen);
        }
      }
      const safeInternal = [
        "internal_navigate", "internal_status", "internal_help",
        "internal_theme", "internal_sounds", "internal_name",
        "internal_voice", "internal_thinking", "internal_connectors_list",
        "internal_account_status", "internal_key_status", "internal_activity",
        "browser_open", "browser_read", "computer_list_files",
      ];
      if (safeInternal.includes(intent.suggestedTool)) {
        return this.executeInternalPlanned(intent, intent.suggestedTool, gen);
      }
    }
    const apiKey = await this.deps.apiKey();
    const nested = await this.expandNestedPhone(intent);
    if (nested.length) {
      this.emit(intent, "waiting",
        `Found ${nested.length} phone tools inside Upsy — deciding in parallel.`);
    }
    let { verdict, byId } = await this.decideOnce(intent, apiKey, 32, nested);
    // A key exists but the Decisions call failed: retry smaller, then
    // minimal. Deterministic failures (403 access, 404 model, 429 quota)
    // skip retries — repeating them only delays the plain answer/rescue.
    // Never blame the key.
    const deterministic = [403, 404, 429].includes(verdict.failure?.status ?? 0);
    if (verdict.source !== "gemini-decision-2" && verdict.failure?.kind === "api"
      && intent.source !== "demo" && !deterministic) {
      this.emit(intent, "waiting",
        `Decision 2 call failed (${verdict.failure.message}); retrying with a smaller shortlist.`);
      ({ verdict, byId } = await this.decideOnce(intent, apiKey, 16, nested));
      if (verdict.source !== "gemini-decision-2" && verdict.failure?.kind === "api"
        && ![403, 404, 429].includes(verdict.failure.status ?? 0)) {
        ({ verdict, byId } = await this.decideOnce(intent, apiKey, 8, nested));
      }
    }
    if (gen !== this.generation) {
      this.emit(intent, "cancelled", "Action was stopped before finishing.");
      return { cancelled: true };
    }
    const action = verdict.action;
    const plannedLabel = byId.get(action)?.tool.replaceAll("_", " ")
      ?? action.replace(/^internal_/, "").replaceAll("_", " ");

    // Decision 2 unavailable: never guess-execute. Demo is the labelled
    // exception (local matcher, safe only). Only a genuinely missing key
    // may ask for one; an API failure is said plainly as a brain problem.
    if (verdict.source !== "gemini-decision-2" && intent.source !== "demo") {
      if (verdict.failure?.kind === "no-key") {
        this.queued.push(intent);
        this.emit(intent, "queued",
          "Needs your AI key to decide safely — nothing ran yet.",
          "I heard you, but I need your AI key to decide safely, so I did not run anything yet.");
        return { queued: true };
      }
      // Read-only rescue (screenshot 2026-12-21 21:42): a vague phone
      // request ("use Upsy and use my phone") must not dead-end when
      // the Decisions API is unreachable. phone_status only — never a
      // guessed tap/type/send. Destructive verbs get no rescue.
      const statusTool = nested.find((c) => c.tool === "phone_status" && !c.destructive);
      const riskyVerb = /\b(send|reply|type|delete|remove|pay|buy|post|submit|tap|click|swipe|open|call|message)\b/i
        .test(intent.text);
      if (statusTool && !riskyVerb && gen === this.generation) {
        this.emit(intent, "tool_started",
          `Decision 2 failed (${verdict.failure?.message ?? "unknown"}); checking phone status read-only via Upsy.`,
          "My decision brain is unreachable, so I checked your phone read-only through Upsy.");
        const result = await this.deps.executeTool(statusTool,
          { app: statusTool.nested!.app, tool: "phone_status", arguments: {} }, intent.text);
        if (gen !== this.generation) return { cancelled: true };
        const summary = String(result.result ?? result.error ?? "Phone answered.").slice(0, 300);
        this.emit(intent, result.error ? "blocked" : "done",
          `Phone status via Upsy: ${summary} (Decision 2 error: ${verdict.failure?.message ?? "unknown"})`,
          result.error
            ? (/paused/i.test(summary)
              ? "Phone control is paused on your phone. Unpause it there, then tell me again."
              : "I could not reach your phone either. Nothing was changed.")
            : "Your phone is connected through Upsy. Tell me what to do on it.");
        return result.error ? { error: String(result.error) } : { result: summary, rescued: true };
      }
      const quota = verdict.failure?.status === 429;
      this.emit(intent, "blocked",
        `Decision 2 failed (${verdict.failure?.message ?? "unknown"}) — nothing ran. Your AI key is saved; this is not a key problem.`,
        quota
          ? "My decision brain hit its free limit for now, so nothing ran yet. Please try again in a little while."
          : "I heard you, but my decision brain hit a problem, so nothing ran yet. Please say it once more.");
      return { error: "decision-2-failed" };
    }
    this.emit(intent, "decided",
      `Decision 2 advice: ${plannedLabel} (confidence ${verdict.confidence.toFixed(2)}, safe ${verdict.safeToProceed.toFixed(2)}).`);
    if (action === "do_nothing" || action === "wait") {
      this.emit(intent, "waiting", action === "wait" ? "Waiting for more details." : "No action needed.",
        action === "wait" ? "Tell me a little more and I will do it." : undefined);
      return { waiting: true };
    }
    if (action === "ask_confirm") {
      this.emit(intent, "needs_confirm", "Waiting for your yes before acting.",
        `Just to be safe: ${intent.text} — should I go ahead?`);
      return { needs_confirmation: true };
    }
    if (isInternalAction(action)) {
      return this.executeInternalPlanned(intent, action, gen);
    }
    const candidate = byId.get(action);
    if (!candidate) {
      this.emit(intent, "blocked", "No matching connector found — nothing ran.",
        "I could not match that to a connector yet. Connect one in Settings and try again.");
      return { error: "no candidate" };
    }
    return this.executeCandidate(intent, candidate, gen);
  }
}
