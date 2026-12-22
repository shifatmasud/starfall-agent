// Instant lane (2026-12-22 voice-result suggestions, first principles):
// remove waiting and re-asking, add no surface. Deep links/share only
// prefill (never auto-send: a link must not act for the person), macros
// expand from saved memory wording, offline typed messages queue once,
// and the single-use voice token mints on press intent, not after tap.

const clean = (s: string, cap: number) =>
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim().slice(0, cap);

export interface InstantLink { text: string; talk: boolean }

/** ?ask= / share-target title+text+url / #/?ask= — prefill only. */
export function parseInstantLink(search: string, hash: string): InstantLink {
  const fromHash = hash.includes("?") ? hash.split("?").slice(1).join("?") : "";
  const p = new URLSearchParams(search || fromHash);
  const ask = clean(p.get("ask") ?? p.get("q") ?? "", 2000);
  const shared = [clean(p.get("text") ?? "", 1500), clean(p.get("url") ?? "", 500)]
    .filter(Boolean).join("\n");
  const title = clean(p.get("title") ?? "", 200);
  const text = ask || (shared || title);
  return { text: clean(text, 2000), talk: p.get("talk") === "1" };
}

export interface MacroRecord { text: string; deleted?: boolean }

const normPhrase = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

/** Saved-memory macros: `Macro "name": command` or
 *  `When I say name, do command`. Exact phrase only; one expansion,
 *  never recursive, deleted records never fire. */
export function expandMacro(text: string, records: MacroRecord[]): string {
  const said = normPhrase(text);
  if (!said) return text;
  for (const r of records) {
    if (r.deleted) continue;
    const m = r.text.match(/^\s*macro\s+"?([^":]{1,60})"?\s*:\s*(.+)$/i)
      ?? r.text.match(/^\s*when i say\s+(.{1,60}?)\s*,\s*(?:do\s+)?(.+)$/i);
    if (!m) continue;
    if (normPhrase(m[1]) !== said) continue;
    const command = clean(m[2], 2000);
    if (!command || normPhrase(command) === said) return text;
    return command;
  }
  return text;
}

export interface OutboxItem { id: string; text: string; at: number }
export const OUTBOX_CAP = 20;

/** Offline typed queue: dedupe by id, oldest-first, hard cap so a
 *  weak phone never carries an unbounded backlog. */
export function enqueueOutbox(queue: OutboxItem[], item: OutboxItem): OutboxItem[] {
  if (!item.text.trim() || queue.some((x) => x.id === item.id)) return queue;
  return [...queue, { ...item, text: clean(item.text, 4000) }].slice(-OUTBOX_CAP);
}
export function drainableOutbox(queue: OutboxItem[], online: boolean): OutboxItem[] {
  return online ? [...queue] : [];
}

/** Single-use voice token, minted on press intent (pointerdown/focus),
 *  single-flight, consumed once, short TTL. Errors are not cached. */
export class TokenPrewarm {
  private pending: Promise<{ token: string } | { error: string }> | null = null;
  private warmedAt = 0;
  private mint: () => Promise<{ token: string } | { error: string }>;
  private ttlMs: number;
  constructor(
    mint: () => Promise<{ token: string } | { error: string }>,
    ttlMs = 120_000,
  ) { this.mint = mint; this.ttlMs = ttlMs; }
  warm(now = Date.now()): Promise<{ token: string } | { error: string }> {
    if (this.pending && now - this.warmedAt < this.ttlMs) return this.pending;
    this.warmedAt = now;
    this.pending = this.mint().then((r) => {
      if ("error" in r) this.pending = null;
      return r;
    });
    return this.pending;
  }
  async take(now = Date.now()): Promise<string | { error: string }> {
    const fresh = this.pending && now - this.warmedAt < this.ttlMs;
    const p = fresh ? this.pending! : this.mint();
    this.pending = null;
    const r = await p;
    return "token" in r ? r.token : r;
  }
}
