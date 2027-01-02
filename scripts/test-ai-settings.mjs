import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { GEMINI_MODELS, sanitizeAiSettings, geminiGeneration, chatgptParams } from "../api/_ai-settings.ts";
import { sanitizeCloudPrefs } from "../src/cloud-prefs.ts";

assert.ok(GEMINI_MODELS.length >= 2);
const s = sanitizeAiSettings({ geminiModel:"evil", geminiCreativity:"wild", geminiLength:"huge", chatgptModel:"gpt-x", chatgptReasoning:"max", chatgptLength:"long" });
assert.equal(s.geminiModel, GEMINI_MODELS[0].id);
assert.equal(s.geminiCreativity, "balanced");
assert.equal(s.geminiLength, "normal");
assert.equal(s.chatgptModel, "gpt-x");
assert.equal(s.chatgptReasoning, "medium");
assert.deepEqual(geminiGeneration(s), { temperature:0.7, maxOutputTokens:1024 });
assert.deepEqual(chatgptParams(s), { reasoning:{effort:"medium"}, text:{verbosity:"high"} });
const prefs = sanitizeCloudPrefs({ ai:s, updatedAt:5 });
assert.deepEqual(prefs.ai, s);
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
for (const label of ["Gemini model","Voice","Thinking","Creativity","Gemini reply length","ChatGPT model","Reasoning","ChatGPT reply length"]) assert.ok(app.includes(label), label);
// AI key save/remove honesty (audit 2027-01-02): every /api/gemini call
// carries a deadline, save/remove are single-flight, and a failed
// server remove is never reported as removed.
const gemini = readFileSync(new URL("../src/gemini.ts", import.meta.url), "utf8");
assert.ok(!/await fetch\("\/api\/gemini"/.test(gemini), "no unbounded /api/gemini fetch");
assert.ok(gemini.includes("Promise<boolean>"), "removeServerKey reports confirmation");
assert.ok(app.includes("if (keyBusyRef.current) return false;"), "save single-flight");
assert.ok(app.includes("It is still saved; try again in a moment."), "honest remove failure");
// Paste fields lock while their save/connect is in flight: a newer key
// pasted mid-check was wiped by the old key's success clearing the field.
assert.ok(app.includes("disabled={keyBusy}"), "key field locked while checking");
assert.ok(app.includes("disabled={Boolean(chatgptBusy)}"), "chatgpt paste locked while connecting");
const input = readFileSync(new URL("../src/components/core/Input.tsx", import.meta.url), "utf8");
assert.ok(input.includes("disabled={disabled}"), "ShadeInput disabled passthrough");
// MCP key list loads are latest-wins (audit 2027-01-02): a stale
// reload landing after a revoke resurrected the revoked key row.
assert.ok(app.includes("const seq = ++mcpKeysLoadSeqRef.current;"), "mcp keys load sequence");
assert.ok(app.includes("if (seq !== mcpKeysLoadSeqRef.current) return;"), "stale mcp keys load dropped");
assert.ok(app.includes("if (seq === mcpKeysLoadSeqRef.current) setMcpKeysError(true);"), "stale load failure silent");
console.log("ai settings ok");
