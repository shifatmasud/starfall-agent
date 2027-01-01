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

// Other-user e2e fix (2027-01-01): cron/enable failure after the home
// is created must NOT fail the whole provision; it returns a warning
// the handoff page shows honestly. Subdomain candidates include an
// account-derived suffix so a taken email-name does not dead-end.
{
  const seen = [];
  const fetchFn2 = async (url, init = {}) => {
    const u = String(url); seen.push(u);
    const json = (result) => new Response(JSON.stringify({ success: true, result }), { headers: { "Content-Type": "application/json" } });
    if (u.endsWith("/settings")) return new Response(JSON.stringify({success:false,errors:[{message:"not found"}]}),{status:404,headers:{"Content-Type":"application/json"}});
    if (u.endsWith("assets-upload-session")) return json({ jwt: "up-jwt", buckets: [] });
    if (u.endsWith("/workers/subdomain") && (init.method ?? "GET") === "GET")
      return new Response(JSON.stringify({success:false,errors:[{message:"none"}]}),{status:404,headers:{"Content-Type":"application/json"}});
    if (u.endsWith("/workers/subdomain")) {
      const cand = JSON.parse(init.body).subdomain;
      if (!cand.includes("acct99")) return new Response(JSON.stringify({success:false,errors:[{message:"taken"}]}),{status:400,headers:{"Content-Type":"application/json"}});
      return json({ subdomain: cand });
    }
    if (u.endsWith("/schedules")) return new Response(JSON.stringify({success:false,errors:[{message:"cron denied"}]}),{status:403,headers:{"Content-Type":"application/json"}});
    return json({});
  };
  const out2 = await provisionOwnStarfall({
    accountId: "acct99xyz", email: "taken@example.com", accessToken: "tok", fetchFn: fetchFn2, randomSecret: () => "sec",
    release: { version: "1", workerJs: "export default{}", assets: [] },
  });
  assert.match(out2.url, /taken-acct99\.workers\.dev$/);
  assert.deepEqual(out2.warnings, ["cron"]);
  console.log("provision cron-warning + subdomain suffix ok");
}

// _headers 404 (2027-01-01 real other-user provision): Cloudflare
// serves _headers/_redirects as config, never as fetchable assets, so
// loadAsset 404s on them. Release inlines their content (base64);
// provision must use inline content and never fetch those paths.
{
  const fetched = [];
  const fetchFn3 = async (url, init = {}) => {
    const json = (result) => new Response(JSON.stringify({ success: true, result }), { headers: { "Content-Type": "application/json" } });
    if (String(url).endsWith("/settings")) return new Response(JSON.stringify({success:false,errors:[{message:"not found"}]}),{status:404,headers:{"Content-Type":"application/json"}});
    if (String(url).endsWith("assets-upload-session")) return json({ jwt: "up-jwt", buckets: [["hh","h1"]] });
    if (String(url).includes("assets/upload")) return json({ jwt: "done-jwt" });
    if (String(url).endsWith("/workers/subdomain")) return json({ subdomain: "user2" });
    return json({});
  };
  const headersB64 = Buffer.from("/assets/*\n  Cache-Control: public\n").toString("base64");
  const out3 = await provisionOwnStarfall({
    accountId: "acct2", email: "u@x", accessToken: "tok", fetchFn: fetchFn3, randomSecret: () => "sec",
    release: { version: "1", workerJs: "export default{}", assets: [
      { path: "/_headers", hash: "hh", size: 31, type: "application/octet-stream", base64: headersB64 },
      { path: "/index.html", hash: "h1", size: 3, type: "text/html" },
    ] },
    loadAsset: async (a) => { fetched.push(a.path); if (a.path === "/_headers") throw new Error("asset /_headers 404"); return new Blob(["abc"]); },
  });
  assert.equal(out3.url, "https://starfall.user2.workers.dev");
  assert.deepEqual(fetched, ["/index.html"], "inline _headers must not be fetched");
  console.log("provision inline _headers ok");
}
