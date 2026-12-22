// Gemini Live session resumption + context compression (2026-12-22):
// connection dies ~10min, audio session 15min without compression.
// Starfall must reconnect transparently with the resumption handle and
// never tell the person to tap again for a routine socket rotation.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildLiveSetup } from "../src/live-config.ts";

const base = {
  voice: "Nika", thinking: "LOW",
  systemInstruction: "memory first", declarations: [],
};

// Fresh session: resumption enabled (empty config), compression on.
const fresh = buildLiveSetup(base).setup;
assert.deepEqual(fresh.sessionResumption, {});
assert.deepEqual(fresh.contextWindowCompression, { slidingWindow: {} });

// Resumed session: latest handle rides the setup, compression stays on.
const resumed = buildLiveSetup({ ...base, resumeHandle: "handle-123" }).setup;
assert.deepEqual(resumed.sessionResumption, { handle: "handle-123" });
assert.deepEqual(resumed.contextWindowCompression, { slidingWindow: {} });
// Memory-first instruction and voice survive the reconnect unchanged.
assert.equal(resumed.systemInstruction.parts[0].text, "memory first");
assert.equal(
  resumed.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName,
  "Nika",
);

const live = readFileSync(new URL("../src/live.ts", import.meta.url), "utf8");
// Handle captured only when resumable; goAway triggers quiet reconnect,
// never the old "tap again" dead end for routine rotation.
assert.match(live, /sessionResumptionUpdate/);
assert.match(live, /resumable/);
assert.match(live, /newHandle/);
assert.doesNotMatch(live, /Voice chat is ending soon\. Tap the voice button/);
// Reconnect is bounded (no infinite loop) and single-flight.
assert.match(live, /MAX_RESUME_ATTEMPTS/);
assert.match(live, /resuming/);
// Fresh token on reconnect (server key never reaches the browser).
assert.match(live, /refreshToken/);
// Mic/playback survive: reconnect swaps only the socket.
assert.doesNotMatch(live, /reconnect[\s\S]{0,200}startMic/);

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(app, /refreshToken/);
assert.match(app, /fetchLiveToken/);

console.log("test-live-resume: ok");
