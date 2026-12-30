// Voice/text design (Shifat, 2026-12-22 09:41 Dhaka): voice ONLY
// when the voice button is tapped — no auto-ready. Text never needs
// voice. No mic, network, or API key in this test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { decideVoiceStart, textSendRoute, VOICE_COPY } from "../src/voice-ready.ts";

assert.equal(decideVoiceStart({ tappedVoiceButton: true }), "start");
assert.equal(decideVoiceStart({ tappedVoiceButton: false }), "wait-tap");

// Text route: never needs voice / Live / mic.
assert.equal(textSendRoute({ liveOpen: false, keyReady: true }), "typed-pipeline");
assert.equal(textSendRoute({ liveOpen: true, keyReady: true }), "live");
assert.equal(textSendRoute({ liveOpen: false, keyReady: false }), "demo");

assert.match(VOICE_COPY.denied, /microphone is blocked/i);
assert.match(VOICE_COPY.denied, /typing still works/i);
assert.match(VOICE_COPY.tapToTalk, /tap the voice button/i);

// Source guards: auto-ready must not come back.
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.doesNotMatch(app, /decideVoiceAutoStart|tryAutoStart|VOICE_READY_COPY/);
assert.doesNotMatch(app, /Tap anywhere once and just speak/);
assert.doesNotMatch(app, /pendingTypedRef\.current = text;\s*void startLiveRef/);
assert.match(app, /textReply/);

// Connection root-cause guards (2026-12-22 09:41): Connecting shows
// before the token fetch, token fetch is bounded with a plain error,
// and the ephemeral WebSocket uses v1beta (same surface that mints it).
const live = readFileSync(new URL("../src/live.ts", import.meta.url), "utf8");
const gemini = readFileSync(new URL("../src/gemini.ts", import.meta.url), "utf8");
assert.match(app, /setLiveState\("connecting"\);[\s\S]{0,600}liveTokenPrewarmRef\.current!\.take\(\)/);
// Prewarm only when the primary button is Talk: typed text or an
// attachment makes it Send (hasSendable), so no voice warm-up then.
assert.match(app, /onPointerDown=\{\(\) => \{ if \(!hasSendable && liveState === "off"\) void liveTokenPrewarmRef\.current\?\.warm\(\); \}\}/);
assert.match(gemini, /fetchWithTimeout\("\/api\/gemini\?action=live-token"/);
assert.match(live, /v1beta\.GenerativeService\.BidiGenerateContentConstrained/);
assert.doesNotMatch(live, /v1alpha\.GenerativeService\.BidiGenerateContentConstrained/);
assert.match(live, /contextUpdate: \{\s*tools: \{ tools:/);
assert.doesNotMatch(live, /reconnects by itself/);

console.log("test-voice-ready: ok");
