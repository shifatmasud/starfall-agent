// Pod observe batch (Benson speed, 2026-12-23): agent computer use
// is round trips + image size, not model. One observe = status +
// tree/snapshot + screenshot fired in PARALLEL on the same pod,
// tree-first grounding, routine screenshot capped 1024 (detail
// 1280), unchanged-screen hash so re-vision is skipped. Patterns
// only from kenveroworks/benson (MIT); no code copied.
const OBSERVE = /(^|_)(status|get_tree|tree|snapshot|screenshot|screen|tabs|list_windows|notifications)$/i;
export const isObserveTool = (tool: string) => OBSERVE.test(tool);
const rank = (t: string) => /status|tabs|list_windows/.test(t) ? 0 : /tree|snapshot/.test(t) ? 1 : /screenshot|screen/.test(t) ? 2 : 3;
export interface ObserveCandidate { tool: string; serverId: string; nested?: { app: string }; inputSchema?: Record<string, unknown> }
export function selectObserveBatch<T extends ObserveCandidate>(winner: T, all: T[]): T[] {
  if (!isObserveTool(winner.tool)) return [winner];
  const sibs = all.filter((c) => c.serverId === winner.serverId
    && (c.nested?.app ?? "") === (winner.nested?.app ?? "")
    && isObserveTool(c.tool));
  const seen = new Set<string>(); const out: T[] = [];
  for (const c of [...sibs].sort((a, b) => rank(a.tool) - rank(b.tool))) {
    const k = String(rank(c.tool)); if (seen.has(k)) continue; seen.add(k); out.push(c);
  }
  return out.length ? out : [winner];
}
export function observeHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}
export function screenshotArgs(schema: Record<string, unknown> | undefined, detail: boolean): Record<string, unknown> {
  const props = (schema?.properties ?? {}) as Record<string, unknown>;
  const w = detail ? 1280 : 1024;
  for (const k of ["maxWidth", "max_width", "width", "maxDimension"]) if (k in props) return { [k]: w };
  return {};
}
export const wantsDetail = (text: string) => /\b(detail|detailed|zoom|read the|small text|exactly)\b/i.test(text);
