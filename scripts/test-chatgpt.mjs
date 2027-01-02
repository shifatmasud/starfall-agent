import assert from "node:assert";
const {
  buildAuthorizeUrl, parseResponsesStream, chatgptErrorMessage,
  CHATGPT_REDIRECT_URI, parseChatgptCallback, chatgptNoteMessage,
  pickModel, hasPlanScope, CHATGPT_SCOPES,
} = await import("../api/_chatgpt.ts");

// Authorize URL: dynamic registration first time, exact scopes/resource
const u = new URL(buildAuthorizeUrl({
  clientId: "dynamic_agent_client", hostId: "urn:uuid:abc",
  redirectUri: CHATGPT_REDIRECT_URI,
  state: "s1", nonce: "n1", codeChallenge: "cc1",
}));
assert.equal(u.origin + u.pathname, "https://auth.openai.com/api/accounts/authorize");
assert.equal(u.searchParams.get("client_id"), "dynamic_agent_client");
assert.equal(u.searchParams.get("agent_name_hint"), "Starfall");
assert.equal(u.searchParams.get("ext_agent_host_id"), "urn:uuid:abc");
assert.equal(u.searchParams.get("scope"), CHATGPT_SCOPES);
assert.match(CHATGPT_SCOPES, /chatgpt\.tokens\.use\.direct/);
assert.equal(u.searchParams.get("resource"), "https://api.openai.com/v1");
assert.equal(u.searchParams.get("code_challenge_method"), "S256");
// Reauthorization: issued client, no agent_name_hint
const u2 = new URL(buildAuthorizeUrl({
  clientId: "oaiapp_x", hostId: "urn:uuid:abc",
  redirectUri: CHATGPT_REDIRECT_URI,
  state: "s", nonce: "n", codeChallenge: "c",
}));
assert.equal(u2.searchParams.get("agent_name_hint"), null);

// Scope gate: identity alone never authorizes plan usage
assert.equal(hasPlanScope("openid profile email"), false);
assert.equal(hasPlanScope("openid chatgpt.tokens.use.direct"), true);

// Model picker: visibility=list only, server order preserved
assert.equal(pickModel({ models: [
  { slug: "hidden", visibility: "hide" },
  { slug: "gpt-x", display_name: "GPT X", visibility: "list" },
] }).slug, "gpt-x");
assert.equal(pickModel({ models: [] }), null);

// SSE stream: deltas join, completed required
const sse = [
  'data: {"type":"response.output_text.delta","delta":"Hel"}',
  'data: {"type":"response.output_text.delta","delta":"lo"}',
  'data: {"type":"response.completed"}',
  "data: [DONE]",
].join("\n\n");
assert.deepEqual(parseResponsesStream(sse), { text: "Hello", completed: true, errorCode: "" });
const failed = parseResponsesStream(
  'data: {"type":"response.failed","response":{"error":{"code":"subscription_sharing_usage_limit_exceeded"}}}');
assert.equal(failed.completed, false);
assert.equal(failed.errorCode, "subscription_sharing_usage_limit_exceeded");

// Plain errors, no retry loops for ineligible/limit
assert.match(chatgptErrorMessage("subscription_sharing_user_not_eligible"), /Plus or Pro/);
assert.match(chatgptErrorMessage("subscription_sharing_usage_limit_exceeded"), /limit/);
assert.match(chatgptErrorMessage("whatever"), /could not answer/);
// Loopback only: hosted redirect_uri = raw JSON invalid_request (RCA)
assert.equal(CHATGPT_REDIRECT_URI, "http://127.0.0.1:1455/auth/callback");
assert.equal(u.searchParams.get("redirect_uri"), CHATGPT_REDIRECT_URI);
assert.deepEqual(
  parseChatgptCallback("http://127.0.0.1:1455/auth/callback?code=c1&state=s1&client_id=oaiapp_x"),
  { code: "c1", state: "s1", clientId: "oaiapp_x", error: "" });
assert.equal(parseChatgptCallback("https://starfall.example/api/chatgpt/callback?code=c"), null);
assert.equal(parseChatgptCallback("not a url"), null);
assert.match(chatgptNoteMessage("paste"), /127\.0\.0\.1/);
assert.match(chatgptNoteMessage("expired"), /expired/);
// Own plan = own credit, like BYOK Gemini key: hosted (Google
// sign-in) users must reach start/complete/status. The hosted-cap
// block made Continue fail with a generic toast for every Google
// user, owner included (real Galaxy, 2027-01-02).
import { readFileSync } from "node:fs";
const chatgptApi = readFileSync(new URL("../api/chatgpt.ts", import.meta.url), "utf8");
assert.doesNotMatch(chatgptApi, /hosted-cap|HOSTED_CAP/, "ChatGPT own-plan lane must not be hosted-capped");
const appSrc = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
assert.match(appSrc, /d\?\.error/, "start failure must surface the server reason, not only a generic toast");
// Functional audit 2027-01-02 (headless seeded mock): start hung 20s+
// with no word and a 503 disconnect still claimed "disconnected".
// Every ChatGPT action needs a hard deadline, single-flight busy, and
// disconnect must check the response before claiming success.
for (const route of ["/api/chatgpt/start", "/api/chatgpt/complete"]) {
  assert.match(appSrc, new RegExp(`fetchWithTimeout\\("${route.replaceAll("/", "\\/")}"`),
    `${route} must go through fetchWithTimeout (no hang without deadline)`);
}
assert.match(appSrc, /fetchWithTimeout\("\/api\/chatgpt", \{ method: "DELETE" \}/,
  "disconnect must go through fetchWithTimeout");
assert.match(appSrc, /if \(!r\.ok\) throw new Error\("disconnect failed"\)/,
  "disconnect must not claim success on a failed response");
assert.match(appSrc, /still connected; try again/,
  "failed disconnect must say it is still connected");
// Functional audit 2027-01-02 18:13 (headless seeded, window.open
// blocked): the async start fetch loses the tap's popup permission,
// so window.open can return null — words must not claim a new tab
// that does not exist, and a direct-tap sign-in button must appear.
assert.match(appSrc, /const opened = window\.open\(d\.authorizeUrl/,
  "start must check whether the sign-in tab actually opened");
assert.match(appSrc, /blocked the ChatGPT sign-in tab/,
  "blocked popup must be named honestly, never claimed as a new tab");
assert.match(appSrc, /data-chatgpt-action="open-signin"/,
  "blocked popup must offer a direct-tap Open ChatGPT sign-in button");
assert.match(appSrc, /window\.open\(chatgptAuthorizeUrl/,
  "the direct-tap button must open the kept sign-in address");
// Functional audit 2027-01-02 20:05 (headless seeded): disconnect
// fail/hang/retry were honest, but the busy guard was state-only —
// a same-tick double dispatch sent two DELETEs (the keyBusyRef class
// already fixed for key save) — and no ChatGPT button ever said it
// was working: Disconnect sat dimmed with a static label for the
// whole 20s deadline, Finish for up to 45s. One action at a time
// needs a ref guard, and the working button needs its busy word
// (Checking…/Removing…/Upsy Disconnecting… pattern), naming only
// the action actually running.
assert.match(appSrc, /chatgptBusyRef/,
  "ChatGPT busy guard must be a ref, not state alone");
assert.match(appSrc, /if \(chatgptBusyRef\.current\) return;/,
  "ChatGPT actions must check the ref guard before firing");
for (const word of ["Disconnecting…", "Starting…", "Connecting…"]) {
  assert.ok(appSrc.includes(word), `busy word ${word} must exist`);
}
assert.match(appSrc, /chatgptBusy === "disconnect" \? "Disconnecting…"/,
  "Disconnect must say Disconnecting… while its DELETE runs");
assert.match(appSrc, /chatgptBusy === "complete" \? "Connecting…"/,
  "Finish must say Connecting… while the exchange runs");
console.log("test-chatgpt: ok");
