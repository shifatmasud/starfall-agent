// Agent-harness patterns learned from top OSS (patterns only, no code
// copied — see HARNESS-REFERENCES.md for sources/licenses):
// - LangGraph (MIT) checkpoint/resume + Mastra (Apache-2.0) memory:
//   a route that already succeeded is remembered, so a repeat command
//   skips nested discovery entirely (confidence-gated direct dispatch,
//   cf. Tool-Prune). Destructive gates downstream are unchanged.
// - TrueForge (MIT) large-result offloading + harness output
//   compactors: keep head, salient lines and tail instead of a blind
//   head slice that loses the error/summary at the end.
// - Vercel AI SDK (Apache-2.0) parallel tool calls: independent
//   actions fan out in one turn (instruction in src/live.ts, handler
//   already Promise.all); dependent actions stay sequential.
//
// First principles: the fastest decision is the one already proven;
// the fastest hand is the one that does not re-discover itself.
// Inversion: a stale learned route must never trap the person —
// 7-day TTL, cap 64, forgotten on execution error, and every safety
// gate (schema, permission, spoken yes) still runs after lookup.

// Local stem (same rules as _tool-router) — importing it would cycle
// through _tool-args, which imports compactResultText from here.
function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.endsWith("ies") && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (w.endsWith("ing") && w.length > 5) w = w.slice(0, -3);
  else if (w.endsWith("ed") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("es") && w.length > 4) w = w.slice(0, -2);
  else if (w.endsWith("s") && w.length > 3) w = w.slice(0, -1);
  return w;
}

export interface LearnedRoute {
  /** Hashed intent signature — raw words are never stored. */
  sig: string;
  id: string;
  tool: string;
  serverId: string;
  serverName: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  nested?: { app: string; appName: string; via: string };
  hits: number;
  at: number;
}

const ROUTE_CAP = 64;
const ROUTE_TTL_MS = 7 * 24 * 3600_000;
const STOP = new Set([
  "the", "and", "for", "with", "please", "just", "can", "could",
  "would", "you", "your", "me", "my", "a", "an", "to", "of", "in",
  "on", "it", "this", "that", "now",
]);

/** Stable signature for frequent commands; entities do not fragment. */
export function intentSignature(intent: string): string {
  const cleaned = intent.toLowerCase()
    .replace(/https?:\/\/\S+/g, " url ")
    .replace(/"[^"]*"|'[^']*'/g, " quoted ")
    .replace(/\b\d[\d.,]*\b/g, " num ");
  const stems = cleaned.split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map(stem);
  const key = stems.join(" ");
  // FNV-1a: tiny, deterministic, no raw intent persisted.
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${hash.toString(16)}:${stems.length}`;
}

export function learnRoute(
  cache: LearnedRoute[] | undefined,
  intent: string,
  route: Omit<LearnedRoute, "sig" | "hits" | "at">,
  now = Date.now(),
): LearnedRoute[] {
  const sig = intentSignature(intent);
  const prior = (cache ?? []).find((r) => r.sig === sig);
  const entry: LearnedRoute = {
    ...route,
    description: route.description?.slice(0, 240),
    sig,
    hits: (prior?.hits ?? 0) + 1,
    at: now,
  };
  return [entry, ...(cache ?? []).filter((r) => r.sig !== sig
    && now - r.at < ROUTE_TTL_MS)].slice(0, ROUTE_CAP);
}

export function lookupRoute(
  cache: LearnedRoute[] | undefined,
  intent: string,
  now = Date.now(),
): LearnedRoute | null {
  const sig = intentSignature(intent);
  const hit = (cache ?? []).find((r) => r.sig === sig);
  if (!hit || now - hit.at >= ROUTE_TTL_MS) return null;
  return hit;
}

export function forgetRoute(
  cache: LearnedRoute[] | undefined,
  intent: string,
): LearnedRoute[] {
  const sig = intentSignature(intent);
  return (cache ?? []).filter((r) => r.sig !== sig);
}

const SALIENT = /\b(error|fail|failed|failure|success|done|total|count|result|warning|denied|quota|https?:\/\/)\b/i;

/**
 * Compact a tool result for the model: head + salient + tail within
 * budget, omission noted. Blind head-slicing lost the error line and
 * final summary that usually sit at the end.
 */
export function compactResultText(text: string, max = 1200): string {
  const raw = String(text ?? "");
  if (raw.length <= max) return raw;
  const note = `\n… omitted ${raw.length} chars total, key lines kept …\n`;
  const budget = Math.max(200, max - note.length);
  const headBudget = Math.floor(budget * 0.45);
  const tailBudget = Math.floor(budget * 0.25);
  const salientBudget = budget - headBudget - tailBudget;
  const head = raw.slice(0, headBudget);
  const tail = raw.slice(-tailBudget);
  const salient: string[] = [];
  let used = 0;
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.length > 240 || !SALIENT.test(trimmed)) continue;
    if (head.includes(trimmed) || tail.includes(trimmed)) continue;
    if (salient.includes(trimmed)) continue;
    if (used + trimmed.length + 1 > salientBudget) break;
    salient.push(trimmed);
    used += trimmed.length + 1;
  }
  const parts = [head, ...(salient.length ? [salient.join("\n")] : []), tail];
  return parts.join(note).slice(0, max);
}
