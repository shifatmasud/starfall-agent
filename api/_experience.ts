// Experience records (Jehad Hindsight lane, patterns only): receipt
// failure -> deterministic, redacted experience record -> scoped,
// expiring, augment-only hint. Code-written, never LLM-extracted;
// hints add caution/preparation, never remove a confirm.
import type { ErrorClass, Receipt } from "./_pod-contract.js";
export interface ExperienceRecord { factType:"experience"; errorClass:string; scope:string;
  evidenceIds:string[]; at:number;
  hint:{scope:string;action:string;expiresAt:number;augmentOnly:true;evidenceIds:string[]} }
const HINT_ACTION:Record<string,string>={uncertain_press:"observe_before_retry",target_not_found:"observe_tree_first",expect_failed:"verify_expect",deadline:"shorten_batch"};
export function experienceFromReceipt(r:Receipt&{scope:string;at:number}):ExperienceRecord|null{
  if(r.ok||!r.errorClass) return null;
  const evidenceIds=[`receipt:${r.jobId}`];
  return {factType:"experience",errorClass:r.errorClass,scope:r.scope,evidenceIds,at:r.at,
    hint:{scope:r.scope,action:HINT_ACTION[r.errorClass]??"add_caution",
      expiresAt:r.at+30*24*3600_000,augmentOnly:true,evidenceIds}};
}
/** Deterministic failure class from a tool error message; no raw text stored. */
export function errorClassFromMessage(message:string):ErrorClass{
  if(/timeout|timed out|deadline/i.test(message)) return "deadline";
  if(/not found|no such|missing/i.test(message)) return "target_not_found";
  if(/uncertain|unknown (result|state)/i.test(message)) return "uncertain_press";
  return "expect_failed";
}
export interface ExperienceHolder { experience?:ExperienceRecord[] }
const MAX_EXPERIENCE=50;
/** Vault persistence: caller persists the profile document; this only
 * prunes expired, dedupes same scope+class (newest wins), caps size. */
export function appendExperience(holder:ExperienceHolder,rec:ExperienceRecord,now:number):void{
  const kept=(holder.experience??[]).filter(e=>e.hint.expiresAt>now
    &&!(e.scope===rec.scope&&e.errorClass===rec.errorClass));
  holder.experience=[...kept,rec].slice(-MAX_EXPERIENCE);
}
/** Scoped, unexpired hints only. Augment-only: callers may add
 * caution/preparation, never skip a confirm or a safety gate. */
export function activeHints(holder:ExperienceHolder,scope:string,now:number){
  return (holder.experience??[]).filter(e=>e.scope===scope&&e.hint.expiresAt>now)
    .map(e=>e.hint);
}
