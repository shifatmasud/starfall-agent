// Image/video/audio/file output (2026-12-22): tool screenshots and
// media return INTO chat, bounded + safe. Model cards may carry one
// https media item; data URLs only from tools, never from the model.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { sanitizeOutputs, outputsFromMcpContent, outputNote } from "../api/_output.ts";
import { parseGenUi, GENUI_INSTRUCTION } from "../api/_genui.ts";
import { compactToolResult } from "../api/_tool-args.ts";

const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=";

// MCP image/audio/resource/resource_link all become chat outputs.
const outs = outputsFromMcpContent([
  { type: "text", text: "Here is your phone." },
  { type: "image", data: PNG, mimeType: "image/png" },
  { type: "audio", data: "AAAA", mimeType: "audio/mpeg" },
  { type: "resource_link", uri: "https://example.com/clip.mp4", name: "clip.mp4", mimeType: "video/mp4" },
  { type: "resource", resource: { uri: "https://example.com/report.pdf", mimeType: "application/pdf", blob: "AAAA" } },
]);
assert.deepEqual(outs.map((o) => o.kind), ["image", "audio", "video", "file"]);
assert.ok(outs[0].src.startsWith("data:image/png;base64,"));
assert.equal(outs[2].src, "https://example.com/clip.mp4");

// Screenshot JSON in text (browser/phone hands) is lifted out.
const shot = outputsFromMcpContent([
  { type: "text", text: JSON.stringify({ screenshotBase64: PNG, url: "https://example.com" }) },
]);
assert.equal(shot.length, 1);
assert.equal(shot[0].kind, "image");

// Hostile / oversized / wrong-scheme outputs are dropped, never throw.
assert.equal(sanitizeOutputs([{ kind: "image", src: "javascript:alert(1)" }]).length, 0);
assert.equal(sanitizeOutputs([{ kind: "image", src: "http://example.com/x.png" }]).length, 0);
assert.equal(sanitizeOutputs([{ kind: "image", src: "https://user:pass@example.com/x.png" }]).length, 0);
assert.equal(sanitizeOutputs([{ kind: "image", src: "data:image/svg+xml;base64,AAAA" }]).length, 0);
assert.equal(sanitizeOutputs([{ kind: "video", src: "data:video/mp4;base64," + "A".repeat(9_000_000) }]).length, 0);
assert.equal(sanitizeOutputs("nope").length, 0);
assert.ok(sanitizeOutputs(Array.from({ length: 9 }, () => ({ kind: "image", src: "https://example.com/x.png" }))).length <= 4);

// Generative card: one https media item, alt kept, data/http refused.
const card = parseGenUi('Look.\n```starfall-ui\n{"title":"Today","media":{"kind":"image","src":"https://example.com/a.png","alt":"Sunrise"},"actions":[{"label":"More","prompt":"More","kind":"primary"}]}\n```');
assert.equal(card.card.media.kind, "image");
assert.equal(card.card.media.alt, "Sunrise");
const badCard = parseGenUi('x\n```starfall-ui\n{"title":"T","media":{"kind":"image","src":"data:image/png;base64,AAAA"}}\n```');
assert.equal(badCard.card.media, undefined, "model never mints data URLs");
assert.match(GENUI_INSTRUCTION, /media/);

// Live/model never receives base64: compact result notes it in words.
const compact = compactToolResult({ result: "Done.", outputs: outs });
assert.ok(!JSON.stringify(compact).includes(PNG), "no base64 to model");
assert.match(JSON.stringify(compact), /shown in chat/i);
assert.match(outputNote(outs), /image/i);

// UI renders every kind calmly; screenshot path returns outputs.
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(app, /OutputPart|outputs/);
assert.match(app, /screenshotBase64/);
const view = readFileSync(new URL("../src/components/OutputView.tsx", import.meta.url), "utf8");
for (const tag of ["<img", "<video", "<audio"]) assert.ok(view.includes(tag), tag);
assert.match(view, /controls/);
assert.ok(!/autoPlay/.test(view), "never autoplay");
const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
assert.match(css, /\.output-media/);
assert.ok(!/\.output-(media|file)\s*\{[^}]*\bborder\s*:\s*\d/.test(css), "no css borders");

console.log("test-output: ok");
