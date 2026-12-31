import { useEffect, useState } from "react";
import { request } from "./auth";
import {
  gate,
  nextTask,
  trendText,
  pct119,
  type Signals,
  type Topic,
  type Tracked,
  type InquiryState,
  initialInquiry,
  routesFor,
} from "./coordination";
import type { Line } from "./Team";
import type { Plan, Step } from "./inquiry";
import type { Reading } from "./Equipment";

export function focusOn(tasks: Tracked[], id: string, line?: Line) {
  const relevant = tasks.filter((t) => t.followup || t.action || t.late || t.stage === "escalate");
  const current = tasks.filter(
    (t) =>
      !!line &&
      t.start &&
      Date.parse(t.start) >= Date.parse(line.start) &&
      Date.parse(t.start) < Date.parse(line.end),
  );
  const active = id
    ? tasks.find((t) => t.id === id)
    : nextTask(relevant.length ? relevant : current.length ? current : tasks);
  const alert = nextTask(relevant.filter((t) => gate(t) !== "Verified"));
  const ambiguous = !id && (relevant.length || current.length || tasks.length) > 1;
  return { active, alert, ambiguous, missing: !!id && !active };
}
function get(key: string) {
  try {
    return sessionStorage.getItem(key) || "";
  } catch {
    return "";
  }
}
function put(key: string, data: string) {
  try {
    if (data) sessionStorage.setItem(key, data);
    else sessionStorage.removeItem(key);
  } catch {
    /* A disabled store leaves the current view operational. */
  }
}
export function useSelection(scope: string) {
  const [id, choose] = useState(() => get(scope));
  return [
    id,
    (v: string) => {
      put(scope, v);
      choose(v);
    },
  ] as const;
}
export type Check = "Standard" | "Non-standard" | "Adjustment required" | "Completed" | "Unable to verify";
export type Notes = {
  readings: Reading[];
  answers: Record<number, Check[]>;
  memory: InquiryState;
  station: number;
};
const allowed: Check[] = ["Standard", "Non-standard", "Adjustment required", "Completed", "Unable to verify"];
export function useNotes(scope: string, key: string, plan?: Plan, task?: Tracked) {
  const empty = (): Notes => {
    const index = routesFor(plan).findIndex(
      (r) => r.tag === task?.tag && r.channel === task.channel && r.sku === task.sku,
    );
    return {
      readings: [],
      answers: {},
      station: 0,
      memory: { ...initialInquiry, index: Math.max(0, index) },
    };
  };
  function restore() {
    try {
      const v = JSON.parse(get(scope)) as { key: string; data: Notes };
      const n = v.data;
      if (
        v.key !== key ||
        !Number.isInteger(n.station) ||
        n.station < 0 ||
        n.station > 3 ||
        !Array.isArray(n.readings) ||
        n.readings.length > 100 ||
        !n.readings.every(
          (r) =>
            Number.isInteger(r.index) &&
            r.index >= 0 &&
            r.index <= 3 &&
            typeof r.at === "string" &&
            ["Within range", "Unknown", "Outside range"].includes(r.state) &&
            (r.value === null || Number.isFinite(r.value)),
        ) ||
        !n.answers ||
        !Object.values(n.answers).every((a) => Array.isArray(a) && a.every((c) => allowed.includes(c))) ||
        !Array.isArray(n.memory.excluded) ||
        !Number.isSafeInteger(n.memory.index) ||
        !plan?.routes[n.memory.index] ||
        typeof n.memory.paused !== "boolean"
      )
        return empty();
      return n;
    } catch {
      return empty();
    }
  }
  const marker = scope + "|" + key;
  const [state, set] = useState(() => ({ marker, data: restore() }));
  const data = state.marker === marker ? state.data : restore();
  useEffect(() => {
    if (state.marker !== marker) set({ marker, data });
  }, [marker]);
  function update(patch: Partial<Notes>) {
    const next = { ...data, ...patch };
    put(scope, JSON.stringify({ key, data: next }));
    set({ marker, data: next });
  }
  return [data, update] as const;
}
export function chooseTopic(q: string, prior?: Topic): Topic | "explore" | undefined {
  if (
    /\b(approve|assign|submit|confirm|start|delete|execute|modify|close|ignore|override|stop the machine|control|password|release|token|credential|export|shutdown|yesterday|tomorrow|previous shift|last shift|fleet|compare machines)\b|[<>@]/.test(
      q,
    )
  )
    return;
  if (
    /(action|fix|intervention|adjustment|repair).*(work|effective|help|successful|result|improve|fail|pending)|did (it|that) (help|work)|still (open|pending)|recur|follow.up|previous action|appropriate action taken/.test(
      q,
    )
  )
    return "follow";
  if (
    /(quality|defect rate|inspection).*(increase|wors|trend|rose|fall|higher|lower|deteriorat|chang|improv|previous|last hour)|quality ka|quality barh/.test(
      q,
    )
  )
    return "quality";
  if (
    prior &&
    /^(and )?(why|how so|what about that|what changed|is it getting worse|has it increased|did it improve|show evidence|explain that|how do you know|kyun)$/.test(
      q,
    )
  )
    return prior;
  if (
    /what (should|can|do) (we|i) (inspect|check|look at|investigate)|what next|dig deeper|investigate this|which evidence|ab kya/.test(
      q,
    )
  )
    return "explore";
}
export function collaboration(
  line: Line | undefined,
  s: Signals,
  task: Tracked | undefined,
  step: Step | undefined,
  paused: boolean,
) {
  const status = task && gate(task);
  const transfer = !!line && !line.decision.hold && !!step && !paused && s.quality != null;
  const quality = s.trend
    ? (s.trend.current > s.trend.previous
        ? "Rising"
        : s.trend.current < s.trend.previous
          ? "Falling"
          : "Steady") +
      " · " +
      pct119(s.trend.current) +
      " last hour"
    : "Check hourly coverage";
  const follow =
    status === "Reinvestigate"
      ? "Supervisor review · check a different cause"
      : status === "Awaiting evidence"
        ? "Wait for both reports"
        : status === "Independent review required"
          ? "Request independent review"
          : status === "Verified"
            ? "Verified · monitor recurrence"
            : undefined;
  const investigate =
    s.highWaste ||
    s.highQuality ||
    s.highStops ||
    line?.state === "critical" ||
    line?.state === "warning" ||
    !!(s.trend && s.trend.current > s.trend.previous);
  const facts = [
    line
      ? line.waste + " / " + line.production + " wasted · " + (s.stops ?? "—") + " unplanned"
      : "Reconcile reports",
    quality,
    follow ||
      (paused
        ? "Sample check paused"
        : !investigate
          ? "Monitor next report"
          : transfer
            ? step.component + " · " + step.hypothesis
            : "Confirm sample evidence"),
  ];
  const chain = follow ? [2, 1, 0] : !line ? [0] : investigate ? (transfer ? [0, 1, 2] : [0, 1]) : [0];
  return { facts, chain, follow };
}
type Choice = {
  status: string;
  case: string | null;
  snapshot: string;
  topic: Topic;
  peer: Topic;
  strategy: "review" | "timeline" | "sample";
};
export async function consult(
  role: string,
  equipment: string,
  snapshot: string,
  id: string | undefined,
  topic: Topic | "explore",
  question: string,
  prior: Topic[],
) {
  try {
    const reply = await request<Choice>("/demo/studio/coordinate", {
      role,
      equipment,
      snapshot,
      case: id ?? null,
      topic,
      question,
      prior: prior.slice(-6),
    });
    if (reply.status === "hold" || reply.status === "clarify") return "hold";
    if (reply.snapshot !== snapshot || reply.case !== (id ?? null)) return "stale";
    if (reply.status === "accepted" && (topic === "explore" || reply.topic === topic)) return reply;
  } catch (e) {
    if (e instanceof Error && /version conflict|unknown case|forbidden/i.test(e.message)) return "stale";
  }
  return "local";
}
export function corroborate(c: Choice, s: Signals, task?: Tracked, line?: Line) {
  const peer = {
    quality: trendText(s),
    fault: "Recheck the matching defect family before selecting a cause.",
    stops: s.stops == null ? "Stop coverage incomplete." : s.stops + " distinct unplanned interruptions.",
    follow: task ? "Selected case · " + gate(task) + "." : "Choose a recorded case.",
    brief: line ? "Shift waste " + pct119(line.rate) + "." : "Hold for complete reports.",
    forecast: "Check the eight-hour scenario.",
  }[c.peer];
  const check = {
    sample: "Confirm with an independent sample.",
    timeline: "Compare the event times.",
    review: "Ask the shift lead to review.",
  }[c.strategy];
  return peer + " " + check;
}
export function measured(t?: Tracked) {
  const f = t?.followup;
  if (
    !t ||
    !f ||
    !["Verified", "Independent review required", "Reinvestigate"].includes(gate(t)) ||
    f.rates.length !== 3 ||
    f.reports.length !== 3 ||
    new Set(f.reports).size !== 3 ||
    !f.reports.every((r, i) => r === t.reports?.[i]) ||
    !f.rates.every((r) => Number.isFinite(r) && r >= 0 && r <= 100)
  )
    return;
  return { rates: f.rates, difference: f.rates[2] - f.rates[0], status: gate(t) };
}
