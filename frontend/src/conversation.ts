import type { Memory, Plan, Step } from "./inquiry";
import type { Team } from "./Team";
export type Followup = {
  kind: "case" | "simulation";
  label: string;
  status: "observed" | "review" | "pending" | "verified";
  windows: number;
  step: string;
  reports: string[];
  rates: number[];
  quality: (number | null)[];
};
export const outcomes = {
  observed: "Improvement observed",
  review: "Recheck needed",
  pending: "Awaiting evidence",
  verified: "Verified improvement",
};
export type Turn = { label: string; reply: string; agent?: string; past?: boolean };
export type ThreadRecord = { id: string; role?: string; team: Team; turns: Turn[]; open: boolean };

export function carry(previous: ThreadRecord | undefined, id: string, role: string | undefined, team: Team) {
  if (!previous || previous.id !== id || previous.role !== role) return;
  const a = previous.team.lines[id],
    b = team.lines[id];
  if (!a || !b || a.state === "unknown" || b.state === "unknown" || a.edition !== b.edition || b.end < a.end)
    return;
  const safe = new Set(team.command.lines[id].tasks.map((t) => t.id));
  if (previous.team.command.lines[id].tasks.some((t) => !safe.has(t.id))) return;
  // Keep the operator's place, never reuse an answer as active evidence.
  return { open: previous.open, turns: previous.turns.slice(-12).map((t) => ({ ...t, past: true })) };
}
export const clean = (q: string) =>
  q
    .trim()
    .toLowerCase()
    .replace(/[.?!؟۔]+$/, "")
    .replace(/\s+/g, " ");
export function recall(s: Step) {
  const prior = s.earlier;
  if (s.repeated) return s.component + " · recurrence recorded. Recheck with a supervisor before reuse.";
  if (s.referred) return s.component + " · referred for review. Do not reuse.";
  if (!prior) return s.component + " · No comparable verified result from an earlier shift in this scope.";
  return (
    s.component +
    " · " +
    prior.count +
    " verified prior result" +
    (prior.count === 1 ? "" : "s") +
    ". Last follow-up " +
    prior.latest.slice(0, 16).replace("T", " ") +
    " UTC. Recheck this sample."
  );
}

export function detail(f: Followup) {
  const trend = f.rates.length ? " Waste " + f.rates.map((v) => v.toFixed(2) + "%").join(" → ") + "." : "";
  const quality = f.quality.length
    ? " Inspections " + f.quality.map((n) => n ?? "pending").join(" → ") + "."
    : "";
  return outcomes[f.status] + ". " + f.step + trend + quality;
}
export function contextReply(plan: Plan, m: Memory, steps: Step[], q: string, current: string) {
  const follow = plan.followups || [];
  if (
    /^(?:follow[- ]?up|how did it go|what happened after (?:that|the action)|did it help|koi farq para|koi farq pada|asar hua|kya asar hua|behtari aayi|nayi report kya kehti hai)$/.test(
      q,
    ) ||
    (follow.some((f) => f.kind === "simulation") &&
      /^(?:did it work|action ka asar|any improvement)$/.test(q))
  ) {
    const reply = !follow.length
      ? "No visible intervention with follow-up evidence yet."
      : follow.length === 1
        ? follow[0].label + " · " + detail(follow[0])
        : "Several interventions are visible. Choose one follow-up below.";
    return { label: "Follow-up", reply, agent: "Quality" };
  }
  if (
    /^(?:earlier shifts|what worked before|have we seen this before|previous result|pichli dafa kya hua|pehle bhi hua tha|pehle kya kaam aya|pichli shift mein kya hua)$/.test(
      q,
    )
  ) {
    const reply =
      m.paused || m.referral
        ? current
        : steps.length
          ? steps.map(recall).join(" ")
          : (plan.routes.length ? "Confirm the defect, channel and sample type first. " : "") + current;
    return { label: "Earlier shifts", reply, agent: "Technical" };
  }
  if (
    /^(?:what does quality say|quality ka kya kehna hai|quality kya keh rahi hai|why (?:are they|do they) disagree|quality ka result|kya masla hai)$/.test(
      q,
    )
  ) {
    return {
      label: "Inspection evidence",
      agent: "Quality",
      reply: plan.messages.find((x) => x.agent === "Quality")?.text || plan.question,
    };
  }
  if (
    /^(?:yes|no|haan|han|ji|nahi|nahin|ok|the same|same|wohi|that one|do it|kar do|d-[a-z] (?:or|ya) d-[a-z])$/.test(
      q,
    )
  ) {
    return {
      label: "Clarification",
      reply: "Please give one explicit observation. " + current,
      agent: "Technical",
    };
  }
}

// Only resolve a pronoun when the last answer identifies a single current subject.
export function followQuestion(q: string, turn: Turn | undefined, plan: Plan) {
  if (
    !turn ||
    turn.past ||
    !/^(?:why|why is that|why so|kyun|aisa kyun|iski wajah|how do you know|kaise pata chala)$/.test(q)
  )
    return;
  const items = plan.followups || [];
  const selected = items.filter(
    (f) => f.label === turn.label || (turn.label === "Follow-up" && items.length === 1),
  );
  if (selected.length === 1) {
    const f = selected[0];
    return {
      agent: "Quality",
      label: f.label,
      reply:
        detail(f) +
        " " +
        (f.reports.length ? "Reports · " + f.reports.join(" / ") : "No comparable report yet."),
    };
  }
  if (turn.label === "Inspection evidence")
    return { agent: "Quality", label: "Inspection evidence", reply: plan.review?.challenge || plan.question };
  if (turn.label === "Earlier shifts")
    return {
      agent: "Technical",
      label: "Earlier shifts",
      reply:
        "I compare only earlier verified reports for this machine, procedure, defect, channel, sample type and station. Repeated incidents require review.",
    };
}
