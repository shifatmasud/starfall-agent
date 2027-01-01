// Hosted home: Cloudflare login identity, tenant isolation, owner untouched.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.AUTH_SECRET = "test-secret-hosted";
process.env.STARFALL_STORE = "memory";
const { hostedEnabled, hostedAllowed, tenantNameFor } = await import("../api/_hosted.ts");
const { isDeploymentOwner, isHostedUser } = await import("../api/_owner.ts");
const { sessionCookie, readSession } = await import("../api/_auth.ts");
const { createMemoryVault, runWithVault, get, put } = await import("../api/_store.ts");

// Fail closed: hosted tenants only when explicitly enabled, never entry.
assert.equal(hostedEnabled({}), false);
assert.equal(hostedEnabled({ STARFALL_HOSTED_ENABLED: "1" }), true);
assert.equal(hostedEnabled({ STARFALL_HOSTED_ENABLED: "1", STARFALL_MODE: "entry" }), false);
// Invite cap: allowlist when set, plain deny outside it.
assert.equal(hostedAllowed("a@x.com", { STARFALL_HOSTED_ALLOWLIST: "a@x.com,b@x.com" }), true);
assert.equal(hostedAllowed("c@x.com", { STARFALL_HOSTED_ALLOWLIST: "a@x.com" }), false);
assert.equal(hostedAllowed("c@x.com", {}), true);

// Cloudflare hosted session is tenant, never deployment owner.
const g = { sub: "cf-sub", login: "other@x.com", name: "", avatar: "", email: "other@x.com", accountId: "acct-other", provider: "cloudflare", hosted: true };
assert.equal(isHostedUser(g), true);
assert.equal(isDeploymentOwner(g, { STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID: "acct-owner" }), false);
assert.equal(tenantNameFor(g), "hosted:cf:acct-other");
assert.equal(tenantNameFor({ ...g, accountId: "acct-two" }), "hosted:cf:acct-two");
assert.equal(tenantNameFor({ ...g, hosted: false }), "owner");
assert.equal(tenantNameFor(null), "owner");

// Session round-trip keeps provider/hosted.
const cookie = await sessionCookie(g);
const req = new Request("https://starfall.page/", { headers: { cookie: cookie.split(";")[0] } });
const back = await readSession(req);
assert.equal(back.provider, "cloudflare"); assert.equal(back.accountId, "acct-other"); assert.equal(back.hosted, true);

// Isolation by construction: separate tenant vaults, same keys.
const ownerVault = createMemoryVault(); const tenantVault = createMemoryVault();
await runWithVault(ownerVault, () => put("accounts/owner.json", "OWNER-DATA"));
await runWithVault(tenantVault, async () => {
  assert.equal(await get("accounts/owner.json"), null, "tenant cannot read owner vault");
  await put("accounts/cf-sub.json", "TENANT-DATA");
});
await runWithVault(ownerVault, async () => assert.equal(await get("accounts/cf-sub.json"), null));

// Wiring: worker routes hosted CF session to tenant DO; gate primary
// is Cloudflare sign-in; self-host provision stays optional path.
const worker = readFileSync(new URL("../cloudflare/worker.ts", import.meta.url), "utf8");
assert.match(worker, /tenantNameFor/, "worker tenant routing");
assert.match(worker, /GOOGLE_OAUTH_CLIENT_ID/, "google secret bound");
const gate = readFileSync(new URL("../src/components/AuthGate.tsx", import.meta.url), "utf8");
assert.match(gate, /Continue with Google/, "Google hosted primary");
assert.match(gate, /Sign in with Cloudflare/, "CF fallback/owner");
const cf = readFileSync(new URL("../api/auth/_cloudflare.ts", import.meta.url), "utf8");
assert.match(cf, /hosted: true/, "non-owner CF login becomes hosted tenant");
assert.match(cf, /account-settings\.read/, "login scope only, no Workers scope");
const acct = readFileSync(new URL("../api/account.ts", import.meta.url), "utf8");
assert.match(acct, /next\.schedules = \[\]; next\.connectors = \[\]/, "hosted schedules/connectors stripped");
const gem = readFileSync(new URL("../api/gemini.ts", import.meta.url), "utf8");
assert.ok(!/process\.env\.(GEMINI|GOOGLE)_API_KEY/.test(gem), "no platform Gemini key fallback");
console.log("hosted-home: all passed");

// Google hosted session: tenant by sub, never owner, real name/photo kept.
const gu={sub:"g-sub",login:"person@gmail.com",name:"Real Person",avatar:"https://lh3.googleusercontent.com/a/photo",email:"person@gmail.com",provider:"google",hosted:true};
assert.equal(isHostedUser(gu),true);
assert.equal(isDeploymentOwner(gu,{STARFALL_OWNER_EMAIL:"person@gmail.com"}),false);
assert.equal(tenantNameFor(gu),"hosted:google:g-sub");
const gcookie=await sessionCookie(gu);
const gback=await readSession(new Request("https://starfall.page/",{headers:{cookie:gcookie.split(";")[0]}}));
assert.equal(gback.provider,"google");assert.equal(gback.name,"Real Person");assert.match(gback.avatar,/googleusercontent/);
const google=readFileSync(new URL("../api/auth/_google.ts",import.meta.url),"utf8");
assert.match(google,/openid email profile/);assert.match(google,/google-callback/);
console.log("google-hosted: all passed");
