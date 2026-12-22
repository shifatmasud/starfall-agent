// Mock-only calm toast tests. No DOM, network, or timers.
import assert from "node:assert/strict";
import {
  HOME_STATUS_KEY,
  MAX_TOASTS,
  classifyActivityToast,
  classifyStatusToast,
  enqueueToast,
  homeStatusOrbState,
  homeStatusText,
  isHomepageStatusSurface,
  makeToast,
  toastDurationMs,
} from "../src/toasts.ts";

// The exact status Shifat named becomes one quiet temporary popup.
assert.deepEqual(classifyStatusToast("Connectors connected."), {
  key: "connectors-connected",
  text: "Connectors connected.",
  tone: "success",
});

// Homepage status is the same calm bottom-center popup stack
// (Shifat 2026-12-21 19:03): ongoing Listening/Connecting/mic state
// is one deduped sticky popup that leaves when the state ends.
// Idle "Ready" is the absence of status, so it never pops up.
assert.equal(classifyStatusToast("Ready when you are."), null);
for (const text of [
  "Listening — 96 actions ready.",
  "Listening. Add a connector in Connectors to control your apps.",
  "Connecting voice chat…",
  "Still connecting voice chat…",
  "Allow the microphone so Starfall can hear you…",
]) {
  assert.deepEqual(classifyStatusToast(text), {
    key: HOME_STATUS_KEY, text, tone: "neutral", sticky: true,
  }, text);
}

// Derived homepage status: one plain word, Connecting wins over
// Listening, Working wins while an action runs, idle is no popup.
// Shifat 19:13: this is the Hello homepage only — never the chat
// thread or Settings, where the conversation/settings already speak.
assert.equal(homeStatusText({ onHomepage: true, listening: false, connecting: false, busy: false }), "");
assert.equal(homeStatusText({ onHomepage: true, listening: true, connecting: false, busy: false }), "Listening");
assert.equal(homeStatusText({ onHomepage: true, listening: false, connecting: true, busy: false }), "Connecting");
assert.equal(homeStatusText({ onHomepage: true, listening: true, connecting: true, busy: false }), "Connecting");
assert.equal(homeStatusText({ onHomepage: true, listening: true, connecting: false, busy: true }), "Working");
assert.equal(homeStatusText({ onHomepage: true, listening: false, connecting: false, busy: true }), "Working");
assert.equal(homeStatusText({ onHomepage: false, listening: true, connecting: false, busy: false }), "");
assert.equal(homeStatusText({ onHomepage: false, listening: false, connecting: true, busy: true }), "");
// The surface itself: Hello greeting (main, no thread) only.
assert.equal(isHomepageStatusSurface({ page: "main", messageCount: 0, userText: "", agentText: "" }), true);
assert.equal(isHomepageStatusSurface({ page: "main", messageCount: 1, userText: "", agentText: "" }), false);
assert.equal(isHomepageStatusSurface({ page: "main", messageCount: 0, userText: "hi", agentText: "" }), false);
assert.equal(isHomepageStatusSurface({ page: "main", messageCount: 0, userText: "", agentText: "hello" }), false);
assert.equal(isHomepageStatusSurface({ page: "settings", messageCount: 0, userText: "", agentText: "" }), false);

assert.equal(classifyStatusToast("Could not copy. Select the text to copy it.").tone, "error");
assert.equal(classifyStatusToast("Key saved. Tap the mic to start talking.").key, "ai-key");
assert.equal(classifyStatusToast("Paused. Tap the mic when you are ready.").tone, "neutral");

// Activity history stays complete, but only meaningful outcomes pop up.
// Conversation, planning, raw tool results, and startup noise never toast.
for (const [text, source] of [
  ["You: “hello”", "you"],
  ["Starfall: “hello”", "starfall"],
  ["Heard: “hello”", "starfall"],
  ["Planned: send message.", "starfall"],
  ["Working on: send message", "starfall"],
  ["Memory ready: 2 saved, 1 scheduled.", "memory"],
  ["Memory check: ok.", "memory"],
  ["Matched “hello” to send_message.", "starfall"],
  ["Upsy · send message: {\"ok\":true}", "mcp"],
  ["Voice chat started (96 actions ready).", "live"],
]) assert.equal(classifyActivityToast(text, source), null, text);

assert.equal(
  classifyActivityToast("Upsy connected with 96 actions.", "mcp").key,
  "connectors-connected",
);
assert.equal(
  classifyActivityToast("Upsy reconnected with 96 actions.", "mcp").key,
  "connectors-connected",
);
assert.equal(classifyActivityToast("Upsy disconnected.", "mcp").tone, "neutral");
assert.equal(classifyActivityToast("Schedule set: Tomorrow 7pm", "schedule").tone, "success");
assert.equal(classifyActivityToast("Could not start voice chat: denied", "live").tone, "error");
assert.equal(
  classifyActivityToast("Waiting for your yes: send message on Upsy", "trust-gate").tone,
  "warning",
);

// Stack is capped and newest sits at the bottom (end of render order).
let stack = [];
for (let i = 1; i <= MAX_TOASTS + 2; i++) {
  stack = enqueueToast(stack, makeToast(i, { key: `k${i}`, text: `Notice ${i}`, tone: "neutral" }));
}
assert.equal(stack.length, MAX_TOASTS);
assert.deepEqual(stack.map((t) => t.text), ["Notice 3", "Notice 4", "Notice 5"]);

// Same semantic notice replaces in place instead of stacking duplicates:
// specific connector activity is superseded by the calm generic status.
stack = enqueueToast([], makeToast(1, classifyActivityToast("Upsy connected with 96 actions.", "mcp")));
stack = enqueueToast(stack, makeToast(2, classifyStatusToast("Connectors connected.")));
assert.equal(stack.length, 1);
assert.equal(stack[0].id, 1);
assert.equal(stack[0].text, "Connectors connected.");

// Actionable notices keep their quiet action through replacement.
const retry = () => {};
stack = enqueueToast(stack, makeToast(3, {
  key: "upsy-status", text: "Could not reach Upsy.", tone: "error",
  actionLabel: "Retry", onAction: retry,
}));
assert.equal(stack.at(-1).actionLabel, "Retry");
assert.equal(stack.at(-1).onAction, retry);

// Homepage status stacks with outcomes, pinned nearest the composer,
// and outcome popups can never evict it while the mic is live.
stack = enqueueToast([], makeToast(10, classifyStatusToast("Listening — 96 actions ready.")));
assert.equal(stack[0].durationMs, 0); // sticky: no auto-dismiss timer
for (let i = 1; i <= MAX_TOASTS + 1; i++) {
  stack = enqueueToast(stack, makeToast(10 + i, { key: `o${i}`, text: `Outcome ${i}`, tone: "neutral" }));
}
assert.equal(stack.length, MAX_TOASTS);
assert.deepEqual(stack.map((t) => t.text), ["Outcome 3", "Outcome 4", "Listening — 96 actions ready."]);
// A status change updates the same popup in place, never a second one.
stack = enqueueToast(stack, makeToast(99, { key: HOME_STATUS_KEY, text: "Working", tone: "neutral", sticky: true }));
assert.equal(stack.filter((t) => t.key === HOME_STATUS_KEY).length, 1);
assert.equal(stack.at(-1).text, "Working");
assert.equal(stack.at(-1).id, 10);

// Dwell is temporary, longer only when the words need reading time.
assert.ok(toastDurationMs("Connectors connected.", "success") >= 3200);
assert.ok(toastDurationMs("Connectors connected.", "success") <= 5200);
assert.ok(toastDurationMs("Could not start voice chat. Check your AI key and connection, then try again.", "error") > toastDurationMs("Stopped.", "neutral"));
assert.ok(toastDurationMs("x".repeat(400), "error") <= 9000);

// The screenshot duplicate: status wording mentioned the AI key while
// activity wording did not, giving one voice failure two toast keys.
stack = enqueueToast([], makeToast(200,
  classifyStatusToast("Could not start voice chat: raw. Check your AI key and connection, then try again.")));
stack = enqueueToast(stack, makeToast(201,
  classifyActivityToast("Could not start voice chat: raw", "live")));
assert.equal(stack.length, 1);
assert.equal(stack[0].key, "voice-status");
assert.equal(
  classifyStatusToast("Voice could not start. Reload Starfall, then tap the mic again.").key,
  "voice-status",
);


// Libraries.dev Thinking Orbs adaptation: only ongoing home status gets
// one quiet orb; outcomes/errors/idle never animate.
assert.equal(homeStatusOrbState("Working"), "working");
assert.equal(homeStatusOrbState("Connecting"), "connecting");
assert.equal(homeStatusOrbState("Connecting voice chat…"), "connecting");
assert.equal(homeStatusOrbState("Listening — 96 actions ready."), "listening");
assert.equal(homeStatusOrbState("Connectors connected."), null);
assert.equal(homeStatusOrbState("Could not start voice chat."), null);
assert.equal(homeStatusOrbState(""), null);

console.log("toast mock tests passed (64)");
