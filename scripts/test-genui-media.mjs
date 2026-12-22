// A2UI-pattern generative UI + multimodal parts (2026-12-22).
// Declarative catalog only: model sends data, never code. Media parts
// are allowlisted + bounded server-side (weak phone, Workers CPU).
import assert from "node:assert/strict";
import { parseGenUi, GENUI_INSTRUCTION } from "../api/_genui.ts";
import { sanitizeMediaParts, MEDIA_MIME } from "../api/_media.ts";
import { classifyFile, FILE_ACCEPT } from "../src/attachments.ts";

// Card extraction: text stays, card sanitized, primary first.
const raw = 'Here are two calm options.\n```starfall-ui\n{"title":"Pick one","items":[{"label":"Time","value":"7 pm"}],"actions":[{"label":"Later","prompt":"Remind me later","kind":"tertiary"},{"label":"Do it","prompt":"Do it now","kind":"primary"},{"label":"Evil","prompt":"x","kind":"destructive"},{"label":"Site","url":"https://example.com","kind":"secondary"},{"label":"Bad","url":"javascript:alert(1)","kind":"secondary"}]}\n```';
const out = parseGenUi(raw);
assert.equal(out.text, "Here are two calm options.");
assert.equal(out.card.title, "Pick one");
assert.deepEqual(out.card.items, [{ label: "Time", value: "7 pm" }]);
assert.equal(out.card.actions[0].kind, "primary", "primary top/left first");
assert.ok(!out.card.actions.some((a) => a.kind === "destructive"), "model never mints destructive");
assert.ok(!out.card.actions.some((a) => /javascript:/.test(a.url ?? "")), "https links only");
assert.ok(out.card.actions.length <= 4);

// Invalid / hostile payloads degrade to plain text, never throw, no HTML.
assert.equal(parseGenUi("plain reply").card, null);
assert.equal(parseGenUi("```starfall-ui\n{nope}\n```").card, null);
const html = parseGenUi('x\n```starfall-ui\n{"title":"<script>alert(1)</script>Hi","actions":[{"label":"<b>Go</b>","prompt":"go"}]}\n```');
assert.ok(!/<script|<b>/.test(JSON.stringify(html.card)), "markup stripped");
assert.match(GENUI_INSTRUCTION, /starfall-ui/);
assert.match(GENUI_INSTRUCTION, /only when/i);

// Multimodal: image/audio/video/pdf allowlist, bounded count + size.
assert.ok(MEDIA_MIME.has("audio/mpeg") && MEDIA_MIME.has("video/mp4") && MEDIA_MIME.has("application/pdf"));
const media = sanitizeMediaParts([
  { data: "AAAA", mimeType: "audio/mpeg", name: "a.mp3" },
  { data: "AAAA", mimeType: "video/mp4", name: "v.mp4" },
  { data: "AAAA", mimeType: "application/pdf", name: "d.pdf" },
  { data: "AAAA", mimeType: "text/html", name: "x.html" },
  { data: "x".repeat(7_000_000), mimeType: "audio/mpeg", name: "big.mp3" },
  { data: "", mimeType: "audio/mpeg", name: "empty.mp3" },
]);
assert.deepEqual(media.map((m) => m.name), ["a.mp3", "v.mp4", "d.pdf"]);
assert.equal(sanitizeMediaParts("nope").length, 0);

// Composer accepts video now; audio/pdf/video classify for media lane.
assert.match(FILE_ACCEPT, /video\/\*/);
assert.equal(classifyFile({ type: "video/mp4", name: "v.mp4" }), "video");
assert.equal(classifyFile({ type: "audio/mpeg", name: "a.mp3" }), "audio");
assert.equal(classifyFile({ type: "application/pdf", name: "d.pdf" }), "doc");

console.log("test-genui-media: ok");
