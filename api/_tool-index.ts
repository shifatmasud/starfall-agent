// Canonical shared module lives under api/ so the Worker packages it with
// serverless functions; src/tool-index.ts is only a re-export (no drift).
// Local compact tool index — ultra cost-efficient retrieval.
//
// Live + this deterministic index own tool discovery/routing/calling
// (Shifat, 2026-12-22). Decision 2 may be used elsewhere, never for
// tool discovery/routing/calling. Index every tool as a compact card,
// rank locally at zero model tokens, inject only the chosen schema to
// Live, and clarify instead of guessing when ranking is ambiguous.
import { schemaSummary } from "./_tool-args.js";
import { candidateId, type NestedToolRef } from "./_tool-candidates.js";

export interface IndexedTool {
  id?: string;
  serverId: string;
  serverName: string;
  tool: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  destructive?: boolean;
  nested?: NestedToolRef;
}

export interface ToolCard<T extends IndexedTool = IndexedTool> {
  tool: T;
  /** Compact one-line local index card. */
  card: string;
  /** Local search text; never sent to a model. */
  haystack: string;
}

const SYNONYMS: Record<string, string[]> = {
  search: ["browser", "navigate", "google", "find", "look"],
  google: ["browser", "navigate", "search"],
  open: ["browser", "navigate", "read"],
  website: ["browser", "navigate"],
  page: ["browser", "navigate", "snapshot", "read"],
  files: ["files", "drive", "search", "list"],
  email: ["gmail", "threads", "message", "search"],
  mail: ["gmail", "threads", "message"],
  calendar: ["calendar", "events", "schedule"],
  phone: ["phone", "android", "tap", "click", "screen"],
  computer: ["computer", "files", "run", "command"],
  message: ["send", "slack", "telegram", "gmail"],
  tap: ["click", "press", "phone"],
  click: ["tap", "press"],
  issue: ["github", "create"],
  repo: ["github", "repository"],
  repository: ["github", "repo"],
  cloud: ["browser", "computer"],
  custom: ["connector", "mcp"],
};

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
}

export function buildToolIndex<T extends IndexedTool>(tools: T[]): ToolCard<T>[] {
  return tools.map((tool) => {
    const args = schemaSummary(tool.inputSchema, tool.tool);
    const card =
      `[${tool.serverName}] ${tool.tool} — ` +
      `${(tool.description || tool.tool).slice(0, 110)}; ${args}` +
      (tool.destructive ? " (destructive: needs confirm)" : "");
    return {
      tool,
      card,
      haystack: `${tool.serverName} ${tool.tool} ${tool.description ?? ""} ${args}`
        .toLowerCase(),
    };
  });
}

export function scoreToolCard(
  card: ToolCard,
  intent: string,
  suggestedTool?: string,
): number {
  const intentWords = new Set(words(intent));
  const expanded = new Set(intentWords);
  for (const w of intentWords) {
    for (const synonym of SYNONYMS[w] ?? []) expanded.add(synonym);
  }
  let score = 0;
  if (suggestedTool && (card.tool.tool === suggestedTool
    || candidateId(card.tool) === suggestedTool)) score += 100;
  if (intent.toLowerCase().includes(card.tool.tool.replaceAll("_", " "))) score += 20;
  for (const w of card.tool.tool.split("_")) {
    if (w.length > 2 && expanded.has(w)) score += 6;
  }
  for (const w of expanded) {
    if (card.haystack.includes(w)) score += intentWords.has(w) ? 2 : 1;
  }
  // Argument-name match is a strong executability signal: a tool whose
  // required url/query the person clearly supplied should win.
  const args = schemaSummary(card.tool.inputSchema, card.tool.tool).toLowerCase();
  if (args.includes("url") && /\b(https?:|www\.|[a-z0-9-]+\.(com|org|net|io|ai|dev|app))\b/.test(intent.toLowerCase())) {
    score += 8;
  }
  if (args.includes("query") && /\b(search|find|look up)\b/i.test(intent)) score += 4;
  return score;
}

/** Retrieve only the relevant candidate cards, best first. */
export function retrieveToolsWithScores<T extends IndexedTool>(
  tools: T[],
  intent: string,
  limit: number,
  suggestedTool?: string,
): { card: ToolCard<T>; score: number }[] {
  return buildToolIndex(tools)
    .map((card, i) => ({ card, i, score: scoreToolCard(card, intent, suggestedTool) }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, Math.max(0, limit))
    .map(({ card, score }) => ({ card, score }));
}

export function retrieveTools<T extends IndexedTool>(
  tools: T[],
  intent: string,
  limit: number,
  suggestedTool?: string,
): ToolCard<T>[] {
  return retrieveToolsWithScores(tools, intent, limit, suggestedTool)
    .map((x) => x.card);
}

/** Rough token estimate (chars/4), labelled as an estimate. */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

export interface CloudToolIndexCard {
  /** Stable routing identity: server + nested app + tool. */
  id: string;
  serverId: string;
  serverName: string;
  tool: string;
  app?: string;
  appName?: string;
  description: string;
  /** Compact argument contract, e.g. "args: url:string (required)". */
  args: string;
  destructive: boolean;
}

const stripUnsafe = (value: string) => value
  .replace(/https?:\/\/\S+|\b[a-z0-9-]+\.(?:ts\.net|vercel\.app)\S*/gi, "")
  .replace(/\b(?:token|secret|password|api[_-]?key|authorization)\s*[:=]\s*\S+/gi, "")
  .replace(/\s+/g, " ")
  .trim();

/**
 * Compact metadata for the per-GitHub-account cloud index. No URLs,
 * tokens, private endpoints or full schemas ever leave in the index;
 * the server re-sanitizes with a field whitelist before storing.
 */
export function buildCloudToolIndex<T extends IndexedTool>(
  tools: T[], now = Date.now(),
): { updatedAt: number; cards: CloudToolIndexCard[] } {
  return {
    updatedAt: now,
    cards: tools.slice(0, 400).map((t) => ({
      id: candidateId(t).slice(0, 240),
      serverId: stripUnsafe(t.serverId).slice(0, 80),
      serverName: stripUnsafe(t.serverName).slice(0, 80),
      tool: t.tool.slice(0, 120),
      ...(t.nested ? {
        app: t.nested.app.slice(0, 80),
        appName: stripUnsafe(t.nested.appName).slice(0, 80),
      } : {}),
      description: stripUnsafe(t.description ?? "").slice(0, 160),
      args: stripUnsafe(schemaSummary(t.inputSchema, t.tool)).slice(0, 240),
      destructive: Boolean(t.destructive),
    })),
  };
}
