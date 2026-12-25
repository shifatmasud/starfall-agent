import assert from "node:assert/strict";
// Handoff login must be idempotent: prefetch / double-hit / refresh of
// the entry->home link re-issues the session instead of burning the
// nonce and stranding the user on raw JSON (2026-12-25 login bug).
process.env.STARFALL_STORE = "memory";
process.env.AUTH_SECRET = "test-auth-secret";
process.env.HANDOFF_SECRET = "test-handoff-secret";
process.env.STARFALL_ENTRY_URL = "https://starfall.page";
const { createHandoffToken, verifyHandoffToken } = await import("../api/_handoff.ts");
const { handoff } = await import("../api/auth/_cloudflare.ts");
const user = { sub: "s1", login: "u@x", name: "U", avatar: "", email: "u@x", accountId: "acct1" };
const tok = await createHandoffToken("test-handoff-secret", user);
const hit = () => handoff(new Request(`https://home.example/api/auth/handoff?t=${encodeURIComponent(tok)}`));
const first = await hit();
assert.equal(first.status, 302, "first handoff redirects home");
assert.match(first.headers.get("set-cookie") ?? "", /starfall_session=/);
// Prefetch burned it / user refreshed / back button: same link again
// within its lifetime must sign in again, never "already used" JSON.
const second = await hit();
assert.equal(second.status, 302, "replay within lifetime re-issues session");
assert.match(second.headers.get("set-cookie") ?? "", /starfall_session=/);
// Bad/expired link: plain HTML retry page with a way back, never JSON.
const bad = await handoff(new Request("https://home.example/api/auth/handoff?t=bad.token"));
assert.match(bad.headers.get("content-type") ?? "", /text\/html/);
const badBody = await bad.text();
assert.doesNotMatch(badBody, /^\s*\{/);
assert.match(badBody, /starfall\.page\/api\/auth\/cloudflare\?next=provision/, "retry goes to entry Create flow");
// Already signed in + stale link: just go home.
const cookie = (first.headers.get("set-cookie") ?? "").split(";")[0];
const stale = await handoff(new Request("https://home.example/api/auth/handoff?t=bad.token", { headers: { cookie } }));
assert.equal(stale.status, 302, "signed-in stale link goes home");
// Token lifetime tolerates slow consent/provision + small clock skew.
const p = await verifyHandoffToken("test-handoff-secret", tok);
assert.ok(p.exp - Date.now() > 10 * 60_000, "handoff TTL at least 10 minutes");
console.log("handoff idempotent ok");
