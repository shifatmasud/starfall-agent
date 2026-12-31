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
console.log("ai settings ok");
