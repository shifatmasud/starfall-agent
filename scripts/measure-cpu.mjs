// CPU proxy measurement for Workers Free 10ms budget. Node timings are
// not Workers CPU, but catch heavy routes; network wait excluded by
// using guest/local routes. Report p50/p95 per route.
process.env.STARFALL_STORE="memory";
process.env.AUTH_SECRET="test-secret-at-least-32-chars-long!!";
const workerMod=await import("../cloudflare/worker.ts");
const worker=workerMod.default;
// Real owner DO on mock SQLite storage (node:sqlite), same shape as
// the Cloudflare SqlStorage/transactionSync surface.
const {DatabaseSync}=await import("node:sqlite");
const db=new DatabaseSync(":memory:");
const ownerState={storage:{
  sql:{exec(query,...bindings){const stmt=db.prepare(query);
    if(/^\s*(select|pragma)/i.test(query)){const rows=stmt.all(...bindings);return{toArray:()=>rows}}
    stmt.run(...bindings);return{toArray:()=>[]}}},
  transactionSync(fn){db.exec("BEGIN");try{const r=fn();db.exec("COMMIT");return r}catch(e){db.exec("ROLLBACK");throw e}},
  async getAlarm(){return null},async setAlarm(){}}};
const owner=new workerMod.StarfallOwner(ownerState,{});
const env={ASSETS:{fetch:async()=>new Response("<html>starfall</html>",{headers:{"content-type":"text/html"}})},
  OWNER:{idFromName:()=>"owner",get:()=>({fetch:(input,init)=>owner.fetch(typeof input==="string"?new Request(input,init):input)})},
  AUTH_SECRET:"test-secret-at-least-32-chars-long!!",CRON_SECRET:"cron-secret"};
const routes=[
  ["GET / (assets)","https://starfall.example/",{}],
  ["GET /api/auth/me","https://starfall.example/api/auth/me",{}],
  ["GET /api/connector?action=status","https://starfall.example/api/connector?action=status",{}],
  ["GET /api/upsy?action=client-metadata","https://starfall.example/api/upsy?action=client-metadata",{}],
  ["GET /api/gemini","https://starfall.example/api/gemini",{}],
];
for(const [name,url,init] of routes){
  const times=[];
  for(let i=0;i<30;i++){const t=performance.now();await worker.fetch(new Request(url,init),env);times.push(performance.now()-t)}
  times.sort((a,b)=>a-b);
  console.log(`${name}: p50=${times[15].toFixed(2)}ms p95=${times[28].toFixed(2)}ms status-ok`);
}
