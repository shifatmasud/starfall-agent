// Multimodal media parts (Antigravity/ADK Content pattern): one typed
// part shape for image/audio/video/document, allowlisted and bounded
// before it reaches any model. Canonical here (api/); src/media.ts
// re-exports. Caps protect weak phones and the Workers Free CPU budget:
// base64 inflates ~4/3, so each part stays under ~4.5 MB of file.

export interface MediaPart {
  name: string;
  data: string;
  mimeType: string;
}

export const MEDIA_MIME = new Set([
  "image/jpeg", "image/png", "image/webp",
  "audio/mpeg", "audio/mp3", "audio/wav", "audio/x-wav", "audio/m4a",
  "audio/mp4", "audio/aac", "audio/ogg", "audio/opus", "audio/flac",
  "video/mp4", "video/webm", "video/quicktime", "video/mpeg", "video/3gpp",
  "application/pdf",
]);

export const MEDIA_MAX_PARTS = 4;
export const MEDIA_MAX_DATA_CHARS = 6_000_000;
export const MEDIA_MAX_TOTAL_CHARS = 12_000_000;

/** Validate untrusted media parts. Never throws; drops anything unsafe. */
export function sanitizeMediaParts(raw: unknown): MediaPart[] {
  if (!Array.isArray(raw)) return [];
  const out: MediaPart[] = [];
  let total = 0;
  for (const item of raw) {
    if (out.length >= MEDIA_MAX_PARTS) break;
    const row = (item ?? {}) as Record<string, unknown>;
    const mimeType = String(row.mimeType ?? "").toLowerCase().trim();
    const data = typeof row.data === "string" ? row.data : "";
    if (!MEDIA_MIME.has(mimeType)) continue;
    if (!data || data.length > MEDIA_MAX_DATA_CHARS) continue;
    if (!/^[A-Za-z0-9+/=\s]+$/.test(data.slice(0, 4096))) continue;
    if (total + data.length > MEDIA_MAX_TOTAL_CHARS) continue;
    total += data.length;
    out.push({
      name: String(row.name ?? "file").replace(/[\u0000-\u001f]/g, "").slice(0, 120),
      data,
      mimeType,
    });
  }
  return out;
}
