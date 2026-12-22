// Canonical shared module lives under api/ so the Worker packages it with
// serverless functions; src/tool-router.ts is only a re-export (no drift).
// Deterministic tool router — the critical path.
//
// Evidence (2026-12-22): Gemini Decision 2 is classification only
// (choice/noul/score, zero output tokens, no function calling, no
// argument generation, no discovery). Putting it in series before
// every long-tail tool made a working connector look unavailable
// whenever the Decisions API, key, quota or shortlist failed, and it
// still could not see nested/custom tools that discovery had not
// supplied. Live 1 already owns native function calling and typed
// arguments for declared tools.
//
// Starfall therefore routes locally over every discovered tool
// (top-level, nested Upsy app and custom MCP) plus internal actions:
// exact Live suggestion, tool/server/domain words, description,
// argument contract and verb fit. Decision 2 is not used for tool
// discovery/routing/calling at all (Shifat, 2026-12-22); ambiguous
// routes clarify plainly. Executor schema, permission and spoken-yes
// gates remain the hard safety stops.
import { schemaSummary } from "./_tool-args.js";
import type { IndexedTool } from "./_tool-index.js";
import { candidateId } from "./_tool-candidates.js";

export interface RankedTool<T extends IndexedTool = IndexedTool> {
  tool: T;
  score: number;
  /** Compact local index card. */
  card: string;
}

export type RouteAssessment<T extends IndexedTool = IndexedTool> =
  | { kind: "clear"; ranked: RankedTool<T>[]; winner: RankedTool<T>; margin: number }
  | { kind: "ambiguous"; ranked: RankedTool<T>[]; margin: number }
  | { kind: "none"; ranked: RankedTool<T>[]; margin: number };

const STOP = new Set([
  "the", "and", "for", "with", "from", "that", "this", "please", "just",
  "about", "into", "your", "you", "can", "could", "would", "what", "when",
  "where", "which", "there", "here", "have", "will", "then", "than",
]);

const SYNONYMS: Record<string, string[]> = {
  google: ["browser", "navigate", "search"],
  website: ["browser", "navigate", "open"],
  webpage: ["browser", "navigate", "open"],
  tap: ["click", "tap"],
  press: ["click", "tap"],
  mail: ["gmail", "email", "thread"],
  email: ["gmail", "thread"],
  message: ["message", "send"],
  weather: ["weather", "forecast"],
  invoice: ["invoice", "billing"],
  note: ["note", "notes"],
  reminder: ["schedule", "reminder"],
  remember: ["remember", "memory"],
  dark: ["theme", "appearance"],
  light: ["theme", "appearance"],
  connector: ["connector", "connectors"],
  phone: ["phone", "android"],
  screenshot: ["screenshot", "screen"],
  show: ["list", "show"],
  display: ["list", "show"],
};

export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("es") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("s") && w.length > 3) w = w.slice(0, -1);
  return w;
}

function words(text: string): string[] {
  return text.toLowerCase().split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
}

function stemSet(text: string): Set<string> {
  return new Set(words(text).map(stem));
}

const READ_VERBS = new Set(["search", "find", "list", "show", "read", "check", "get", "look", "open", "screenshot"]);
const WRITE_VERBS = new Set(["send", "create", "delete", "remove", "reply", "post", "pay", "buy", "update", "write", "type"]);

// Bottleneck destroyed (2026-12-22): intent sets were rebuilt for
// every tool and tool stems re-derived per route — 500 tools cost
// ~8ms here and far more on a weak phone. Intent context is built
// once per route; tool metadata is cached per candidate object.
interface IntentContext {
  lower: string;
  phrases: string[];
  hasUrl: boolean; hasSearch: boolean; hasWeather: boolean;
  hasCalendarQ: boolean; hasShowList: boolean; hasPhone: boolean;
  hasPhoneAction: boolean; hasCloudBrowser: boolean; hasBrowserOpen: boolean;
  hasBrowserSpecial: boolean; hasWeb: boolean;
  intentWords: string[];
  intentStems: Set<string>;
  expanded: Set<string>;
  intentRead: boolean;
  intentWrite: boolean;
}
function intentContext(intent: string): IntentContext {
  const intentWords = words(intent);
  const intentStems = new Set(intentWords.map(stem));
  const expanded = new Set(intentStems);
  for (const w of intentStems) {
    for (const synonym of SYNONYMS[w] ?? []) expanded.add(stem(synonym));
  }
  const lower = intent.toLowerCase();
  return {
    lower,
    phrases: intentWords.slice(0,-1).map((w,i)=>`${w} ${intentWords[i+1]}`),
    hasUrl: /\b(https?:|www\.|[a-z0-9-]+\.(com|org|net|io|ai|dev|app))\b/.test(lower),
    hasSearch: /\b(search|find|look up)\b/.test(lower),
    hasWeather: /\b(weather|forecast)\b/.test(lower),
    hasCalendarQ: /\b(what|when|show|list)\b/.test(lower) && /\b(calendar|schedule)\b/.test(lower),
    hasShowList: /\b(show|list|display)\b/.test(lower),
    hasPhone: /\b(phone|android|upsy)\b/.test(lower),
    hasPhoneAction: /\b(tap|click|screenshot|open|type|reply|send|scroll|swipe|notification)\b/.test(lower),
    hasCloudBrowser: /\bcloud browser\b/.test(lower),
    hasBrowserOpen: /\b(search|open|go to|visit|google|look up|https?:|www\.)\b/.test(lower),
    hasBrowserSpecial: /\b(screenshot|read|click|type)\b/.test(lower),
    hasWeb: /\b(google|website|web|page|https?:|www\.|[a-z0-9-]+\.(com|org|net|io|ai|dev|app))\b/.test(lower),
    intentWords,
    intentStems,
    expanded,
    intentRead: [...intentStems].some((w) => READ_VERBS.has(w)),
    intentWrite: [...intentStems].some((w) => WRITE_VERBS.has(w)),
  };
}
interface ToolMeta {
  toolStems: Set<string>;
  serverStems: Set<string>;
  descStems: Set<string>;
  desc: string;
  args: string;
  toolRead: boolean;
  toolWrite: boolean;
  phrase: string;
  argUrl: boolean; argQuery: boolean; argCity: boolean;
  listLike: boolean;
}
const toolMetaCache = new WeakMap<IndexedTool, ToolMeta>();
function toolMeta(tool: IndexedTool): ToolMeta {
  let meta = toolMetaCache.get(tool);
  if (meta) return meta;
  const toolStems = new Set(
    tool.tool.split(/[^a-zA-Z0-9]+/).filter(Boolean).map((w) => stem(w)));
  meta = {
    toolStems,
    serverStems: stemSet(tool.serverName),
    descStems: stemSet(tool.description ?? ""),
    desc: (tool.description ?? "").toLowerCase(),
    args: Object.keys(
      (tool.inputSchema?.properties as Record<string, unknown> | undefined) ?? {},
    ).join(" ").toLowerCase(),
    toolRead: [...toolStems].some((w) => READ_VERBS.has(w)),
    toolWrite: [...toolStems].some((w) => WRITE_VERBS.has(w)),
    phrase: tool.tool.replaceAll("_", " "),
    argUrl: false, argQuery: false, argCity: false,
    listLike: [...toolStems].some((w) => ["list","read","search","get"].includes(w)),
  };
  meta.argUrl = meta.args.includes("url");
  meta.argQuery = meta.args.includes("query");
  meta.argCity = meta.args.includes("city");
  toolMetaCache.set(tool, meta);
  return meta;
}

export function scoreRoutedTool(
  tool: IndexedTool,
  intent: string,
  suggestedTool?: string,
  ctx: IntentContext = intentContext(intent),
): number {
  const { lower, intentWords, intentStems, expanded } = ctx;
  const meta = toolMeta(tool); const { toolStems, serverStems, descStems, desc } = meta;

  let score = 0;
  if (suggestedTool && (tool.tool === suggestedTool
    || candidateId(tool) === suggestedTool)) score += 60;
  if (lower.includes(meta.phrase)) score += 24;

  // Naming the server/app is decisive for custom MCP and nested apps:
  // "send hello on Slack", "weather from my custom server".
  let serverScore = 0;
  for (const w of serverStems) {
    if (w.length > 2 && intentStems.has(w)) serverScore += 8;
  }
  score += Math.min(14, serverScore);
  // Tool-name words carry the verb + domain. Exact beats synonym.
  for (const w of toolStems) {
    if (w === "internal") continue;
    if (intentStems.has(w)) score += 9;
    else if (expanded.has(w)) score += 7;
  }
  // Description overlap is supporting evidence only; generic words in
  // long descriptions must not outrank an exact domain tool.
  for (const w of intentStems) {
    if (descStems.has(w) && !toolStems.has(w)) score += 2;
  }
  // Adjacent phrase in the description ("current weather", "phone screen").
  for (const phrase of ctx.phrases) if (desc.includes(phrase)) score += 4;
  // Argument executability: supplied URL/query strongly fits.
  if (meta.argUrl && ctx.hasUrl) score += 9;
  if (meta.argQuery && ctx.hasSearch) score += 3;
  if (meta.argCity && ctx.hasWeather) score += 3;

  // Verb fit: a read request must not route to a send/delete tool and
  // a write request must not route to a search/list tool.
  const { intentRead, intentWrite } = ctx;
  const { toolRead, toolWrite } = meta;
  if (intentRead && !intentWrite && toolWrite && !toolRead) score -= 8;
  if (intentWrite && !intentRead && toolRead && !toolWrite) score -= 8;

  // Domain words in the description are decisive when the tool name
  // uses a product word instead (email -> search_threads/Gmail).
  for (const w of intentStems) {
    if (descStems.has(w) && ["email", "weather", "invoice", "calendar", "phone"].includes(w)) score += 5;
  }
  // "What is on my calendar" is a read/list intent even without a verb.
  if (ctx.hasCalendarQ && meta.listLike) score += 8;
  if (ctx.hasShowList && toolStems.has("list")) score += 8;
  // Vague phone control is read-only status first, never a guessed tap.
  if (tool.tool === "phone_status" && ctx.hasPhone) score += ctx.hasPhoneAction ? -10 : 12;

  // Built-in cloud browser: search/open/url is browser_open unless
  // screenshot/read/click/type was explicitly asked.
  if (tool.tool === "browser_open" && ctx.hasCloudBrowser && ctx.hasBrowserOpen && !ctx.hasBrowserSpecial) score += 14;
  if (["browser_read","browser_screenshot","browser_click","browser_type"].includes(tool.tool) && ctx.hasCloudBrowser && ctx.hasBrowserOpen && !lower.includes(tool.tool.split("_")[1])) score -= 8;

  // Web search/open is browser navigation, not generic search.
  if (tool.tool === "browser_navigate" && ctx.hasBrowserOpen && ctx.hasWeb) score += 10;
  return score;
}

// Inverted index per candidate array: Workers Free has 10ms CPU, so
// scoring 500 tools linearly is the blocker. Only tools sharing an
// intent/synonym stem (or a special arg/list/browser rule) can score
// above zero; the rest keep score 0 without per-tool work.
const indexCache = new WeakMap<IndexedTool[], Map<string, number[]>>();
function candidateIndexes<T extends IndexedTool>(tools:T[],ctx:IntentContext,suggestedTool?:string):Set<number>|null{
  if(tools.length<80) return null;
  let index=indexCache.get(tools as IndexedTool[]);
  if(!index){
    index=new Map();
    tools.forEach((tool,i)=>{
      const meta=toolMeta(tool);
      const stems=new Set([...meta.toolStems,...meta.serverStems,...meta.descStems]);
      if(meta.argUrl)stems.add("__arg_url");
      if(meta.listLike)stems.add("__list_like");
      if(["phone_status","browser_open","browser_read","browser_screenshot","browser_click","browser_type","browser_navigate"].includes(tool.tool))stems.add("__special");
      for(const s of stems){const a=index!.get(s);if(a)a.push(i);else index!.set(s,[i])}
    });
    indexCache.set(tools as IndexedTool[],index);
  }
  const out=new Set<number>();
  const add=(key:string)=>{for(const i of index!.get(key)??[])out.add(i)};
  for(const s of ctx.expanded)add(s);
  add("__special");
  if(ctx.hasUrl)add("__arg_url");
  if(ctx.hasShowList||ctx.hasCalendarQ)add("__list_like");
  if(suggestedTool)tools.forEach((tool,i)=>{if(tool.tool===suggestedTool||candidateId(tool)===suggestedTool)out.add(i)});
  return out;
}
export function rankTools<T extends IndexedTool>(
  tools: T[],
  intent: string,
  suggestedTool?: string,
): RankedTool<T>[] {
  const ctx = intentContext(intent);
  const candidates = candidateIndexes(tools, ctx, suggestedTool);
  return tools
    .map((tool, i) => ({
      tool,
      i,
      score: !candidates || candidates.has(i)
        ? scoreRoutedTool(tool, intent, suggestedTool, ctx) : 0,
      card: "",
    }))
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .map(({ tool, score }, rank) => ({
      tool, score,
      // Cards are local index evidence; build only the useful head.
      card: rank < 8
        ? `[${tool.serverName}] ${tool.tool} — ${(tool.description || tool.tool).slice(0, 110)}; ${schemaSummary(tool.inputSchema, tool.tool)}${tool.destructive ? " (destructive: needs confirm)" : ""}`
        : "",
    }));
}

/**
 * Clear = strong winner with a real margin. Ambiguous = plausible
 * tools too close to choose safely; clarify, never guess.
 * None = conversation / no tool intent; never force a tool call.
 */
export function assessRoute<T extends IndexedTool>(
  tools: T[],
  intent: string,
  suggestedTool?: string,
): RouteAssessment<T> {
  const ranked = rankTools(tools, intent, suggestedTool);
  const top = ranked[0];
  const second = ranked[1];
  const margin = top ? top.score - (second?.score ?? 0) : 0;
  if (!top || top.score < 9) return { kind: "none", ranked, margin };
  const exactSuggested = Boolean(suggestedTool
    && (top.tool.tool === suggestedTool || candidateId(top.tool) === suggestedTool));
  if (exactSuggested || (top.score >= 11 && margin >= 9) || (top.score >= 16 && margin >= 7)
    || (top.score >= 24 && margin >= 5)) {
    return { kind: "clear", ranked, winner: top, margin };
  }
  return { kind: "ambiguous", ranked, margin };
}
