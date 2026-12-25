// Jehad D1/D2: pod contract + fake-pod conformance + experience records.
import assert from "node:assert";
import { POD_VERBS, validateAct, canonicalJson, FakePod } from "../api/_pod-contract.ts";
import { experienceFromReceipt } from "../api/_experience.ts";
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
console.log("pod-contract ok");
