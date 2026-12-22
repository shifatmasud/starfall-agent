// Owner-quota isolation (Shifat 2026-12-22): this deployment runs on
// the owner's Vercel project, so other accounts must not consume its
// Sandbox/Blob/function/cron quota. Owner-only server cloud; everyone
// else deploys their own free copy (BYO Vercel).
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");

// One owner gate, env-overridable for self-hosters, fail-closed.
assert.equal(existsSync(new URL("../api/_owner.ts", import.meta.url)), true);
const owner = read("../api/_owner.ts");
assert.match(owner, /STARFALL_OWNER_GITHUB_LOGIN/);
assert.match(owner, /STARFALL_OWNER_GITHUB_ID/);
assert.match(owner, /isDeploymentOwner/);
assert.match(owner, /isOwnerProfile/);
assert.match(owner, /ownerOnlyResponse|OWNER_ONLY/);

// Every quota-consuming endpoint gates on the owner.
for (const f of ["../api/computer.ts", "../api/_sandbox.ts", "../api/account.ts",
  "../api/automation.ts", "../api/connector.ts", "../api/upsy.ts",
  "../api/gemini.ts", "../api/_decide.ts", "../api/mcp.ts",
  "../api/memory.ts", "../api/mcp-server.ts"]) {
  assert.match(read(f), /isDeploymentOwner|profileFor|OWNER_ONLY|ownerOnly/,
    `${f} must owner-gate quota use`);
}
// profileFor (Upsy/connector/gemini/decide shared path) refuses non-owners
// before provisioning any Blob profile.
assert.match(read("../api/_profile.ts"), /isDeploymentOwner/);
// No auto-provisioning for non-owners at login/me.
assert.match(read("../api/auth/_callback.ts"), /isDeploymentOwner/);
assert.match(read("../api/auth/_me.ts"), /isDeploymentOwner/);
assert.match(read("../api/auth/_me.ts"), /owner,/);
// Cron executor only runs owner-stamped profiles; unstamped legacy
// profiles are skipped until the owner next syncs (quota first).
const cronRun = read("../api/cron/_run.ts");
assert.match(cronRun, /isOwnerProfile/);
assert.match(read("../api/_account.ts"), /ownerLogin|ownerSub/);
// No deployment Gemini key fallback: nobody rides the owner's key/quota.
assert.ok(!/process\.env\.GEMINI_API_KEY/.test(read("../api/_decide.ts")),
  "decide must not fall back to a deployment Gemini key");
// Sync-code vaults (anonymous) cannot create server storage either.
assert.match(read("../api/automation.ts"), /OWNER_ONLY|ownerOnly|isDeploymentOwner/);
assert.match(read("../api/memory.ts"), /OWNER_ONLY|ownerOnly|isDeploymentOwner/);

// UI + docs say it plainly, with the BYO-Vercel path.
const app = read("../src/App.tsx");
assert.match(app, /owner/i);
assert.match(app, /Connect Vercel/);
const readme = read("../README.md");
assert.match(readme, /owner-only/i);
assert.match(readme, /STARFALL_OWNER_GITHUB_LOGIN/);
assert.match(readme, /your own Vercel|own free copy/i);
// Deploy Button provisions the private Blob store during clone/deploy:
// users must not manually create it in the Storage tab afterward.
const encodedStores = "%5B%7B%22type%22%3A%22blob%22%2C%22access%22%3A%22private%22%7D%5D";
assert.match(owner, new RegExp(`stores=${encodedStores}`));
assert.match(readme, new RegExp(`stores=${encodedStores}`));
assert.doesNotMatch(readme, /create a private Blob store in your\s+project's Storage tab/i);
assert.match(readme, /private Blob store[^.]*automatically|automatically[^.]*private Blob store/i);
assert.match(read("../ARCHITECTURE.md"), /private Blob[^.]*Deploy Button|Deploy Button[^.]*private Blob/i);
assert.match(app, /private storage included/i);

// Behavior: blocked before connecting own Vercel, allowed after.
// Hosted instance: owner passes, any other GitHub account is blocked.
const { DEPLOY_OWN_URL, isDeploymentOwner, isOwnerProfile, ownerOnlyResponse } =
  await import("../api/_owner.ts");
const deployUrl = new URL(DEPLOY_OWN_URL);
assert.deepEqual(JSON.parse(deployUrl.searchParams.get("stores")),
  [{ type: "blob", access: "private" }]);
assert.equal(isDeploymentOwner({ sub: "1", login: "shifatmasud" }, {}), true);
assert.equal(isDeploymentOwner({ sub: "2", login: "someoneelse" }, {}), false);
assert.equal(isDeploymentOwner(null, {}), false);
// After one-click deploy to their own Vercel, the repo owner is them:
// the same gate now allows them on their deployment (their quota).
assert.equal(isDeploymentOwner({ sub: "2", login: "someoneelse" },
  { VERCEL_GIT_REPO_OWNER: "someoneelse" }), true);
assert.equal(isDeploymentOwner({ sub: "1", login: "shifatmasud" },
  { VERCEL_GIT_REPO_OWNER: "someoneelse" }), false);
// Explicit env override + stable id win over git owner.
assert.equal(isDeploymentOwner({ sub: "9", login: "x" },
  { STARFALL_OWNER_GITHUB_ID: "9", VERCEL_GIT_REPO_OWNER: "y" }), true);
assert.equal(isDeploymentOwner({ sub: "8", login: "y" },
  { STARFALL_OWNER_GITHUB_ID: "9", VERCEL_GIT_REPO_OWNER: "y" }), false);
// Cron: only owner-stamped profiles spend quota.
assert.equal(isOwnerProfile({ ownerLogin: "shifatmasud" }, {}), true);
assert.equal(isOwnerProfile({ ownerLogin: "someoneelse" }, {}), false);
assert.equal(isOwnerProfile({}, {}), false);
const blocked = ownerOnlyResponse();
assert.equal(blocked.status, 403);
const blockedBody = await blocked.json();
assert.equal(blockedBody.code, "owner-only");
assert.match(blockedBody.deployOwn, /vercel\.com\/new\/clone/);

console.log("test-owner-quota: ok");
