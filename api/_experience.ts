// Experience records (Jehad Hindsight lane, patterns only): receipt
// failure -> deterministic, redacted experience record -> scoped,
// expiring, augment-only hint. Code-written, never LLM-extracted;
// hints add caution/preparation, never remove a confirm.
import type { Receipt } from "./_pod-contract.js";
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
