import assert from "node:assert/strict";
import { buildGeminiContents, geminiTextReply } from "../api/_gemini-text.ts";

// Thread ending in a user turn + model_ask appending another user turn
// must merge: Google contents alternate user/model, empty parts dropped.
const contents = buildGeminiContents(
  [
    { role: "assistant", text: "leading reply with no user turn" },
    { role: "user", text: "first" },
    { role: "user", text: "  " },
    { role: "assistant", text: "answer" },
    { role: "user", text: "Bhujj" },
  ],
  [{ text: "meaningful question" }],
);
assert.deepEqual(contents.map((c) => c.role), ["user", "model", "user"]);
assert.match(contents[2].parts[0].text, /Bhujj\n\nmeaningful question/);

const ok = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const replyBody = (text) => ({ candidates: [{ finishReason: "STOP", content: { parts: [{ text }] } }] });

// MAX_TOKENS with no text (thinking ate the budget) retries once bigger.
{
  const seen = [];
  const out = await geminiTextReply({
    key: "k", model: "gemini-flash-latest", system: "s", contents,
    generation: { temperature: 0.7, maxOutputTokens: 512 },
    fetchImpl: async (_url, init) => {
      seen.push(JSON.parse(init.body).generationConfig.maxOutputTokens);
      return seen.length === 1
        ? ok({ candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }] })
        : ok(replyBody("hello"));
    },
  });
  assert.equal(out.reply, "hello");
  assert.ok(seen[0] >= 2048, `floor for thinking+reply, got ${seen[0]}`);
  assert.ok(seen[1] > seen[0], "retry grows token budget");
}

// Transient Google 503 retries once, then succeeds.
{
  let calls = 0;
  const out = await geminiTextReply({
    key: "k", model: "m", system: "s", contents, generation: {},
    fetchImpl: async () => (++calls === 1
      ? ok({ error: { status: "UNAVAILABLE" } }, 503)
      : ok(replyBody("back"))),
  });
  assert.equal(out.reply, "back");
  assert.equal(calls, 2);
}

// Quota is a plain 429 (no Sentry 502 noise), key/model is a plain 400,
// safety block is a plain 400 — each naming the safe upstream status.
for (const [upstream, want, pattern] of [
  [429, 429, /quota|rate/i],
  [403, 400, /key|model/i],
  [404, 400, /model/i],
]) {
  const out = await geminiTextReply({
    key: "k", model: "m", system: "s", contents, generation: {},
    fetchImpl: async () => ok({ error: { status: "X", message: "secret-ish detail" } }, upstream),
  });
  assert.equal(out.status, want, `upstream ${upstream}`);
  assert.match(out.error, pattern);
  assert.ok(!out.error.includes("secret-ish"), "never echo Google body");
}
{
  const out = await geminiTextReply({
    key: "k", model: "m", system: "s", contents, generation: {},
    fetchImpl: async () => ok({ promptFeedback: { blockReason: "SAFETY" } }),
  });
  assert.equal(out.status, 400);
  assert.match(out.error, /rephrase/i);
}

// Network failure after one retry is a real 502 (Sentry-worthy).
{
  let calls = 0;
  const out = await geminiTextReply({
    key: "k", model: "m", system: "s", contents, generation: {},
    fetchImpl: async () => { calls++; throw new Error("down"); },
  });
  assert.equal(out.status, 502);
  assert.equal(calls, 2);
}
console.log("gemini text ok");
