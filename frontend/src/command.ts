import type { Team } from "./Team";

export type Task = {
  id: string;
  stage: "open" | "resume" | "hold" | "escalate" | "watch" | "verify" | "verified";
  step: string;
  closed: boolean;
  status: string;
  case_status: string;
  start?: string;
  late: boolean;
  tag?: string;
  component?: string;
  channel?: string;
  edition?: number;
  action?: string;
  last?: string;
  saved?: string;
  reports?: string[];
  quality?: string;
};
type Notice = { key: string; kind: string; label: string };
export type Work = {
  stage: string;
  step: string;
  tasks: Task[];
  alerts: Notice[];
  pending: number;
  awaiting: number;
  verified: number;
};
export type Command = {
  inquiries?: Record<string, import("./inquiry").Plan>;
  queue?: { ids: string[]; reason: string }[];
  leaders: string[];
  reason: string;
  lines: Record<string, Work>;
};

export function notices(command?: Command) {
  if (!command) return [];
  return Object.entries(command.lines).flatMap(([id, w]) =>
    w.alerts.map((a) => ({ ...a, id, token: JSON.stringify([id, a.kind, a.key]) })),
  );
}

export function requestTopic(text: string) {
  const q = text
    .toLowerCase()
    .trim()
    .replace(/[.!?؟]+$/, "")
    .replace(/\s+/g, " ");
  if (
    /^(?:show |open |give me )?(?:team handover|shift handoff|shift handover summary|handover summary|saved investigations|resume investigation|pichli shift ka haal|pichla case kholo|shift ka khulasa)$/.test(
      q,
    )
  )
    return { topic: "handover" };
  if (
    /^(?:which machine first|where should (?:we|i) start|who needs me|pehle (?:konsi|kaunsi|koun si) machine|kis line pe jaon|kis machine ko pehle dekhu?n)$/.test(
      q,
    )
  )
    return { topic: "priority" };
  const m = q.match(
    /^(?:(?:actually|sorry|i meant|nahi|mera matlab)[, ]+)?(?:(?:on |for )?(?:line|machine|cyg) ?([1-4])(?: pe| par)?[, ]*)?(.*?)(?: (?:on |for )?(?:line|machine|cyg) ?([1-4]))?$/,
  );
  if (!m || (m[1] && m[3])) return;
  const topic =
    /^(?:what is next|what should (?:we|i) do next|what now|next step|ab kya (?:karun|karein|karna hai)|agla (?:step|qadam)(?: kya hai)?)$/.test(
      m[2],
    )
      ? "next"
      : /^(?:did (?:it|that|the action) work|any improvement|action ka asar|kya farq para|behtari hui|kya behtari hui)$/.test(
            m[2],
          )
        ? "effect"
        : /^(?:why this machine|why this line|why that one|yeh? (?:machine|line) kyun|kyun)$/.test(m[2])
          ? "why"
          : /^(?:what is pending|what's pending|kya baqi hai|kya pending hai)$/.test(m[2])
            ? "pending"
            : "";
  return topic ? { topic, n: m[1] || m[3] } : undefined;
}

export function describe(data: Team, id: string, topic: string) {
  const w = data.command.lines[id],
    l = data.lines[id];
  if (!w || !l) return "Evidence unavailable.";
  if (topic === "why") {
    const evidence = l.state === "unknown" ? "Complete shift evidence is unavailable." : l.exchange[0].text;
    return (data.command.leaders.includes(id) ? data.command.reason + ". " : "") + evidence + " " + w.step;
  }
  if (topic === "effect") {
    const outcomes = w.tasks.filter(
      (t) =>
        t.reports &&
        (t.closed || ["action_recorded", "awaiting_verification", "escalated"].includes(t.case_status)),
    );
    if (!outcomes.length)
      return "No visible action with comparable follow-up evidence. Check the case record.";
    if (outcomes.length > 1)
      return (
        outcomes.length +
        " follow-ups. Open Team handover and choose the specific case before drawing a conclusion."
      );
    const t = outcomes[0];
    return (
      t.tag +
      " · " +
      t.action +
      " · " +
      (t.stage === "verified"
        ? "Verified improvement. "
        : t.stage === "verify"
          ? "Improvement observed. "
          : "Improvement unconfirmed. ") +
      t.step
    );
  }
  if (topic === "pending")
    return w.pending + " open cases · " + w.awaiting + " evidence or verification checks. " + w.step;
  return w.step;
}
