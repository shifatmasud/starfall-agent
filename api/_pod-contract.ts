// Pod contract D1/D2 (Jehad Benson lane, patterns only): five versioned
// verbs, one schema server-side, fake-pod conformance. Idempotent retry =
// lookup never re-run; mutating steps require Expect; uncertain press is
// never auto-retried; prepare is allowlist-only; watch never executes;
// undo is honest about irreversibility. No shell/eval in contract.
export const POD_VERBS = ["pod_observe","pod_act","pod_prepare","pod_watch","pod_undo"] as const;
export const CONTRACT_VERSION = 1;
export type Origin = "user"|"screen"|"web"|"schedule"|"routine"|"mcp";
export interface PodEnvelope { idempotencyKey:string; deadlineMs:number; origin:Origin; jobId:string; traceId:string }
export type Selector = {kind:"semantic";label:string}|{kind:"nodeId";id:string}|{kind:"dom";css:string}|{kind:"text";text:string}|{kind:"point";x:number;y:number;snap:true};
export type Expect = {kind:"screen_changed"}|{kind:"text_visible";text:string}|{kind:"text_gone";text:string};
export interface ActStep { op:string; target?:Selector; args?:unknown; expect?:Expect }
export interface ActRequest { env:PodEnvelope; steps:ActStep[] }
export type ErrorClass = "target_not_found"|"expect_failed"|"uncertain_press"|"not_reversible"|"banned_op"|"deadline";
export interface Receipt { ok:boolean; verb:string; jobId:string; stepsRun:number; replayed?:boolean;
  errorClass?:ErrorClass; retryable?:boolean; redaction:{shapes:string[];storedRaw:false} }
const MUTATING = new Set(["tap","type","swipe","press","open_app","submit"]);
const BANNED = new Set(["shell","eval","exec"]);
export const MAX_STEPS = 12;
export function validateAct(req:ActRequest):string|null{
  if(!req.env?.idempotencyKey) return "idempotencyKey required";
  if(!(req.env.deadlineMs>0)) return "deadlineMs required";
  if(req.steps.length>MAX_STEPS) return `too many steps (max ${MAX_STEPS})`;
  for(const s of req.steps){
    if(BANNED.has(s.op)) return `banned op ${s.op}`;
    if(MUTATING.has(s.op)&&!s.expect) return `mutating step ${s.op} requires expect`;
  }
  return null;
}
export function canonicalJson(v:unknown):string{
  if(Array.isArray(v)) return `[${v.map(canonicalJson).join(",")}]`;
  if(v&&typeof v==="object") return `{${Object.keys(v as object).sort().map(k=>`${JSON.stringify(k)}:${canonicalJson((v as Record<string,unknown>)[k])}`).join(",")}}`;
  return JSON.stringify(v)??"null";
}
const REDACTION = {shapes:["otp","bd_mobile","card"],storedRaw:false as const};
interface FakeScreen { texts:string[]; nodes:{id:string;label:string}[] }
// D2 fake pod: deterministic conformance double every real pod must match.
export class FakePod {
  runs=0; private done=new Map<string,Receipt>(); private screen:FakeScreen; private uncertain:boolean;
  constructor(opts:{screen?:FakeScreen;uncertain?:boolean}={}){ this.screen=opts.screen??{texts:[],nodes:[]}; this.uncertain=!!opts.uncertain; }
  observe(_req:{env:PodEnvelope}){ return {ok:true,verb:"pod_observe",grounding:"tree",texts:this.screen.texts,redaction:REDACTION}; }
  act(req:ActRequest):Receipt{
    const prior=this.done.get(req.env.idempotencyKey);
    if(prior) return {...prior,replayed:true};
    const bad=validateAct(req);
    this.runs++;
    let receipt:Receipt;
    if(bad) receipt={ok:false,verb:"pod_act",jobId:req.env.jobId,stepsRun:0,errorClass:"banned_op",retryable:false,redaction:REDACTION};
    else if(this.uncertain) receipt={ok:false,verb:"pod_act",jobId:req.env.jobId,stepsRun:1,errorClass:"uncertain_press",retryable:false,redaction:REDACTION};
    else {
      let stepsRun=0,errorClass:ErrorClass|undefined;
      for(const s of req.steps){ stepsRun++;
        const label=s.target?.kind==="semantic"?s.target.label:s.target?.kind==="text"?s.target.text:"";
        if(label&&!this.screen.texts.includes(label)&&!this.screen.nodes.some(n=>n.label===label)){ errorClass="target_not_found"; break; }
      }
      receipt={ok:!errorClass,verb:"pod_act",jobId:req.env.jobId,stepsRun,errorClass,retryable:errorClass==="target_not_found",redaction:REDACTION};
    }
    this.done.set(req.env.idempotencyKey,receipt);
    return receipt;
  }
  prepare(req:{env:PodEnvelope;action:string;app?:string}){
    const allow=new Set(["open_app","prefetch_tree","warm"]);
    return {ok:allow.has(req.action),verb:"pod_prepare",prepared:allow.has(req.action),mutates:false,redaction:REDACTION};
  }
  watch(_req:{env:PodEnvelope;condition:string}){ return {ok:true,verb:"pod_watch",executes:false,notifyOnly:true,redaction:REDACTION}; }
  undo(_req:{env:PodEnvelope;journalId:string}){ return {ok:false,reversible:false,errorClass:"not_reversible" as ErrorClass}; }
}
