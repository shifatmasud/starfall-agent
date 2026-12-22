import assert from "node:assert";
const { provisionOwnStarfall, provisionMetadata, PROVISION_SCOPES } = await import("../api/_provision.ts");
const { starfallMode } = await import("../api/_owner.ts");
assert.equal(starfallMode({}), "owner");
assert.equal(starfallMode({ STARFALL_MODE: "entry" }), "entry");
assert.equal(PROVISION_SCOPES, "account-settings.read workers-scripts.admin");
assert.doesNotMatch(PROVISION_SCOPES, /offline_access/);
const meta = provisionMetadata({ assetsJwt: "jwt", accountId: "acct1", email: "u@x", secrets: { AUTH_SECRET: "s" } });
assert.equal(meta.bindings.find(b => b.name === "STARFALL_MODE").text, "owner");
assert.deepEqual(meta.bindings.find(b => b.name === "BROWSER"), { type: "browser", name: "BROWSER" });
assert.equal(meta.migrations.new_sqlite_classes[0], "StarfallOwner");
const calls = [];
const fetchFn = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method ?? "GET", auth: init.headers?.Authorization });
  const json = (result) => new Response(JSON.stringify({ success: true, result }), { headers: { "Content-Type": "application/json" } });
  if (String(url).endsWith("/settings")) return new Response(JSON.stringify({success:false,errors:[{message:"not found"}]}),{status:404,headers:{"Content-Type":"application/json"}});
  if (String(url).endsWith("assets-upload-session")) return json({ jwt: "up-jwt", buckets: [["h1"]] });
  if (String(url).includes("assets/upload")) return json({ jwt: "done-jwt" });
  if (String(url).endsWith("/workers/subdomain")) return json({ subdomain: "user1" });
  return json({});
};
const out = await provisionOwnStarfall({
  accountId: "acct1", email: "u@x", accessToken: "tok", fetchFn, randomSecret: () => "sec",
  release: { version: "1", workerJs: "export default{}", assets: [{ path: "/index.html", hash: "h1", size: 3, type: "text/html", base64: "YWJj" }] },
});
assert.equal(out.url, "https://starfall.user1.workers.dev");
assert.ok(calls.every(c => c.url.includes("/accounts/acct1/")), "all calls on user account");
assert.ok(calls.some(c => c.method === "PUT" && c.url.endsWith("/workers/scripts/starfall")));
assert.ok(calls.some(c => c.url.endsWith("/schedules")));
console.log("provision ok");

// Update path: existing home preserves secrets, fresh handoff only.
const metaUp = provisionMetadata({ assetsJwt: "jwt", accountId: "acct1", email: "u@x", secrets: { HANDOFF_SECRET: "h" }, update: true });
assert.deepEqual(metaUp.keep_bindings, ["secret_text"]);
assert.equal(metaUp.migrations, undefined);
const { createHandoffToken, verifyHandoffToken } = await import("../api/_handoff.ts");
const tok = await createHandoffToken("hs", { sub: "s", login: "u@x", name: "U", avatar: "", email: "u@x", accountId: "acct1" });
assert.equal((await verifyHandoffToken("hs", tok)).sub, "s");
assert.equal(await verifyHandoffToken("wrong", tok), null);
console.log("provision update+handoff ok");
