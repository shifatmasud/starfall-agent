import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
process.env.STARFALL_STORE="memory";
process.env.AUTH_SECRET="test-secret-at-least-32-chars-long!!";
process.env.CLOUDFLARE_OAUTH_CLIENT_ID="cf-client";
process.env.CLOUDFLARE_OAUTH_CLIENT_SECRET="cf-secret";
process.env.STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID="acct-owner";
process.env.STARFALL_OWNER_EMAIL="owner@example.com";
const read=p=>readFileSync(new URL(p,import.meta.url),"utf8");
// No old hosts/login in the Cloudflare path.
assert.equal(existsSync(new URL("../netlify.toml",import.meta.url)),false);
assert.equal(existsSync(new URL("../vercel.json",import.meta.url)),false);
assert.doesNotMatch(read("../src/App.tsx"),/api\/auth\/github|Sign in with GitHub|Connect Vercel/);
assert.doesNotMatch(read("../wrangler.jsonc"),/r2_buckets|starfall-vault/);
assert.match(read("../wrangler.jsonc"),/"name": "OWNER"/);
assert.match(read("../wrangler.jsonc"),/new_sqlite_classes/);
for(const f of ["../cloudflare/worker.ts","../api/_store.ts","../api/computer.ts"]) assert.doesNotMatch(read(f),/\bR2\b|r2_buckets|VAULT:/,f);
assert.match(read("../wrangler.jsonc"),/StarfallOwner/);
assert.match(read("../wrangler.jsonc"),/\*\/5 \* \* \* \*/);
// Durable Object SQLite vault only — no R2 (activation needs a card).
// Mock DO storage on real SQLite (node:sqlite) with the Cloudflare
// SqlStorage exec/cursor + transactionSync shape.
const {DatabaseSync}=await import("node:sqlite");
function mockOwnerState(){
  const db=new DatabaseSync(":memory:");
  const sql={exec(query,...bindings){
    const stmt=db.prepare(query);
    if(/^\s*(select|pragma)/i.test(query)){const rows=stmt.all(...bindings);return{toArray:()=>rows,[Symbol.iterator]:()=>rows[Symbol.iterator]()}}
    stmt.run(...bindings);return{toArray:()=>[],[Symbol.iterator]:function*(){}};
  }};
  let alarm=null;
  return {storage:{sql,
    transactionSync(fn){db.exec("BEGIN");try{const r=fn();db.exec("COMMIT");return r}catch(e){db.exec("ROLLBACK");throw e}},
    async getAlarm(){return alarm},async setAlarm(at){alarm=at}}};
}
const store=await import("../api/_store.ts");
const workerMod=await import("../cloudflare/worker.ts");
const ownerState=mockOwnerState();
const owner=new workerMod.StarfallOwner(ownerState,{});
const stub={fetch:(input,init)=>owner.fetch(typeof input==="string"?new Request(input,init):input)};
const vault=store.createDurableObjectVault(stub);
await store.runWithVault(vault,async()=>{
  assert.equal(store.storeKind(),"cloudflare");
  assert.equal(store.storeConfigured(),true);
  assert.equal(await store.get("accounts/missing.json"),null);
  await store.put("accounts/x.json","cipher");
  assert.equal(await new Response((await store.get("accounts/x.json")).stream).text(),"cipher");
  // Large encrypted value round-trips through SQLite chunks.
  const big="a".repeat(200_000)+"tail";
  await store.put("accounts/big.json",big);
  assert.equal(await new Response((await store.get("accounts/big.json")).stream).text(),big);
  // Overwrite with a shorter value leaves no stale chunks behind.
  await store.put("accounts/big.json","small");
  assert.equal(await new Response((await store.get("accounts/big.json")).stream).text(),"small");
  // Empty string is a stored value, not a miss.
  await store.put("accounts/empty.json","");
  assert.equal(await new Response((await store.get("accounts/empty.json")).stream).text(),"");
  assert.deepEqual((await store.list({prefix:"accounts/"})).blobs,
    [{pathname:"accounts/big.json"},{pathname:"accounts/empty.json"},{pathname:"accounts/x.json"}]);
  assert.deepEqual((await store.list({prefix:"accounts/",limit:1})).blobs,[{pathname:"accounts/big.json"}]);
  await store.del("accounts/x.json");
  assert.equal(await store.get("accounts/x.json"),null);
});
// Owner gate pins Cloudflare account.
const {isDeploymentOwner}=await import("../api/_owner.ts");
assert.equal(isDeploymentOwner({sub:"1",login:"owner@example.com",email:"owner@example.com",accountId:"acct-owner"}),true);
assert.equal(isDeploymentOwner({sub:"2",login:"x@example.com",email:"x@example.com",accountId:"other"}),false);
// OAuth start: PKCE + Cloudflare endpoints, no GitHub.
const auth=await import("../api/auth/_cloudflare.ts");
const start=await auth.start(new Request("https://starfall.example/api/auth/cloudflare"));
assert.equal(start.status,302);
const loc=new URL(start.headers.get("location"));
assert.equal(loc.origin+loc.pathname,"https://dash.cloudflare.com/oauth2/auth");
assert.equal(loc.searchParams.get("code_challenge_method"),"S256");
assert.equal(loc.searchParams.get("scope"),"account-settings.read");
const cookies=start.headers.getSetCookie().join("; ");
const state=loc.searchParams.get("state");
// Callback with mocked token/userinfo/accounts.
const realFetch=globalThis.fetch;
globalThis.fetch=async(url)=>{
  const u=String(url);
  if(u.includes("/oauth2/token"))return Response.json({access_token:"tok"});
  if(u.includes("/oauth2/userinfo"))return Response.json({sub:"user-1",email:"owner@example.com",name:"Shifat Masud"});
  if(u.includes("/client/v4/accounts"))return Response.json({result:[{id:"acct-owner",name:"Owner"}]});
  throw new Error("unexpected fetch "+u);
};
try{
  const cb=await auth.callback(new Request(`https://starfall.example/api/auth/callback?code=abc&state=${state}`,{headers:{cookie:cookies}}));
  assert.equal(cb.status,302);
  assert.match(cb.headers.getSetCookie().join(";"),/starfall_session=/);
}finally{globalThis.fetch=realFetch}
// Provision start also requests only scopes this client allows.
process.env.CLOUDFLARE_OAUTH_SCOPES="openid profile email account.read";
const prov=await auth.start(new Request("https://starfall.example/api/auth/cloudflare?next=provision"));
assert.equal(new URL(prov.headers.get("location")).searchParams.get("scope"),"account-settings.read workers-scripts.admin");
delete process.env.CLOUDFLARE_OAUTH_SCOPES;
// Callback identity from accounts when userinfo is unavailable (no openid scope).
const start2=await auth.start(new Request("https://starfall.example/api/auth/cloudflare"));
const loc2=new URL(start2.headers.get("location")); const cookies2=start2.headers.getSetCookie().join("; ");
globalThis.fetch=async(url)=>{const u=String(url);
  if(u.includes("/oauth2/token"))return Response.json({access_token:"tok"});
  if(u.includes("/oauth2/userinfo"))return Response.json({error:"insufficient_scope"},{status:403});
  if(u.includes("/client/v4/accounts"))return Response.json({result:[{id:"acct-owner",name:"owner@example.com's Account"}]});
  throw new Error("unexpected fetch "+u);};
try{
  const cb2=await auth.callback(new Request(`https://starfall.example/api/auth/callback?code=abc&state=${loc2.searchParams.get("state")}`,{headers:{cookie:cookies2}}));
  assert.equal(cb2.status,302);
  assert.match(cb2.headers.getSetCookie().join(";"),/starfall_session=/);
}finally{globalThis.fetch=realFetch}
// Computer: workspace works, shell honestly off, InstaBox not faked.
const {sessionCookie}=await import("../api/_auth.ts");
const cookie=(await sessionCookie({sub:"user-1",login:"owner@example.com",name:"Shifat",avatar:"",email:"owner@example.com",accountId:"acct-owner"})).split(";")[0];
const computer=(await import("../api/computer.ts")).default;
const post=async(body)=>computer.fetch(new Request("https://starfall.example/api/computer",{method:"POST",headers:{cookie,"content-type":"application/json"},body:JSON.stringify(body)}));
let res=await store.runWithVault(vault,()=>post({action:"write",path:"notes/hello.txt",text:"hello"}));
assert.equal(res.status,200);
res=await store.runWithVault(vault,()=>post({action:"read",path:"notes/hello.txt"}));
assert.match(await res.text(),/hello/);
res=await post({action:"run",command:"ls",confirmed:true});
assert.equal(res.status,501);
assert.match(await res.text(),/InstaBox free cloud computer is a default connector/);
res=await post({action:"browser_read",url:"https://example.com"});
assert.equal(res.status,503); // no browser binding: plain, not fake
globalThis.__STARFALL_BROWSER={quickAction:async(action,opts)=>action==="screenshot"?new Response(new Uint8Array([137,80,78,71])):new Response("# Example\nhello from chromium")};
res=await post({action:"browser_read",url:"https://example.com"});
assert.equal(res.status,200); assert.match(await res.text(),/hello from chromium/);
res=await post({action:"browser_screenshot",url:"https://example.com"});
assert.equal(res.status,200); assert.match(await res.text(),/screenshotBase64/);
delete globalThis.__STARFALL_BROWSER;
// MCP connect resume (2026-12-22 raw-JSON error): authorize request is
// preserved through sign-in, callback resumes it, replayed callback with
// an owner session resumes instead of erroring, token failure is a plain
// retry page (never raw JSON) that keeps the pending flow.
{
  const ret="/api/oauth/authorize?response_type=code&client_id=c1&state=xyz";
  assert.equal(auth.validAuthReturn(ret),ret);
  assert.equal(auth.validAuthReturn("https://evil.example/"),"");
  assert.equal(auth.validAuthReturn("//evil.example"),"");
  const s=await auth.start(new Request(`https://starfall.example/api/auth/cloudflare?return=${encodeURIComponent(ret)}`));
  assert.equal(s.status,302);
  const ck=s.headers.getSetCookie().join("; ");
  assert.match(ck,/starfall_auth_return=/);
  const st=new URL(s.headers.get("location")).searchParams.get("state");
  let tokenBody="";
  globalThis.fetch=async(url,init)=>{const u=String(url);
    if(u.includes("/oauth2/token")){tokenBody=String(init?.body??"");return Response.json({access_token:"tok"});}
    if(u.includes("/oauth2/userinfo"))return Response.json({sub:"user-1",email:"owner@example.com",name:"Shifat Masud"});
    if(u.includes("/client/v4/accounts"))return Response.json({result:[{id:"acct-owner",name:"Owner"}]});
    throw new Error("unexpected fetch "+u);};
  try{
    const cb=await auth.callback(new Request(`https://starfall.example/api/auth/callback?code=abc&state=${st}`,{headers:{cookie:ck}}));
    // Public PKCE client: secret env is set in this test, yet the token
    // request must not send client_secret (invalid_client otherwise).
    assert.ok(tokenBody.includes("code_verifier="));
    assert.ok(!tokenBody.includes("client_secret"),"never send client_secret to public PKCE client");
    assert.equal(cb.status,302);
    assert.equal(cb.headers.get("location"),ret,"callback resumes pending authorize");
    const session=cb.headers.getSetCookie().find(c=>c.startsWith("starfall_session=")).split(";")[0];
    // Replay same spent callback with the new session: resume, no error.
    const replay=await auth.callback(new Request(`https://starfall.example/api/auth/callback?code=abc&state=${st}`,{headers:{cookie:`${ck}; ${session}`}}));
    assert.equal(replay.status,302);
    assert.equal(replay.headers.get("location"),ret);
    // Already signed in: start resumes directly, no Cloudflare round-trip.
    const again=await auth.start(new Request(`https://starfall.example/api/auth/cloudflare?return=${encodeURIComponent(ret)}`,{headers:{cookie:session}}));
    assert.equal(again.headers.get("location"),ret);
  }finally{globalThis.fetch=realFetch}
  // Token exchange rejected (spent/expired code): plain retry, safe reason.
  const s2=await auth.start(new Request(`https://starfall.example/api/auth/cloudflare?return=${encodeURIComponent(ret)}`));
  const ck2=s2.headers.getSetCookie().join("; ");
  const st2=new URL(s2.headers.get("location")).searchParams.get("state");
  globalThis.fetch=async()=>Response.json({error:"invalid_grant",error_description:"code expired"},{status:400});
  try{
    const bad=await auth.callback(new Request(`https://starfall.example/api/auth/callback?code=spent&state=${st2}`,{headers:{cookie:ck2}}));
    assert.equal(bad.status,400,"spent code is expected auth traffic, not a 5xx Sentry error (STARFALL-2)");
    assert.match(bad.headers.get("content-type"),/text\/html/);
    const html=await bad.text();
    assert.match(html,/Sign in again/); assert.match(html,/invalid_grant/);
    assert.ok(html.includes(encodeURIComponent(ret)),"retry keeps pending flow");
    assert.doesNotMatch(html,/^\s*\{/,"never raw JSON");
  }finally{globalThis.fetch=realFetch}
}
// Cross-browser-context finish: sign-in started in an in-app webview,
// Cloudflare callback lands in the system browser with NO start cookies.
// State alone must carry verifier + pending MCP authorize (2026-12-22:
// "when signing in to cloudflare, mcp doesn't connect").
{
  const ret="/api/oauth/authorize?response_type=code&client_id=c1&state=xyz&sf_consent=tok";
  const s=await auth.start(new Request(`https://starfall.example/api/auth/cloudflare?return=${encodeURIComponent(ret)}`));
  const st=new URL(s.headers.get("location")).searchParams.get("state");
  globalThis.fetch=async(url)=>{const u=String(url);
    if(u.includes("/oauth2/token"))return Response.json({access_token:"tok"});
    if(u.includes("/oauth2/userinfo"))return Response.json({sub:"user-1",email:"owner@example.com",name:"Shifat Masud"});
    if(u.includes("/client/v4/accounts"))return Response.json({result:[{id:"acct-owner",name:"Owner"}]});
    throw new Error("unexpected fetch "+u);};
  try{
    const cb=await auth.callback(new Request(`https://starfall.example/api/auth/callback?code=abc&state=${encodeURIComponent(st)}`));
    assert.equal(cb.status,302,"no-cookie callback must finish");
    assert.equal(cb.headers.get("location"),ret,"no-cookie callback resumes MCP authorize");
    assert.match(cb.headers.getSetCookie().join(";"),/starfall_session=/);
    // Forged state still rejected plainly.
    const forged=await auth.callback(new Request("https://starfall.example/api/auth/callback?code=abc&state=forged.state.here"));
    assert.equal(forged.status,400,"forged/expired state is expected auth traffic, not a 5xx Sentry error (STARFALL-2)");
  }finally{globalThis.fetch=realFetch}
}
// STARFALL-3: SPA shell fallback must not reuse the request after
// ASSETS.fetch(req) consumed its body stream — a GET/HEAD arriving
// with a body (scanner/bot traffic) threw "ReadableStream is
// disturbed" in Cloudflare and got a plain 500 on entry deep links.
// Node's Request constructor forbids GET-with-body, so build a
// POST-with-body and override the method getter, as Cloudflare can
// deliver such a request to the Worker.
{
  const shellEnv={STARFALL_MODE:"entry",ASSETS:{async fetch(req){
    if(req.body)await req.text().catch(()=>{});
    return new URL(req.url).pathname==="/index.html"
      ? new Response("<!doctype html><title>shell</title>",{status:200,headers:{"Content-Type":"text/html"}})
      : new Response("not found",{status:404});
  }}};
  const ctx={waitUntil(p){Promise.resolve(p).catch(()=>{})}};
  const getWithBody=new Request("https://start.example/some/deep/link",{method:"POST",body:"probe-body",headers:{Accept:"text/html"}});
  Object.defineProperty(getWithBody,"method",{value:"GET"});
  const res=await workerMod.default.fetch(getWithBody,shellEnv,ctx);
  assert.equal(res.status,200,"GET-with-body deep link serves shell, never disturbed-stream 500");
  assert.match(await res.text(),/shell/);
  const plain=await workerMod.default.fetch(new Request("https://start.example/some/deep/link"),shellEnv,ctx);
  assert.equal(plain.status,200,"plain deep link still serves shell");
  const post=await workerMod.default.fetch(new Request("https://start.example/some/deep/link",{method:"POST",body:"x"}),shellEnv,ctx);
  assert.equal(post.status,404,"POST asset-miss stays plain 404, never shell");
}

// One link for all (2027-01-01): starfall.page is the only front door.
// Non-owner plain sign-in must NOT get a session on someone else's home
// (broken signed-in shell); it goes to Create/provision instead. Owner
// plain sign-in unchanged (asserted above). _me treats non-owner as
// signed out. start.starfall.page is legacy: pages redirect to
// starfall.page, auth API still answers. Gate is identical every host.
{
  const s=await auth.start(new Request("https://starfall.page/api/auth/cloudflare"));
  const ck=s.headers.getSetCookie().join("; ");
  const st=new URL(s.headers.get("location")).searchParams.get("state");
  globalThis.fetch=async(url)=>{const u=String(url);
    if(u.includes("/oauth2/token"))return Response.json({access_token:"tok"});
    if(u.includes("/oauth2/userinfo"))return Response.json({sub:"user-2",email:"other@example.com",name:"Other"});
    if(u.includes("/client/v4/accounts"))return Response.json({result:[{id:"acct-other",name:"Other"}]});
    throw new Error("unexpected fetch "+u);};
  try{
    const cb=await auth.callback(new Request(`https://starfall.page/api/auth/callback?code=abc&state=${st}`,{headers:{cookie:ck}}));
    assert.equal(cb.status,302);
    assert.equal(cb.headers.get("location"),"/api/auth/cloudflare?next=provision","non-owner plain sign-in goes to Create");
    assert.doesNotMatch(cb.headers.getSetCookie().join(";"),/starfall_session=[^;]/,"non-owner gets no session cookie");
  }finally{globalThis.fetch=realFetch}
  const me=(await import("../api/auth/_me.ts")).GET;
  const otherCookie=(await sessionCookie({sub:"user-2",login:"other@example.com",name:"Other",avatar:"",email:"other@example.com",accountId:"acct-other"})).split(";")[0];
  const meRes=await me(new Request("https://starfall.page/api/auth/me",{headers:{cookie:otherCookie}}));
  const meBody=await meRes.json();
  assert.equal(meBody.user,null,"_me: non-owner session reads signed out");
  assert.equal(meBody.owner,false);
  process.env.STARFALL_ENTRY_URL="https://start.starfall.page";
  assert.equal((await (await me(new Request("https://starfall.page/api/auth/me"))).json()).entryUrl,"https://starfall.page","legacy entry URL canonicalizes to one link");
  delete process.env.STARFALL_ENTRY_URL;
  const gate=read("../src/components/AuthGate.tsx");
  assert.match(gate,/Create my Starfall/); assert.match(gate,/Sign in with Cloudflare/);
  assert.doesNotMatch(gate,/mode === "entry"|Sign in to your private cloud|I already have my Starfall/,"one gate every host, no mode branch");
  assert.match(gate,/start\.starfall\.page/,"legacy root shell redirects to one link");
  const ctx={waitUntil(p){Promise.resolve(p).catch(()=>{})}};
  const entryEnv={STARFALL_MODE:"entry",OWNER:{idFromName:()=>"owner",get:()=>stub},ASSETS:{async fetch(){return new Response("shell",{status:200})}}};
  assert.match(read("../wrangler.entry.jsonc"),/"run_worker_first": true/,"entry worker runs first so legacy root redirect fires");
  const legacy=await workerMod.default.fetch(new Request("https://start.starfall.page/some/path?x=1"),entryEnv,ctx);
  assert.equal(legacy.status,302); assert.equal(legacy.headers.get("location"),"https://starfall.page/some/path?x=1","start pages redirect to one link");
  const legacyApi=await workerMod.default.fetch(new Request("https://start.starfall.page/api/auth/me"),entryEnv,ctx);
  assert.equal(legacyApi.status,200,"start auth API still answers");
  assert.equal((await legacyApi.json()).mode,"entry");
  const legacyData=await workerMod.default.fetch(new Request("https://start.starfall.page/api/memory"),entryEnv,ctx);
  assert.equal(legacyData.status,403,"start data API stays entry-only");
}
console.log("cloudflare tests passed");
// Other-user e2e fix (2027-01-01): no owner login_hint prefill for
// other users; a provisioned home with no OAuth client routes Sign
// in to the entry Create/handoff instead of 503 JSON; multi-account
// pick never provisions into the pinned owner account.
{
  const s = await auth.start(new Request("https://starfall.page/api/auth/cloudflare"));
  assert.equal(new URL(s.headers.get("location")).searchParams.get("login_hint"), null);
  const savedId = process.env.CLOUDFLARE_OAUTH_CLIENT_ID;
  delete process.env.CLOUDFLARE_OAUTH_CLIENT_ID;
  process.env.STARFALL_ENTRY_URL = "https://starfall.page";
  try {
    const home = await auth.start(new Request("https://starfall.user1.workers.dev/api/auth/cloudflare"));
    assert.equal(home.status, 302);
    assert.equal(home.headers.get("location"), "https://starfall.page/api/auth/cloudflare?next=provision");
  } finally { process.env.CLOUDFLARE_OAUTH_CLIENT_ID = savedId; delete process.env.STARFALL_ENTRY_URL; }
  const accts = [{ id: "acct-owner", name: "owner@example.com's Account" }, { id: "acct-other", name: "other@example.com's Account" }];
  assert.equal(auth.pickAccount(accts, { email: "other@example.com", pinned: "acct-owner", provision: true }).id, "acct-other");
  assert.equal(auth.pickAccount(accts, { email: "owner@example.com", pinned: "acct-owner", provision: false }).id, "acct-owner");
  assert.equal(auth.pickAccount([accts[1]], { email: "", pinned: "acct-owner", provision: true }).id, "acct-other");
  console.log("other-user sign-in routing ok");
}
