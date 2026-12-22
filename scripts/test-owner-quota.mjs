// Private Cloudflare Free home: only owner account uses server cloud.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
assert.match(read("../api/_owner.ts"),/STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID/);
assert.match(read("../src/App.tsx"),/Sign in with Cloudflare/);
process.env.STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID="acct-owner";
const {isDeploymentOwner,ownerOnlyResponse,ownerDisplayName}=await import("../api/_owner.ts");
assert.equal(isDeploymentOwner({sub:"1",login:"o@x",email:"o@x",accountId:"acct-owner"}),true);
assert.equal(isDeploymentOwner({sub:"2",login:"x@x",email:"x@x",accountId:"other"}),false);
assert.equal(ownerOnlyResponse().status,403);
assert.equal(ownerDisplayName({email:"shifatmasud@gmail.com"},{}),"Shifat Masud");
assert.equal(ownerDisplayName({email:"other@example.com"},{}),"");
assert.equal(ownerDisplayName({email:"a@b"},{STARFALL_OWNER_NAME:"Ada Lovelace"}),"Ada Lovelace");
console.log("owner quota tests passed");
