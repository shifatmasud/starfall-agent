import assert from "node:assert/strict";
process.env.STARFALL_STORE="memory"; process.env.AUTH_SECRET="test-secret-1234567890";
process.env.STARFALL_OWNER_EMAIL="owner@example.com"; process.env.STARFALL_OWNER_CLOUDFLARE_ACCOUNT_ID="acct-owner";
const { POST, GET } = await import("../api/mcp-server.ts");
const oauth = await import("../api/oauth.ts");
const { sessionCookie } = await import("../api/_auth.ts");
const rpc=(method,params,headers={})=>POST(new Request("https://starfall.example/mcp",{method:"POST",headers:{"Content-Type":"application/json",...headers},body:JSON.stringify({jsonrpc:"2.0",id:1,method,params})}));
// No auth / sync code / cookie alone -> 401 + WWW-Authenticate resource metadata
for(const h of [{},{"x-starfall-sync-code":"abc"}]){
 const r=await rpc("tools/list",{},h); assert.equal(r.status,401); assert.match(r.headers.get("www-authenticate")||"",/oauth-protected-resource\/mcp/);
}
const cookie=(await sessionCookie({sub:"u1",login:"owner@example.com",name:"Owner",avatar:"",email:"owner@example.com",accountId:"acct-owner"})).split(";")[0];
assert.equal((await rpc("tools/list",{},{cookie})).status,401,"cookie alone must not auth MCP");
// Discovery
let r=await oauth.GET(new Request("https://starfall.example/.well-known/oauth-protected-resource/api/mcp-server"));
let j=await r.json(); assert.equal(j.resource,"https://starfall.example/mcp"); assert.deepEqual(j.bearer_methods_supported,["header"]);
r=await oauth.GET(new Request("https://starfall.example/.well-known/oauth-authorization-server")); j=await r.json();
assert.match(j.authorization_endpoint,/\/api\/oauth\/authorize$/); assert.match(j.token_endpoint,/\/api\/oauth\/token$/); assert.match(j.registration_endpoint,/\/api\/oauth\/register$/);
// Dynamic registration + PKCE authorize (signed-in owner) + token + refresh rotation
r=await oauth.POST(new Request("https://starfall.example/api/oauth/register",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({client_name:"Test Agent",redirect_uris:["http://127.0.0.1:8765/callback"],grant_types:["authorization_code","refresh_token"],response_types:["code"],token_endpoint_auth_method:"none"})}));
assert.equal(r.status,201); const client=await r.json(); assert.ok(client.client_id);
const verifier="v".repeat(64); const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier));
const challenge=Buffer.from(digest).toString("base64url");
const authUrl=`https://starfall.example/api/oauth/authorize?response_type=code&client_id=${client.client_id}&redirect_uri=${encodeURIComponent("http://127.0.0.1:8765/callback")}&code_challenge=${challenge}&code_challenge_method=S256&state=xyz&scope=${encodeURIComponent("starfall.full")}&resource=${encodeURIComponent("https://starfall.example/mcp")}`;
// One tap, Starfall consent only: signed-out authorize is ONE Starfall
// page (Sign in & connect, request preserved + consent cookie), never a
// Cloudflare OAuth detour for MCP itself.
// Consent renders in the SPA with the exact codebase Button — the
// server must not invent button HTML/styles (Shifat 2026-12-22).
r=await oauth.GET(new Request(authUrl)); assert.equal(r.status,302);
const consentLoc=new URL(r.headers.get("location"),"https://starfall.example");
assert.equal(consentLoc.hash.startsWith("#/mcp-consent?"),true,"consent is the SPA page");
const consentQ=new URLSearchParams(consentLoc.hash.split("?")[1]);
assert.equal(consentQ.get("client_name"),"Test Agent"); assert.equal(consentQ.get("signed_in"),"0");
const consentCookie=r.headers.getSetCookie().find(c=>c.startsWith("starfall_mcp_consent=")).split(";")[0];
assert.ok(consentCookie);
const { readFileSync }=await import("node:fs");
const consentSrc=readFileSync(new URL("../src/components/McpConsent.tsx",import.meta.url),"utf8");
assert.match(consentSrc,/from ".\/core\/Button"/,"exact Button component");
assert.match(consentSrc,/variant="primary" size="M"[\s\S]*Sign in &amp; connect/);
assert.match(consentSrc,/variant="secondary" size="M"[\s\S]*Cancel/,"Cancel is exact secondary Button");
assert.doesNotMatch(consentSrc,/<span>Starfall<\/span>/,"logo mark only, no logo text");
assert.doesNotMatch(readFileSync(new URL("../api/oauth.ts",import.meta.url),"utf8"),/<button|btn secondary/,"no invented server buttons");
// Signed consent rides in the sign-in return URL, so it survives a
// browser-context switch where the consent cookie never existed.
const retUrl=new URL("/api/oauth/authorize?"+new URLSearchParams({response_type:"code",client_id:client.client_id,redirect_uri:"http://127.0.0.1:8765/callback",code_challenge:challenge,code_challenge_method:"S256",state:"xyz",resource:"https://starfall.example/mcp",sf_consent:consentQ.get("sf_consent")}),"https://starfall.example");
assert.ok(retUrl.searchParams.get("sf_consent").length>20,"signed consent token in return URL");
// After sign-in, session only (NO consent cookie): finishes, no second consent.
r=await oauth.GET(new Request(retUrl.toString(),{headers:{cookie}}));
assert.equal(r.status,302); assert.ok(new URL(r.headers.get("location")).searchParams.get("code"));
// Signed-in authorize: one Connect tap (POST), no auto-consent drive-by.
r=await oauth.GET(new Request(authUrl,{headers:{cookie}})); assert.equal(r.status,302);
assert.equal(new URLSearchParams(new URL(r.headers.get("location"),"https://starfall.example").hash.split("?")[1]).get("signed_in"),"1");
r=await oauth.POST(new Request("https://starfall.example/api/oauth/authorize",{method:"POST",
 headers:{cookie,"Content-Type":"application/x-www-form-urlencoded"},
 body:new URLSearchParams({response_type:"code",client_id:client.client_id,redirect_uri:"http://127.0.0.1:8765/callback",code_challenge:challenge,code_challenge_method:"S256",state:"xyz",resource:"https://starfall.example/mcp"})}));
assert.equal(r.status,302);
const loc=new URL(r.headers.get("location")); assert.equal(loc.searchParams.get("state"),"xyz"); const code=loc.searchParams.get("code"); assert.ok(code);
// prompt=none signed out: login_required, no UI.
r=await oauth.GET(new Request(authUrl+"&prompt=none")); assert.equal(r.status,302);
assert.equal(new URL(r.headers.get("location")).searchParams.get("error"),"login_required");
// Session is 180 days so connect stays one tap.
assert.match(await sessionCookie({sub:"u1",login:"o",name:"",avatar:""}),/Max-Age=15552000/);
r=await oauth.POST(new Request("https://starfall.example/api/oauth/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",code,client_id:client.client_id,redirect_uri:"http://127.0.0.1:8765/callback",code_verifier:verifier,resource:"https://starfall.example/mcp"})}));
assert.equal(r.status,200); const tok=await r.json(); assert.ok(tok.access_token&&tok.refresh_token);
const bearer={authorization:`Bearer ${tok.access_token}`};
r=await rpc("tools/list",{},bearer); j=await r.json(); const names=j.result.tools.map(t=>t.name);
for(const n of ["starfall_memory_recall","starfall_memory_remember","starfall_memory_forget","starfall_chats_list","starfall_schedule_create","starfall_connectors_list","starfall_agent_run","starfall_api_catalog","starfall_api_call","starfall_computer"]) assert.ok(names.includes(n),n);
const call=async(name,args,headers=bearer)=>{const rr=await rpc("tools/call",{name,arguments:args},headers); return (await rr.json()).result.content[0].text};
assert.match(await call("starfall_memory_remember",{kind:"preference",text:"Likes quiet tools"}),/Remembered/);
assert.match(await call("starfall_memory_recall",{query:"quiet"}),/quiet tools/);
assert.match(await call("starfall_api_catalog",{}),/\/api\/account/); assert.match(await call("starfall_api_catalog",{}),/^\/mcp GET POST/m);
assert.match(await call("starfall_api_call",{route:"/api/auth/me",method:"GET"}),/owner@example.com/);
assert.match(await call("starfall_api_call",{route:"/api/cron",method:"POST",body:{}}),/refused|not allowed/i);
// Vault routes: api_call must resolve the owner session vault itself —
// no vault/auth params from the agent (automation + memory gaps).
assert.match(await call("starfall_api_call",{route:"/api/automation",method:"GET"}),/^200 /,"automation api_call");
assert.doesNotMatch(await call("starfall_api_call",{route:"/api/memory",method:"GET"}),/bad vault|wrong sync/i,"memory api_call vault");
// Connectors list: Upsy + defaults always listed, connected state honest.
let conn=await call("starfall_connectors_list",{});
for(const n of ["Upsy","InstaBox","DroidPod","WinPod","BrowserPod"]) assert.ok(conn.includes(n),`connectors list missing ${n}: ${conn}`);
assert.match(conn,/Upsy[^\n]*not connected/i);
const { automationVault }=await import("../api/_account.ts");
const { readProfile, writeProfile }=await import("../api/_cloud.ts");
const { vault }=await automationVault("u1"); const prof=await readProfile(vault);
prof.upsy={clientId:"c",refreshEnc:"enc",updatedAt:Date.now()};
prof.servers=[{id:"upsy",name:"Upsy",url:"https://upsy.ai/connect",scopes:["read"],paused:false,tools:[{name:"memory_read",description:"",scope:"read",allowed:true}]},
 {id:"custom1",name:"My MCP",url:"https://example.com/mcp",scopes:["read"],paused:false,tools:[{name:"ping",description:"",scope:"read",allowed:true}]}];
await writeProfile(vault,prof);
conn=await call("starfall_connectors_list",{});
assert.match(conn,/Upsy[^\n]*connected/i); assert.ok(conn.includes("My MCP")); assert.ok(conn.includes("memory_read"));
// API key create/list/revoke via signed-in settings endpoint; key shown once, Bearer works
r=await POST(new Request("https://starfall.example/api/mcp-server?action=keys",{method:"POST",headers:{"Content-Type":"application/json",cookie},body:JSON.stringify({name:"My agent"})}));
assert.equal(r.status,201); const created=await r.json(); assert.match(created.key,/^sf_/);
assert.match(await call("starfall_memory_recall",{query:"quiet"},{authorization:`Bearer ${created.key}`}),/quiet/);
r=await GET(new Request("https://starfall.example/api/mcp-server?action=keys",{headers:{cookie}})); j=await r.json();
assert.equal(j.keys.length,1); assert.ok(!JSON.stringify(j).includes(created.key));
r=await POST(new Request("https://starfall.example/api/mcp-server?action=keys/revoke",{method:"POST",headers:{"Content-Type":"application/json",cookie},body:JSON.stringify({id:created.id})}));
assert.equal(r.status,200);
assert.equal((await rpc("tools/list",{},{authorization:`Bearer ${created.key}`})).status,401);
// Refresh rotates
r=await oauth.POST(new Request("https://starfall.example/api/oauth/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"refresh_token",refresh_token:tok.refresh_token,client_id:client.client_id})}));
assert.equal(r.status,200); const tok2=await r.json(); assert.notEqual(tok2.refresh_token,tok.refresh_token);

// Connect silent-failure regression (2026-12-25): POST with a stale/
// missing session must bounce to a VISIBLE sign-in state (notice), the
// SPA must re-read the hash on hashchange (hash-only redirect otherwise
// looks identical and Connect loops silently), Connect must show
// progress, and browser-form errors must be plain HTML, never raw JSON.
r=await oauth.POST(new Request("https://starfall.example/api/oauth/authorize",{method:"POST",
 headers:{"Content-Type":"application/x-www-form-urlencoded"},
 body:new URLSearchParams({response_type:"code",client_id:client.client_id,redirect_uri:"http://127.0.0.1:8765/callback",code_challenge:challenge,code_challenge_method:"S256",state:"xyz",resource:"https://starfall.example/mcp"})}));
assert.equal(r.status,302,"stale-session POST redirects, no silent loop");
const staleQ=new URLSearchParams(new URL(r.headers.get("location"),"https://starfall.example").hash.split("?")[1]);
assert.equal(staleQ.get("signed_in"),"0"); assert.equal(staleQ.get("notice"),"session","visible reason on bounce");
assert.match(consentSrc,/hashchange/,"consent re-reads hash on hash-only redirect");
assert.match(consentSrc,/Connecting/,"Connect shows progress on tap");
assert.match(consentSrc,/notice/,"consent shows plain notice reason");
r=await oauth.POST(new Request("https://starfall.example/api/oauth/authorize",{method:"POST",
 headers:{"Content-Type":"application/x-www-form-urlencoded",Accept:"text/html"},
 body:new URLSearchParams({response_type:"code",client_id:"nope",redirect_uri:"http://127.0.0.1:8765/callback",code_challenge:challenge,code_challenge_method:"S256"})}));
assert.equal(r.status,400); assert.match(r.headers.get("content-type")||"",/text\/html/,"browser form error is plain HTML");
assert.doesNotMatch(await r.text(),/\{"error"/,"no raw JSON for browser form");

// Consent Connect hang regression (2026-12-25): Connect sat on
// "Connecting…" ~2min when the owner DO store was locked/busy — the
// vault stub fetch had no deadline, so the authorize POST waited
// unbounded. Store ops must deadline + retry reads once, authorize
// must answer a plain retry page fast, and the SPA button must
// re-enable itself (watchdog) instead of spinning forever.
{
  const store = await import("../api/_store.ts");
  process.env.STARFALL_VAULT_TIMEOUT_MS = "60";
  let calls = 0;
  const hangingStub = { fetch: () => { calls++; return new Promise(() => {}); } };
  const vault = store.createDurableObjectVault(hangingStub);
  const t0 = Date.now();
  await assert.rejects(
    store.runWithVault(vault, () => store.get("mcp-auth/clients/x.json")),
    (e) => store.isStoreTimeout(e), "locked store read deadlines, never hangs");
  assert.ok(Date.now() - t0 < 2000, `read deadline fast (${Date.now() - t0}ms)`);
  assert.equal(calls, 2, "read retried exactly once");
  // Lock clears on retry: read succeeds.
  let n = 0;
  const flakyStub = { fetch: async () => (++n === 1
    ? new Promise(() => {})
    : new Response(JSON.stringify({ value: "ok" }), { headers: { "Content-Type": "application/json" } })) };
  const got = await store.runWithVault(store.createDurableObjectVault(flakyStub),
    () => store.get("k"));
  assert.equal(await new Response(got.stream).text(), "ok", "retry after lock clears succeeds");
  // Authorize POST against a locked store: plain retry page, fast, no hang.
  // Uncached client id forces the vault read (registered client is
  // cache-served and the code is stateless, so it no longer blocks).
  const t1 = Date.now();
  r = await store.runWithVault(vault, () => oauth.POST(new Request(
    "https://starfall.example/api/oauth/authorize", { method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded", Accept: "text/html" },
      body: new URLSearchParams({ response_type: "code", client_id: "sf_client_uncached000",
        redirect_uri: "http://127.0.0.1:8765/callback", code_challenge: challenge,
        code_challenge_method: "S256", state: "xyz", resource: "https://starfall.example/mcp" }) })));
  assert.ok(Date.now() - t1 < 3000, `authorize deadlines fast (${Date.now() - t1}ms)`);
  assert.equal(r.status, 503, "locked store authorize is plain 503, not a 2min hang");
  assert.match(r.headers.get("content-type") || "", /text\/html/);
  const retryHtml = await r.text();
  assert.match(retryHtml, /tap Connect again/i, "retry page says what to do");
  assert.doesNotMatch(retryHtml, /\{"error"/, "no raw JSON on locked-store retry");
  delete process.env.STARFALL_VAULT_TIMEOUT_MS;
  assert.match(consentSrc, /setTimeout/, "consent Connecting has a watchdog");
  assert.match(consentSrc, /Still connecting/, "watchdog shows a plain still-connecting notice");
}
// agy diagnosis (2026-12-25 consent busy): timeout env parse, single
// timer, backoff cap budget, cache client metadata. Empty env used to
// parse as 0 -> clamped 50ms -> every vault op timed out as "busy";
// read retry doubled the budget past the consent watchdog; the DO
// vault ran two racing timers; readClient hit the vault on every
// authorize GET and POST even though client records never change.
{
  const store = await import("../api/_store.ts");
  const parse = (v) => {
    if (v === undefined) delete process.env.STARFALL_VAULT_TIMEOUT_MS;
    else process.env.STARFALL_VAULT_TIMEOUT_MS = v;
    return store.vaultTimeoutMs();
  };
  for (const bad of ["", "   ", "0", "-5", "abc", undefined])
    assert.equal(parse(bad), 10_000, `timeout env ${JSON.stringify(bad)} falls back, never 50ms`);
  assert.equal(parse("250"), 250);
  assert.equal(parse("2s"), 2_000, "timeout env accepts seconds suffix");
  assert.equal(parse("500ms"), 500, "timeout env accepts ms suffix");
  assert.equal(parse("999999"), 60_000, "timeout env capped");
  // Backoff cap budget: attempt + backoff + retry share ONE timeout
  // budget, never 2x. 300ms budget must finish well under 600ms.
  process.env.STARFALL_VAULT_TIMEOUT_MS = "300";
  let calls = 0;
  const hanging = store.createDurableObjectVault(
    { fetch: () => { calls++; return new Promise(() => {}); } });
  const t0 = Date.now();
  await assert.rejects(store.runWithVault(hanging, () => store.get("k")),
    (e) => store.isStoreTimeout(e), "budgeted read still deadlines");
  const elapsed = Date.now() - t0;
  assert.equal(calls, 2, "budgeted read retries exactly once");
  assert.ok(elapsed < 450, `read budget capped near one timeout (${elapsed}ms, not 600ms)`);
  // Cache client metadata: registered client reads back with the
  // vault completely hung — consent POST pays no vault read for it.
  const { readClient } = await import("../api/_mcp-auth.ts");
  process.env.STARFALL_VAULT_TIMEOUT_MS = "60";
  const cached = await store.runWithVault(
    store.createDurableObjectVault({ fetch: () => new Promise(() => {}) }),
    () => readClient(client.client_id));
  assert.equal(cached?.clientId, client.client_id, "client metadata served from cache");
  assert.deepEqual(cached.redirectUris, ["http://127.0.0.1:8765/callback"]);
  delete process.env.STARFALL_VAULT_TIMEOUT_MS;
  // Single timer: DO vault call must not nest a second deadline timer.
  const storeSrc = readFileSync(new URL("../api/_store.ts", import.meta.url), "utf8");
  assert.doesNotMatch(
    storeSrc.slice(storeSrc.indexOf("createDurableObjectVault"),
      storeSrc.indexOf("serveVaultRequest")),
    /deadline\(/, "DO vault single timer, no nested deadline");
}
// Stateless code + sf_consent skip (agy 2026-12-25 consent busy):
// consent POST with a valid sf_consent pays NO vault read (readClient
// skipped) and NO vault write (code is a signed payload), so Connect
// succeeds even with the owner DO completely hung.
{
  const store = await import("../api/_store.ts");
  const { createCode, redeemCode } = await import("../api/_mcp-auth.ts");
  assert.match(consentSrc, /name="sf_consent"/, "consent POST sends sf_consent");
  // Fresh sf_consent from the signed-in consent page.
  r = await oauth.GET(new Request(authUrl, { headers: { cookie } }));
  const q2 = new URLSearchParams(new URL(r.headers.get("location"), "https://starfall.example").hash.split("?")[1]);
  const sfConsent = q2.get("sf_consent"); assert.ok(sfConsent?.length > 20);
  process.env.STARFALL_VAULT_TIMEOUT_MS = "60";
  const hung = store.createDurableObjectVault({ fetch: () => new Promise(() => {}) });
  const t0 = Date.now();
  r = await store.runWithVault(hung, () => oauth.POST(new Request(
    "https://starfall.example/api/oauth/authorize", { method: "POST",
      headers: { cookie, "Content-Type": "application/x-www-form-urlencoded", Accept: "text/html" },
      body: new URLSearchParams({ response_type: "code", client_id: client.client_id,
        redirect_uri: "http://127.0.0.1:8765/callback", code_challenge: challenge,
        code_challenge_method: "S256", state: "xyz", resource: "https://starfall.example/mcp",
        sf_consent: sfConsent }) })));
  assert.equal(r.status, 302, "consent POST succeeds with hung vault (no DO read/write)");
  assert.ok(Date.now() - t0 < 2000, `stateless consent POST fast (${Date.now() - t0}ms)`);
  const statelessCode = new URL(r.headers.get("location")).searchParams.get("code");
  assert.ok(statelessCode?.startsWith("sf_code_"), "stateless code issued");
  // Redeem also pays no vault read; PKCE + replay guard still hold.
  const rec = await store.runWithVault(hung, () =>
    redeemCode(statelessCode, client.client_id, "http://127.0.0.1:8765/callback", verifier));
  assert.equal(rec?.login, "owner@example.com", "stateless code redeems with hung vault");
  assert.equal(await redeemCode(statelessCode, client.client_id,
    "http://127.0.0.1:8765/callback", verifier), null, "code replay rejected");
  const code2 = await store.runWithVault(hung, () => createCode(
    { sub: "u1", login: "owner@example.com", name: "Owner", avatar: "", exp: Date.now() + 1e6,
      email: "owner@example.com", accountId: "acct-owner" },
    client.client_id, "http://127.0.0.1:8765/callback", challenge, "https://starfall.example/mcp"));
  assert.equal(await redeemCode(code2, client.client_id,
    "http://127.0.0.1:8765/callback", "wrong-verifier"), null, "PKCE mismatch rejected");
  // Forged sf_consent does NOT skip validation: unknown client + bad
  // token still errors instead of issuing a code.
  r = await oauth.POST(new Request("https://starfall.example/api/oauth/authorize", { method: "POST",
    headers: { cookie, "Content-Type": "application/x-www-form-urlencoded", Accept: "text/html" },
    body: new URLSearchParams({ response_type: "code", client_id: "sf_client_forged",
      redirect_uri: "http://127.0.0.1:8765/callback", code_challenge: challenge,
      code_challenge_method: "S256", sf_consent: "forged.token.value" }) }));
  assert.equal(r.status, 400, "forged sf_consent cannot skip client validation");
  delete process.env.STARFALL_VAULT_TIMEOUT_MS;
}
// Functional audit 2027-01-02 (headless seeded mock): create hung with
// no word, failed create/revoke said nothing, and a failed list reload
// cleared the rows (a live key reading as revoked). Every key action
// needs a hard deadline, single-flight busy, and honest failure words.
{
  const { readFileSync } = await import("node:fs");
  const appSrc = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");
  assert.match(appSrc, /fetchWithTimeout\("\/api\/mcp-server\?action=keys", \{\}, 15_000\)/,
    "key list load must go through fetchWithTimeout");
  assert.match(appSrc, /if \(!r\.ok\) throw new Error\("keys load failed"\)/,
    "failed key list reload must not clear the rows");
  assert.match(appSrc, /fetchWithTimeout\("\/api\/mcp-server\?action=keys",\{method:"POST"/,
    "key create must go through fetchWithTimeout (no hang without deadline)");
  assert.match(appSrc, /if \(!r\.ok \|\| !j\?\.key\) throw new Error\("create failed"\)/,
    "create must not stay silent on a failed response");
  assert.match(appSrc, /API key could not be created just now/,
    "failed create must say so honestly");
  assert.match(appSrc, /fetchWithTimeout\("\/api\/mcp-server\?action=keys\/revoke"/,
    "key revoke must go through fetchWithTimeout");
  assert.match(appSrc, /if \(!r\.ok \|\| j\?\.ok === false\) throw new Error\("revoke failed"\)/,
    "revoke must not claim success on a failed response or ok:false body");
  assert.match(appSrc, /could not be revoked just now\. It is still active/,
    "failed revoke must say the key is still active");
  assert.doesNotMatch(appSrc, /void fetch\("\/api\/mcp-server/,
    "no MCP key fetch may bypass the deadline helper");
  // A failed first list load must not read as "no keys": honest error
  // words, keys-still-active truth, and a working retry (2027-01-02).
  assert.match(appSrc, /catch\(\(\)=>\{ if \(seq === mcpKeysLoadSeqRef\.current\) setMcpKeysError\(true\); \}\)/,
    "failed key list load must set the error state, never stay silent (latest load only: a stale failure must not banner over a fresh list)");
  assert.match(appSrc, /Your API keys could not be loaded just now\. Any keys you already made are still active/,
    "failed key list load must say keys are still active");
  assert.match(appSrc, /data-mcp-keys-retry="true"/,
    "failed key list load must offer a retry");
  assert.match(appSrc, /setMcpKeysError\(false\)/,
    "a successful key list load must clear the error state");
}
console.log("mcp oauth+bearer full-access tests passed");
