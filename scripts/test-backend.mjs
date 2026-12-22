// Backend law: everything server-side on Cloudflare Free.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
const read=f=>readFileSync(new URL(f,import.meta.url),"utf8");
assert.equal(existsSync(new URL("../vercel.json",import.meta.url)),false);
assert.equal(existsSync(new URL("../netlify.toml",import.meta.url)),false);
const wrangler=read("../wrangler.jsonc");
assert.match(wrangler,/cloudflare\/worker\.ts/);
assert.doesNotMatch(wrangler,/r2_buckets|starfall-vault/);
assert.match(wrangler,/StarfallOwner/);
assert.match(wrangler,/\*\/5 \* \* \* \*/);
assert.match(read("../api/_store.ts"),/createDurableObjectVault/);
assert.match(read("../api/_store.ts"),/createSqliteVault/);
assert.doesNotMatch(read("../api/_store.ts"),/\bR2\b/);
assert.doesNotMatch(read("../api/_store.ts"),/@vercel|@netlify/);
assert.match(read("../api/auth/_cloudflare.ts"),/dash\.cloudflare\.com\/oauth2\/auth/);
assert.doesNotMatch(read("../src/App.tsx"),/api\/auth\/github|Connect Vercel/);
assert.match(read("../cloudflare/worker.ts"),/scheduled/);
console.log("backend cloudflare tests passed");
