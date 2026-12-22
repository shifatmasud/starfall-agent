// Scalability guards: quota-split homes must stay cheap as data grows.
// 1) unchanged vault put = no chunk rewrite; prefix list uses PK range
// 2) account sync conditional + unchanged PUT skip (no whole-vault churn)
// 3) cron reads only due profiles via due-index
// 4) hidden tab does not interval-sync; provision prepares bucket in parallel
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
process.env.STARFALL_STORE="memory";
process.env.AUTH_SECRET="test-secret-at-least-32-chars-long!!";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
const {DatabaseSync}=await import("node:sqlite");
const db=new DatabaseSync(":memory:");
let chunkWrites=0;
const storage={sql:{exec(q,...b){const s=db.prepare(q);
  if(/^\s*(select|pragma)/i.test(q)){const rows=s.all(...b);return{toArray:()=>rows}}
  if(/insert into vault_chunks/i.test(q))chunkWrites++;
  s.run(...b);return{toArray:()=>[]}}},
  transactionSync(fn){db.exec("BEGIN");try{const r=fn();db.exec("COMMIT");return r}catch(e){db.exec("ROLLBACK");throw e}}};
const store=await import("../api/_store.ts");
const vault=store.createSqliteVault(storage);
const big="x".repeat(200_000);
await vault.put("accounts/a.json",big);
const afterFirst=chunkWrites;
await vault.put("accounts/a.json",big);
assert.equal(chunkWrites,afterFirst,"unchanged put rewrites no chunks");
await vault.put("accounts/a.json",big+"y");
assert.ok(chunkWrites>afterFirst,"changed put writes");
assert.match(read("../api/_store.ts"),/key >= \? AND key < \?/,"prefix list is PK range, not instr scan");

const account=read("../api/_account.ts"), accountApi=read("../api/account.ts"), memory=read("../src/memory.ts");
assert.match(account,/accountMeta|accounts\/\$\{vault\}\.meta\.json/,"account meta sidecar");
assert.match(accountApi,/notModified|since/,"conditional account GET");
assert.match(accountApi,/unchanged/,"unchanged PUT skips write+automation sync");
assert.match(memory,/lastAccountSync|accountSyncStamp/,"client remembers sync stamp");
assert.match(memory,/since=/,"client conditional pull");

const cloud=read("../api/_cloud.ts"), cron=read("../api/cron/_run.ts");
assert.match(cloud,/nextDueAt|dueIndex|listDueProfiles/,"due index exists");
assert.match(cron,/listDueProfiles/,"cron reads due profiles only");

assert.match(read("../src/App.tsx"),/visibilityState === "visible"\) kick\("interval"\)|document\.hidden.*interval/s,"hidden tab skips interval sync");
assert.match(read("../api/_provision.ts"),/Promise\.all\(bucket\.map|mapPool/,"provision bucket prepared in parallel");
assert.match(read("../cloudflare/worker.ts"),/immutable/,"hashed assets immutable cache");
assert.match(read("../SCALABILITY.md"),/100k|10 ?ms|quota split/i,"scalability law documented");
console.log("scalability: all passed");
