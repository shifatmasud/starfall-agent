// Local file attachment helpers for Starfall Agent composer.
// Privacy: files stay on device. Only text files are read locally (capped),
// images are downscaled and sent only to Gemini Live (user's own key) when
// a Live session is open, and audio/docs are never uploaded or read.
// Never log file contents or base64 data.

export const MAX_FILES = 5;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 20 * 1024 * 1024;
export const TEXT_CHAR_CAP = 20_000;
export const IMAGE_MAX_DIM = 1024;
export const FILE_ACCEPT = "image/*,.txt,.md,.csv,.json,.pdf,.doc,.docx,audio/*";

export type AttachmentKind = "image" | "text" | "audio" | "doc";

export interface AttachmentMeta {
  name: string;
  size: number;
  kind: AttachmentKind;
  previewUrl?: string;
  note?: string;
}

export interface PendingAttachment extends AttachmentMeta {
  id: string;
  file: File;
  mimeType: string;
}

export interface PreparedImage {
  name: string;
  data: string;
  mimeType: "image/jpeg";
}

export interface PreparedPayload {
  combinedText: string;
  images: PreparedImage[];
  threadMeta: AttachmentMeta[];
  failedImageCount: number;
}

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp", "heic", "heif", "avif", "svg"]);
const AUDIO_EXTS = new Set(["mp3", "wav", "m4a", "aac", "ogg", "opus", "flac"]);
const TEXT_EXTS = new Set(["txt", "md", "csv", "json"]);
const DOC_EXTS = new Set(["pdf", "doc", "docx"]);

const DOC_MIMES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

function fileExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot < 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

export function classifyFile(file: File): AttachmentKind | null {
  const mime = file.type.toLowerCase();
  const ext = fileExtension(file.name);
  if (mime.startsWith("image/") || IMAGE_EXTS.has(ext)) {
    return "image";
  }
  if (mime.startsWith("audio/") || AUDIO_EXTS.has(ext)) {
    return "audio";
  }
  if (mime.startsWith("text/") || mime === "application/json" || TEXT_EXTS.has(ext)) {
    return "text";
  }
  if (DOC_MIMES.has(mime) || DOC_EXTS.has(ext)) {
    return "doc";
  }
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${Math.max(0, Math.round(bytes))} B`;
  const kb = bytes / 1024;
  if (kb < 1024) {
    return kb < 10 ? `${kb.toFixed(1).replace(/\.0$/, "")} KB` : `${Math.round(kb)} KB`;
  }
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace(/\.0$/, "")} MB`;
}

let attachSeq = 1;

/** Validate newly picked files against type and size/count limits. */
export function validateAndBuildAttachments(
  incoming: File[],
  existing: PendingAttachment[],
): { accepted: PendingAttachment[]; error: string | null } {
  const accepted: PendingAttachment[] = [];
  let count = existing.length;
  let total = existing.reduce((sum, item) => sum + item.size, 0);
  let firstError: string | null = null;
  let skipped = 0;

  const reject = (message: string) => {
    if (!firstError) firstError = message;
    skipped += 1;
  };

  for (const file of incoming) {
    const kind = classifyFile(file);
    if (!kind) {
      reject("That file type isn't supported. Try an image, audio, text, PDF, or Word file.");
      continue;
    }
    if (file.size > MAX_FILE_BYTES) {
      reject("That file is too big. Keep each file under 10 MB.");
      continue;
    }
    if (count >= MAX_FILES) {
      reject("You can attach up to 5 files at a time.");
      continue;
    }
    if (total + file.size > MAX_TOTAL_BYTES) {
      reject("Those files are too big together. Keep the total under 20 MB.");
      continue;
    }
    const previewUrl = kind === "image" ? URL.createObjectURL(file) : undefined;
    accepted.push({
      id: `att-${Date.now()}-${attachSeq++}`,
      file,
      name: file.name,
      size: file.size,
      kind,
      mimeType: file.type || (kind === "image" ? "image/jpeg" : kind === "text" ? "text/plain" : "application/octet-stream"),
      previewUrl,
    });
    count += 1;
    total += file.size;
  }

  const error = firstError
    ? skipped > 1 && accepted.length > 0
      ? `${firstError} (${skipped} skipped)`
      : firstError
    : null;
  return { accepted, error };
}

/** Downscale an image to max 1024px JPEG base64 for lite Gemini Live frames. */
export async function downscaleImageToJpegBase64(
  file: File,
  existingUrl?: string,
): Promise<{ data: string; mimeType: "image/jpeg" } | null> {
  const tempUrl = existingUrl ? null : URL.createObjectURL(file);
  const src = existingUrl ?? tempUrl!;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("decode failed"));
      el.src = src;
    });
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (!natW || !natH) return null;
    const scale = Math.min(1, IMAGE_MAX_DIM / Math.max(natW, natH));
    const width = Math.max(1, Math.round(natW * scale));
    const height = Math.max(1, Math.round(natH * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.82);
    const comma = dataUrl.indexOf(",");
    if (comma < 0) return null;
    const data = dataUrl.slice(comma + 1);
    if (!data) return null;
    return { data, mimeType: "image/jpeg" };
  } catch {
    return null;
  } finally {
    if (tempUrl) URL.revokeObjectURL(tempUrl);
  }
}

/** Build text context, image parts (Live frames or text-lane inline), and thread metadata. */
export async function buildContextPayload(
  userText: string,
  items: PendingAttachment[],
  opts: { prepareImages: boolean },
): Promise<PreparedPayload> {
  const blocks: string[] = [];
  const images: PreparedImage[] = [];
  const threadMeta: AttachmentMeta[] = [];
  let failedImageCount = 0;

  if (userText.trim()) blocks.push(userText.trim());

  for (const item of items) {
    const sizeLabel = formatFileSize(item.size);
    if (item.kind === "text") {
      try {
        const raw = await item.file.text();
        const truncated = raw.length > TEXT_CHAR_CAP;
        const body = truncated ? raw.slice(0, TEXT_CHAR_CAP) : raw;
        const truncNote = truncated
          ? `\n[Note: truncated to ${TEXT_CHAR_CAP.toLocaleString()} characters.]`
          : "";
        blocks.push(
          `--- Attached file: ${item.name} (text, ${sizeLabel}) ---\n${body}${truncNote}\n--- End of ${item.name} ---`,
        );
        threadMeta.push({
          name: item.name,
          size: item.size,
          kind: item.kind,
          note: truncated ? `Trimmed to ${TEXT_CHAR_CAP.toLocaleString()} chars` : undefined,
        });
      } catch {
        blocks.push(
          `--- Attached file: ${item.name} (text, ${sizeLabel}) ---\n[Could not read this file on device.]\n--- End of ${item.name} ---`,
        );
        threadMeta.push({
          name: item.name,
          size: item.size,
          kind: item.kind,
          note: "Could not read on device",
        });
      }
    } else if (item.kind === "image") {
      if (opts.prepareImages) {
        const prepared = await downscaleImageToJpegBase64(item.file, item.previewUrl);
        if (prepared) {
          images.push({ name: item.name, data: prepared.data, mimeType: prepared.mimeType });
          blocks.push(`[Attached image: ${item.name} (${sizeLabel}), sent with this message.]`);
          threadMeta.push({
            name: item.name,
            size: item.size,
            kind: item.kind,
            previewUrl: item.previewUrl,
          });
        } else {
          failedImageCount += 1;
          blocks.push(`[Attached image: ${item.name} (${sizeLabel}) — could not prepare image to send.]`);
          threadMeta.push({
            name: item.name,
            size: item.size,
            kind: item.kind,
            previewUrl: item.previewUrl,
            note: "Could not send",
          });
        }
      } else {
        blocks.push(`[Attached image: ${item.name} (${sizeLabel}) — add a free AI key so Starfall can see it.]`);
        threadMeta.push({
          name: item.name,
          size: item.size,
          kind: item.kind,
          previewUrl: item.previewUrl,
          note: "Add a free AI key to send",
        });
      }
    } else {
      const label = item.kind === "audio" ? "audio" : "document";
      blocks.push(
        `--- Attached file: ${item.name} (${label}, ${sizeLabel}) ---\n[File contents were not read on this device. Text files are read here; images are sent with your message.]\n--- End of ${item.name} ---`,
      );
      threadMeta.push({
        name: item.name,
        size: item.size,
        kind: item.kind,
        note: "Contents not read on device",
      });
    }
  }

  return {
    combinedText: blocks.join("\n\n"),
    images,
    threadMeta,
    failedImageCount,
  };
}
