// Generative UI, A2UI pattern (Google A2UI 1.0, patterns only):
// the model sends declarative DATA from a fixed catalog, never code.
// Starfall renders it with its own Shade-DS components, so a card can
// never break the calm surface, run script, or mint a destructive
// action. Canonical here (api/) so server + client share one sanitizer
// with no packaging drift; src/genui.ts re-exports.
//
// Catalog (bare minimum, highest ROI): one card = title, short body,
// label/value rows, up to 4 actions. An action either sends its prompt
// as the person's own tap, or opens an https link. Nothing auto-runs.

import { sanitizeOutput, type OutputPart } from "./_output.js";

export type GenUiActionKind = "primary" | "secondary" | "tertiary";
export interface GenUiAction {
  label: string;
  kind: GenUiActionKind;
  prompt?: string;
  url?: string;
}
export interface GenUiCard {
  title?: string;
  body?: string;
  items: { label: string; value: string }[];
  actions: GenUiAction[];
  /** One https image/video/audio/file on the card (model-minted,
   *  so https only — data URLs come from tools, never the model). */
  media?: OutputPart;
}

export const GENUI_INSTRUCTION =
  "Only when a choice, comparison, or confirmation is clearer as a card "
  + "than as sentences, you may end your reply with ONE fenced block:\n"
  + "```starfall-ui\n"
  + '{"title":"Short title","body":"One calm line.","items":[{"label":"Time","value":"7 pm"}],'
  + '"actions":[{"label":"Do it","prompt":"Do it now","kind":"primary"},'
  + '{"label":"Later","prompt":"Remind me later","kind":"tertiary"}]}\n'
  + "```\n"
  + "Rules: at most 4 actions and 6 items, plain words only, no HTML, "
  + "kind is primary, secondary, or tertiary (primary first, one only), "
  + "prompt is what the person would say if they tap it. A card may "
  + "carry one media item {\"kind\":\"image|video|audio|file\",\"src\":\"https://…\",\"alt\":\"…\"} "
  + "when seeing it beats describing it. Never use a "
  + "card for ordinary answers, and never put secrets or links to "
  + "anything but https pages in it.";

const BLOCK = /```starfall-ui\s*\n([\s\S]*?)```/;

function clean(value: unknown, cap: number): string {
  return String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, cap);
}

const KIND_ORDER: Record<GenUiActionKind, number> = {
  primary: 0, secondary: 1, tertiary: 2,
};

export function sanitizeGenUiCard(raw: unknown): GenUiCard | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const title = clean(r.title, 80) || undefined;
  const body = clean(r.body, 240) || undefined;
  const items = (Array.isArray(r.items) ? r.items : [])
    .slice(0, 6)
    .map((i) => {
      const row = (i ?? {}) as Record<string, unknown>;
      return { label: clean(row.label, 40), value: clean(row.value, 80) };
    })
    .filter((i) => i.label && i.value);
  let primaries = 0;
  const actions = (Array.isArray(r.actions) ? r.actions : [])
    .slice(0, 8)
    .map((a): GenUiAction | null => {
      const row = (a ?? {}) as Record<string, unknown>;
      const label = clean(row.label, 32);
      if (!label) return null;
      // The model never mints destructive: unknown/destructive kinds
      // become tertiary, and only the first primary stays primary.
      let kind: GenUiActionKind =
        row.kind === "primary" || row.kind === "secondary" ? row.kind : "tertiary";
      if (kind === "primary" && primaries++ > 0) kind = "secondary";
      const url = clean(row.url, 500);
      if (url) {
        return /^https:\/\/[^\s]+$/i.test(url)
          ? { label, kind, url }
          : null;
      }
      const prompt = clean(row.prompt, 300);
      return prompt ? { label, kind, prompt } : null;
    })
    .filter((a): a is GenUiAction => Boolean(a))
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind])
    .slice(0, 4);
  const media = sanitizeOutput(r.media, { httpsOnly: true }) ?? undefined;
  if (!title && !body && !items.length && !actions.length && !media) return null;
  return { title, body, items, actions, ...(media ? { media } : {}) };
}

/** Split an assistant reply into plain text + optional card. Never throws. */
export function parseGenUi(text: string): { text: string; card: GenUiCard | null } {
  const source = String(text ?? "");
  const match = source.match(BLOCK);
  if (!match) return { text: source, card: null };
  let card: GenUiCard | null = null;
  try {
    card = sanitizeGenUiCard(JSON.parse(match[1]));
  } catch {
    card = null;
  }
  // The block never shows as raw JSON, valid or not.
  const plain = source.replace(BLOCK, "").replace(/\n{3,}/g, "\n\n").trim();
  return { text: plain, card };
}
