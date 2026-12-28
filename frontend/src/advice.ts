import { message, type Pulse } from "./continuity";
import type { Session } from "./operatorModel";
import { normalizeSpeech } from "./shift";

export type Recommendation = {
  step: string;
  basis: "only" | "signals" | "outcomes" | "order";
  otherwise: string | null;
  comparisons: Record<
    string,
    { reviewed: number; flagged: number; review_library: boolean; examples: string[] }
  >;
};
const because = {
  only: "Only remaining check",
  signals: "More matching observations",
  outcomes: "More prior reviewed improvements at selection",
  order: "Tie resolved by published order",
};
export function explain(s: Session, p: Pulse) {
  const advice = s.advice;
  if (
    !s.pinned ||
    !advice ||
    s.version !== p.version ||
    ["changed", "withdrawn", "restart"].includes(p.status)
  )
    return "Refresh the case and check the source before continuing.";
  if (
    p.case_status !== "investigating" ||
    ["paused", "refer", "supported", "deviation", "physical"].includes(p.status)
  )
    return message(p);
  const selected = s.queue[s.index];
  const name = s.pinned.actions[selected.id].component;
  const matches = selected.reasons.join(" / ");
  const links = s.queue
    .slice(s.index)
    .flatMap((entry) =>
      entry.reasons
        .filter((r) => r.includes(" + "))
        .map((r) => s.pinned!.actions[entry.id].component + " · " + r.split(" · ")[0]),
    );
  const other = advice.otherwise && s.pinned.actions[advice.otherwise]?.component;
  const next =
    advice.step === "review_library"
      ? "Repeated flags. Ask a reviewer to check this mapping before relying on it."
      : advice.step === "check"
        ? "If supported, record evidence. If ruled out, " +
          (other ? "review " + other + " next." : "refer to a reviewer.")
        : message(p);
  return [
    name + " · " + because[advice.basis] + ".",
    matches,
    links.length ? "Shared station signal · " + links.join(" / ") + ". Cause unconfirmed." : "",
    next,
  ]
    .filter(Boolean)
    .join(" ");
}
export function history(s: Session) {
  const comparisons = Object.entries(s.advice?.comparisons ?? {});
  return comparisons.length
    ? comparisons
        .map(
          ([id, m]) =>
            id +
            " · " +
            m.reviewed +
            " verified without recurrence, " +
            m.flagged +
            " failed checks or linked recurrences." +
            (m.review_library ? " Review this library mapping." : ""),
        )
        .join(" ")
    : "No other comparable outcomes in this case scope.";
}
export function technicalQuestion(raw: string, s?: Session, p?: Pulse) {
  const q = normalizeSpeech(raw).replace(/\s+/g, " ");
  const why =
    /^(?:why (?:this (?:check|action|one)|that station)|explain (?:this )?(?:choice|recommendation)|why first|what if (?:this|it) (?:fails|is ruled out)|what happens next|yeh kyun|یہ کیوں)$/.test(
      q,
    );
  const past =
    /^(?:what worked before|similar (?:cases|incidents)|past outcomes|did this work before|pehle kya hua|پہلے کیا ہوا)$/.test(
      q,
    );
  const both =
    /^(?:why this (?:check|action) and what worked before|why this (?:one|check) and what next|why this and similar cases)$/.test(
      q,
    );
  if (!why && !past && !both) return;
  if (
    !s?.advice ||
    !s.pinned ||
    !p ||
    p.version !== s.version ||
    ["withdrawn", "restart", "changed"].includes(p.status)
  )
    return "Choose a current investigation with reviewed guidance.";
  return [why || both ? explain(s, p) : "", why || both ? p.recovery : "", past || both ? history(s) : ""]
    .filter(Boolean)
    .join(" ");
}
