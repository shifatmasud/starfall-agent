// Output parts: image / video / audio / file returned INTO chat
// (2026-12-22). One bounded catalog shared server + client (src/
// output.ts re-exports), so a screenshot from the phone hand, a clip
// from a connector, or media on a generative card all render the
// same calm way. Safety by construction:
// - https only for links, no embedded credentials, no http/javascript
// - data URLs only from tools (never minted by the model), strict
//   mime allowlist (no SVG — script), per-kind + total size caps so
//   a weak phone and Workers CPU stay inside budget
// - outputs are shown, never auto-run/autoplayed, and base64 never
//   goes back to the model (compactToolResult notes it in words)
// - thread sync keeps meta only; the bytes live in this session,
//   exactly like attachment previews (quota + privacy)

export type OutputKind = "image" | "video" | "audio" | "file";
export interface OutputPart {
  kind: OutputKind;
  src: string;
  mimeType?: string;
  name?: string;
  alt?: string;
}

export const MAX_OUTPUTS = 4;
/** Total data-URL chars per message (~2.2 MB bytes) — phone-safe. */
export const MAX_OUTPUT_DATA_CHARS = 3_000_000;
const PER_KIND_CHARS: Record<OutputKind, number> = {
  image: 2_000_000, video: 3_000_000, audio: 2_000_000, file: 2_000_000,
};
const DATA_MIME: Record<OutputKind, Set<string>> = {
  image: new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]),
  video: new Set(["video/mp4", "video/webm"]),
  audio: new Set(["audio/mpeg", "audio/wav", "audio/ogg", "audio/mp4", "audio/webm"]),
  file: new Set(["application/pdf", "text/plain", "text/csv", "application/json"]),
};

function clean(value: unknown, cap: number): string {
  return String(value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, cap);
}

function kindForMime(mime: string): OutputKind | null {
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("audio/")) return "audio";
  if (mime) return "file";
  return null;
}

function kindForName(name: string): OutputKind {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["png", "jpg", "jpeg", "webp", "gif"].includes(ext)) return "image";
  if (["mp4", "webm", "mov"].includes(ext)) return "video";
  if (["mp3", "wav", "ogg", "m4a"].includes(ext)) return "audio";
  return "file";
}

/** One output, sanitized. `httpsOnly` for model-minted card media. */
export function sanitizeOutput(
  raw: unknown, opts: { httpsOnly?: boolean } = {},
): OutputPart | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const src = String(r.src ?? r.url ?? r.uri ?? "").trim();
  if (!src || src.length > MAX_OUTPUT_DATA_CHARS + 64) return null;
  const mimeType = clean(r.mimeType ?? r.mime, 80).toLowerCase() || undefined;
  let kind: OutputKind =
    r.kind === "image" || r.kind === "video" || r.kind === "audio" || r.kind === "file"
      ? r.kind
      : (mimeType ? kindForMime(mimeType) : null) ?? kindForName(src);
  const name = clean(r.name, 120) || undefined;
  const alt = clean(r.alt ?? r.caption, 200) || undefined;

  if (src.startsWith("data:")) {
    if (opts.httpsOnly) return null;
    const match = src.match(/^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) return null;
    const mime = match[1].toLowerCase();
    kind = kindForMime(mime) ?? kind;
    if (!DATA_MIME[kind].has(mime)) return null;
    if (match[2].length > PER_KIND_CHARS[kind]) return null;
    return { kind, src, mimeType: mime, name, alt };
  }
  // Link output: https only, no credentials, no whitespace tricks.
  if (!/^https:\/\/[^\s]+$/i.test(src) || src.length > 2000) return null;
  try {
    const url = new URL(src);
    if (url.protocol !== "https:" || url.username || url.password) return null;
  } catch { return null; }
  return { kind, src, mimeType, name, alt };
}

/** Bounded list: at most 4, total data budget shared across parts. */
export function sanitizeOutputs(
  raw: unknown, opts: { httpsOnly?: boolean } = {},
): OutputPart[] {
  if (!Array.isArray(raw)) return [];
  const out: OutputPart[] = [];
  let dataChars = 0;
  for (const item of raw.slice(0, 12)) {
    const part = sanitizeOutput(item, opts);
    if (!part) continue;
    if (part.src.startsWith("data:")) {
      if (dataChars + part.src.length > MAX_OUTPUT_DATA_CHARS) continue;
      dataChars += part.src.length;
    }
    out.push(part);
    if (out.length >= MAX_OUTPUTS) break;
  }
  return out;
}

/** Plain-words note for the model/log — never the bytes themselves. */
export function outputNote(outputs: OutputPart[]): string {
  if (!outputs.length) return "";
  const kinds = outputs.map((o) => o.kind).join(", ");
  return `${outputs.length} ${kinds} output${outputs.length === 1 ? "" : "s"} shown in chat.`;
}

function dataPart(
  kind: OutputKind, data: unknown, mimeType: unknown, name?: string,
): OutputPart | null {
  const mime = clean(mimeType, 80).toLowerCase();
  const body = String(data ?? "").replace(/\s/g, "");
  if (!mime || !body) return null;
  return sanitizeOutput({ kind, src: `data:${mime};base64,${body}`, mimeType: mime, name });
}

/** Screenshot/image JSON some hands return as text — lift it out. */
function outputsFromJsonText(text: string): OutputPart[] {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{") || trimmed.length > MAX_OUTPUT_DATA_CHARS + 4096) return [];
  let parsed: Record<string, unknown>;
  try { parsed = JSON.parse(trimmed) as Record<string, unknown>; }
  catch { return []; }
  const out: OutputPart[] = [];
  const shot = parsed.screenshotBase64 ?? parsed.imageBase64 ?? parsed.screenshot;
  if (typeof shot === "string" && shot.length > 20) {
    const part = shot.startsWith("data:")
      ? sanitizeOutput({ kind: "image", src: shot, name: "Screenshot" })
      : dataPart("image", shot, parsed.mimeType ?? "image/png", "Screenshot");
    if (part) out.push(part);
  }
  if (Array.isArray(parsed.outputs)) out.push(...sanitizeOutputs(parsed.outputs));
  return out;
}

/**
 * MCP tool content -> chat outputs. Handles the standard content
 * types (image, audio, resource, resource_link) plus screenshot
 * JSON in text. Text itself stays text; this only lifts media.
 */
export function outputsFromMcpContent(content: unknown): OutputPart[] {
  if (!Array.isArray(content)) return [];
  const raw: OutputPart[] = [];
  for (const item of content.slice(0, 16)) {
    if (!item || typeof item !== "object") continue;
    const c = item as Record<string, unknown>;
    if (c.type === "image") {
      const part = dataPart("image", c.data, c.mimeType, "Image");
      if (part) raw.push(part);
    } else if (c.type === "audio") {
      const part = dataPart("audio", c.data, c.mimeType, "Audio");
      if (part) raw.push(part);
    } else if (c.type === "resource_link") {
      const part = sanitizeOutput({
        src: c.uri, mimeType: c.mimeType, name: c.name ?? c.title,
      });
      if (part) raw.push(part);
    } else if (c.type === "resource" && c.resource && typeof c.resource === "object") {
      const res = c.resource as Record<string, unknown>;
      const mime = clean(res.mimeType, 80).toLowerCase();
      const kind = kindForMime(mime) ?? kindForName(String(res.uri ?? ""));
      const part = typeof res.blob === "string" && res.blob
        ? dataPart(kind, res.blob, mime, clean(res.uri, 120).split("/").pop())
        : sanitizeOutput({ src: res.uri, mimeType: mime });
      if (part) raw.push(part);
    } else if (c.type === "text" && typeof c.text === "string") {
      raw.push(...outputsFromJsonText(c.text));
    }
  }
  return sanitizeOutputs(raw);
}
