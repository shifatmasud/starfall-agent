// Routine/trigger output contract (pattern idea from Botstack routines,
// MIT; original code): a scheduled turn knows the owner is NOT waiting,
// so output is a finished, self-contained delivery — never a question
// expecting a reply. Risky/ambiguous work delivers to push + the
// confirm queue (visible next app open); done/reminder to push only.
export type RoutineKind = "done" | "needs-yes" | "failed" | "reminder";
export interface RoutineOutput {
  title: string; body: string; ownerWaiting: false;
  deliver: ("push" | "confirm-queue")[];
}
const TITLES: Record<RoutineKind, string> = {
  done: "Starfall done", "needs-yes": "Starfall needs your yes",
  failed: "Starfall could not finish", reminder: "Starfall reminder",
};
export function formatRoutineOutput(x: {
  kind: RoutineKind; action: string; result?: string;
}): RoutineOutput {
  const action = x.action.trim().slice(0, 160);
  const result = (x.result ?? "").trim().slice(0, 140);
  const body = x.kind === "done" && result ? `${action} — ${result}`
    : x.kind === "needs-yes" ? `${action} — open Starfall to confirm. Risky steps never run silently.`
    : x.kind === "failed" ? `${action} — open Starfall to see it.`
    : action;
  return {
    title: TITLES[x.kind], body, ownerWaiting: false,
    deliver: x.kind === "needs-yes" || x.kind === "failed"
      ? ["push", "confirm-queue"] : ["push"],
  };
}
