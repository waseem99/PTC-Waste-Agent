import type { Pulse } from "./continuity";
export function outcome(p: Pulse) {
  if (["withdrawn", "changed", "restart", "refer", "escalated", "deviation"].includes(p.status))
    return ["danger", "Supervisor review"];
  if (["recurrence", "reassess"].includes(p.status)) return ["danger", "Reinvestigate"];
  if (p.quality_check?.status === "increased") return ["danger", "Inspection count increased · review"];
  if (p.recurring) return ["danger", "Linked recurrence · review"];
  if (p.status === "verified" && p.case_status === "closed")
    return p.points.length === 3 && p.quality_check?.status === "lower"
      ? ["ok", "Verified"]
      : ["active", "Closed · verify quality"];
  if (p.case_status === "investigating")
    return ["active", p.status === "paused" ? "Paused" : "Investigating"];
  if (["decision", "review", "submit"].includes(p.status) && p.points.length >= 3)
    return p.quality_check?.status === "lower"
      ? ["active", "Improvement observed · verify"]
      : ["active", "Waste improved · check quality"];
  if (p.status === "wait") return ["active", "Awaiting comparable data"];
  return ["active", "Review pending"];
}
