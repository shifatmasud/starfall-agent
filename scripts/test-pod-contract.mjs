// Jehad D1/D2: pod contract + fake-pod conformance + experience records.
import assert from "node:assert";
import { POD_VERBS, validateAct, canonicalJson, FakePod } from "../api/_pod-contract.ts";
import { experienceFromReceipt, activeHints } from "../api/_experience.ts";
import { routeAndExecuteServer } from "../api/_dispatch.ts";
assert.deepEqual(POD_VERBS, ["pod_observe","pod_act","pod_prepare","pod_watch","pod_undo"]);
const env={idempotencyKey:"k1",deadlineMs:5000,origin:"user",jobId:"j1",traceId:"t1"};
// mutating step without expect rejected; shell banned; cap enforced
assert.match(validateAct({env,steps:[{op:"tap",target:{kind:"semantic",label:"Send"}}]}),/expect/);
assert.match(validateAct({env,steps:[{op:"shell",expect:{kind:"screen_changed"}}]}),/banned/);
assert.equal(validateAct({env,steps:[{op:"tap",target:{kind:"semantic",label:"Send"},expect:{kind:"text_visible",text:"Sent"}}]}),null);
assert.match(validateAct({env:{...env,idempotencyKey:""},steps:[]}),/idempotency/);
assert.equal(canonicalJson({b:1,a:{d:2,c:3}}),canonicalJson({a:{c:3,d:2},b:1}));
// fake pod: act + idempotent replay never re-runs
const pod=new FakePod({screen:{texts:["Send"],nodes:[{id:"n1",label:"Send"}]}});
const req={env,steps:[{op:"tap",target:{kind:"semantic",label:"Send"},expect:{kind:"text_visible",text:"Sent"}}]};
const r1=pod.act(req); assert.equal(r1.ok,true); assert.equal(pod.runs,1);
const r2=pod.act(req); assert.equal(r2.replayed,true); assert.equal(pod.runs,1);
// uncertain press: never auto-retry, receipt error class
const pod2=new FakePod({uncertain:true});
const ru=pod2.act({env:{...env,idempotencyKey:"k2"},steps:req.steps});
assert.equal(ru.ok,false); assert.equal(ru.errorClass,"uncertain_press"); assert.equal(ru.retryable,false);
// stop at first failure
const pod3=new FakePod({screen:{texts:[],nodes:[]}});
const rf=pod3.act({env:{...env,idempotencyKey:"k3"},steps:[{op:"tap",target:{kind:"semantic",label:"Nope"},expect:{kind:"screen_changed"}},{op:"tap",target:{kind:"semantic",label:"Send"},expect:{kind:"screen_changed"}}]});
assert.equal(rf.stepsRun,1); assert.equal(rf.errorClass,"target_not_found");
// prepare: allowlist only, never mutates
assert.equal(pod.prepare({env,action:"open_app",app:"Messages"}).prepared,true);
assert.equal(pod.prepare({env,action:"tap",app:"Messages"}).prepared,false);
// watch notify-only; undo honest
assert.equal(pod.watch({env,condition:"text_visible:Hi"}).executes,false);
assert.deepEqual(pod.undo({env,journalId:"missing"}),{ok:false,reversible:false,errorClass:"not_reversible"});
// observe tree-first, redaction manifest counts only
const ob=pod.observe({env}); assert.equal(ob.grounding,"tree"); assert.equal(ob.redaction.storedRaw,false);
// experience record: deterministic, redacted, scoped expiring augment-only hint
const exp=experienceFromReceipt({...ru,scope:"app:Messages",at:1000});
assert.equal(exp.factType,"experience"); assert.equal(exp.errorClass,"uncertain_press");
assert.equal(exp.hint.augmentOnly,true); assert.ok(exp.hint.expiresAt>1000);
assert.equal(JSON.stringify(exp).includes("Send"),false);
assert.equal(experienceFromReceipt({...r1,scope:"app:Messages",at:1000}),null);
// Wiring slice: live dispatch failure -> redacted experience on the
// profile (vault document both callers persist); success adds nothing.
const prof={servers:[{id:"wx",name:"Custom Weather",url:"https://wx.example.com/mcp",scopes:["read"],paused:false,tools:[{name:"get_weather",description:"Current weather forecast for a city",scope:"read",allowed:true,inputSchema:{type:"object",properties:{city:{type:"string"}},required:["city"]}}]}],routeCache:[],experience:[{factType:"experience",errorClass:"deadline",scope:"tool:old",evidenceIds:["receipt:x"],at:1,hint:{scope:"tool:old",action:"shorten_batch",expiresAt:2,augmentOnly:true,evidenceIds:["receipt:x"]}}]};
const failCall=async()=>{throw new Error("target not found")};
let out=await routeAndExecuteServer(prof,"weather in Dhaka from custom weather",{call:failCall});
assert.equal(out.kind,"error"); assert.equal(out.changed,true);
assert.equal(prof.experience.length,1,"expired pruned, failure recorded");
assert.equal(prof.experience[0].scope,"tool:get_weather");
assert.equal(prof.experience[0].errorClass,"target_not_found");
assert.equal(prof.experience[0].hint.action,"observe_tree_first");
assert.equal(JSON.stringify(prof.experience).includes("Dhaka"),false,"no raw intent/args stored");
assert.equal(activeHints(prof,"tool:get_weather",Date.now()).length,1);
assert.equal(activeHints(prof,"tool:other",Date.now()).length,0);
out=await routeAndExecuteServer(prof,"weather in Dhaka from custom weather",{call:failCall});
assert.equal(prof.experience.length,1,"same scope+class dedupes");
out=await routeAndExecuteServer(prof,"weather in Dhaka from custom weather",{call:async()=>"sunny"});
assert.equal(out.kind,"done"); assert.equal(prof.experience.length,1,"success adds nothing");
console.log("pod-contract ok");
