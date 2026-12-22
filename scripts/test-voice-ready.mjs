// Mock-only voice/text design tests (Shifat, 2026-12-22 09:25 Dhaka):
// text must never need the voice button or a Live session; voice is
// ready automatically from the start as far as browser permission
// allows. No mic, network, or API key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  decideVoiceAutoStart,
  textSendRoute,
  VOICE_READY_COPY,
} from "../src/voice-ready.ts";

// --- Voice auto-ready states -------------------------------------------
// Permission already granted + key saved: voice starts by itself on
// load/reload/return. No tap, no voice button.
assert.equal(decideVoiceAutoStart({
  keyReady: true, micPermission: "granted", userPaused: false, hasGesture: false,
}), "auto-start");
// First visit (permission not asked yet): browser needs one gesture.
// Any first tap/keypress arms voice — never specifically the mic button.
assert.equal(decideVoiceAutoStart({
  keyReady: true, micPermission: "prompt", userPaused: false, hasGesture: false,
}), "wait-gesture");
assert.equal(decideVoiceAutoStart({
  keyReady: true, micPermission: "prompt", userPaused: false, hasGesture: true,
}), "auto-start");
// Unknown permission API (Safari): same one-gesture arming, never a
// surprise permission prompt on load.
assert.equal(decideVoiceAutoStart({
  keyReady: true, micPermission: "unknown", userPaused: false, hasGesture: false,
}), "wait-gesture");
// Denied: plain recovery, typing keeps working, no retry loop.
assert.equal(decideVoiceAutoStart({
  keyReady: true, micPermission: "denied", userPaused: false, hasGesture: true,
}), "denied");
// The person paused voice themselves: auto-ready must respect that
// until they explicitly start again.
assert.equal(decideVoiceAutoStart({
  keyReady: true, micPermission: "granted", userPaused: true, hasGesture: true,
}), "paused");
// No key: no Live auto-start (demo stays manual), text still routes.
assert.equal(decideVoiceAutoStart({
  keyReady: false, micPermission: "granted", userPaused: false, hasGesture: true,
}), "no-key");

// --- Text route: never needs voice --------------------------------------
// Typed with a key while Live is off: dispatcher + text reply lane.
// It must NOT start Live / ask for the mic.
assert.equal(textSendRoute({ liveOpen: false, keyReady: true }), "typed-pipeline");
assert.equal(textSendRoute({ liveOpen: true, keyReady: true }), "live");
assert.equal(textSendRoute({ liveOpen: false, keyReady: false }), "demo");

// --- Copy guards ---------------------------------------------------------
assert.match(VOICE_READY_COPY.denied, /microphone is blocked/i);
assert.match(VOICE_READY_COPY.denied, /typing still works/i);
assert.doesNotMatch(VOICE_READY_COPY.denied, /tap the mic/i);

// --- Source guards: the old design must not come back -------------------
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
// Typed conversation must not auto-start Live (that was the mic trap).
assert.doesNotMatch(app, /pendingTypedRef\.current = text;\s*void startLiveRef/);
// Attachments must not tell the person to tap the mic.
assert.doesNotMatch(app, /Tap the mic to start voice chat/);
// Voice auto-ready is wired on load.
assert.match(app, /decideVoiceAutoStart/);
assert.match(app, /textReply/);

console.log("test-voice-ready: ok");
