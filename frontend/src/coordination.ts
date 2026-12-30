import type { Line } from "./Team";
import type { Plan } from "./inquiry";
import type { Task } from "./command";
import type { Followup } from "./conversation";
import type { Row } from "./factory";
import type { Reading } from "./Equipment";

export type Limits = { waste: number; quality: number; stops: number; sample: number };
export const training: Limits = { waste: 4, quality: 1.2, stops: 1, sample: 300 };
export const pct119 = (x: number | null) => (x == null ? "Unavailable" : x.toFixed(2) + "%");
export function indicators(l: Line | undefined, r: Row | undefined, limits: Limits) {
  const quarters = l ? (Date.parse(l.end) - Date.parse(l.start)) / 900000 : 0;
  const quantities = l?.quality.counts;
  const count =
    quantities && Object.values(quantities).every((x) => Number.isSafeInteger(x) && x >= 0)
      ? Object.values(quantities).reduce((a, b) => a + b, 0)
      : null;
  const sample = quarters * limits.sample;
  // Each training quarter has a specified synthetic sample. Never infer this from production or defect share.
  const q = r?.quality?.quality;
  const observed = q?.defect_quantities;
  const consistent =
    !!l &&
    q?.observations === quarters &&
    !!observed &&
    !!quantities &&
    Object.keys(observed).length === Object.keys(quantities).length &&
    Object.entries(quantities).every(([k, v]) => observed[k] === v);
  const periods = q?.intervals;
  const aligned =
    l &&
    periods?.length === quarters &&
    periods.every(
      (v, i) =>
        Date.parse(v.start) === Date.parse(l.start) + i * 900000 &&
        v.defects &&
        Object.values(v.defects).every((n) => Number.isSafeInteger(n) && n >= 0),
    );
  const totals = aligned ? periods.map((p) => Object.values(p.defects!).reduce((a, b) => a + b, 0)) : [];
  const quality =
    consistent &&
    aligned &&
    totals.every((n) => n <= limits.sample) &&
    totals.reduce((a, b) => a + b, 0) === count &&
    count != null &&
    Number.isSafeInteger(quarters) &&
    quarters > 0 &&
    Number.isSafeInteger(sample) &&
    sample > 0 &&
    count <= sample
      ? (100 * count) / sample
      : null;
  const history = r?.quality?.machine.stop_windows;
  const h = history?.hours;
  const covered =
    !!l &&
    h?.length === quarters / 4 &&
    h.every(
      (v, i) =>
        v.coverage_complete &&
        v.stops != null &&
        v.unplanned_stop_seconds != null &&
        Date.parse(v.start) === Date.parse(l.start) + i * 3600000 &&
        Date.parse(v.end) === Date.parse(v.start) + 3600000,
    );
  const stops = covered && history?.overall.coverage_complete ? history.overall.stops : null;
  const ratio = (arr: number[]) => (100 * arr.reduce((a, b) => a + b, 0)) / (arr.length * limits.sample);
  const trend =
    quality != null && totals.length >= 8 && quarters % 4 === 0
      ? {
          current: ratio(totals.slice(-4)),
          previous: ratio(totals.slice(-8, -4)),
          rolling: ratio(totals.slice(-12)),
          hours: Math.min(3, quarters / 4),
        }
      : undefined;
  return {
    trend,
    timeline: covered && history?.overall.coverage_complete ? r?.quality?.machine.timeline : null,
    quality,
    count,
    sample,
    stops,
    hours: covered ? h : undefined,
    highQuality: quality != null && quality > limits.quality,
    highWaste: !!l && l.rate > limits.waste,
    highStops: stops != null && stops > limits.stops,
  };
}
export type Signals = ReturnType<typeof indicators>;

export function routesFor(plan?: Plan) {
  return (plan?.routes || []).map((r) => ({
    ...r,
    steps: r.steps
      .map((s, i) => ({ ...s, i }))
      .sort(
        (a, b) =>
          Number(!!a.referred || !!a.repeated) - Number(!!b.referred || !!b.repeated) ||
          (b.earlier?.count || 0) - (a.earlier?.count || 0) ||
          a.i - b.i,
      ),
  }));
}
export type Tracked = Task & { sku?: string; followup?: Followup | null };
export function gate(t: Tracked) {
  const f = t.followup;
  if (
    t.stage === "escalate" ||
    t.late ||
    f?.status === "review" ||
    t.quality === "increased" ||
    t.quality === "not_sustained" ||
    ["changed", "withdrawn", "restart", "recurrence", "reassess", "deviation", "refer", "escalated"].includes(
      t.status,
    )
  )
    return "Reinvestigate";
  if (!f) return t.stage === "open" ? "Open" : t.stage === "resume" ? "In progress" : "Review pending";
  const complete =
    f.kind === "case" &&
    f.windows === 2 &&
    t.reports?.length === 3 &&
    f.reports.length === 3 &&
    new Set(f.reports).size === 3 &&
    f.reports.every((r, i) => !!r && t.reports?.[i] === r) &&
    f.rates.length === 3 &&
    f.quality.length === 3 &&
    f.rates.every((v) => Number.isFinite(v) && v >= 0 && v <= 100) &&
    f.quality.every((v) => v != null && Number.isSafeInteger(v) && v >= 0);
  if (!complete) return "Awaiting evidence";
  if (
    f.rates.slice(1).some((v) => v >= f.rates[0]) ||
    f.quality.slice(1).some((v) => (v as number) >= (f.quality[0] as number))
  )
    return "Reinvestigate";
  if (t.quality !== "lower") return "Review pending";
  if (
    f.status === "verified" &&
    t.stage === "verified" &&
    t.closed &&
    t.case_status === "closed" &&
    t.status === "verified"
  )
    return "Verified";
  if (f.status === "observed" && t.stage === "verify") return "Independent review required";
  return "Review pending";
}
export function nextTask(tasks: Tracked[]) {
  const order = [
    "Reinvestigate",
    "Independent review required",
    "Review pending",
    "Awaiting evidence",
    "In progress",
    "Open",
    "Verified",
  ];
  return [...tasks].sort((a, b) => order.indexOf(gate(a)) - order.indexOf(gate(b)))[0];
}
export function stationState(history: Reading[], index: number) {
  const points = history.filter((r) => r.index === index);
  const v = points.at(-1);
  if (!v) return "Not checked";
  if (v.state === "Unknown") return "Escalate";
  if (v.state === "Outside range")
    return points.at(-2)?.state === "Outside range" ? "Escalate" : "Adjustment review";
  return points.some((r) => r.state !== "Within range") ? "Awaiting evidence" : "Standard checked";
}
export type Topic = "quality" | "fault" | "follow" | "stops" | "forecast" | "brief";
export function routeTopic(q: string): Topic | undefined {
  if (
    /\b(approve|close|execute|delete|assign|change|release|override|ignore|control|start|shutdown|adjust|set|modify|previous|yesterday|last|compare|versus|vs|fleet|all (machines|lines)|between|total|history|earlier|highest|lowest|export|password)\b|[<>@]/i.test(
      q,
    )
  )
    return;
  if (
    /did (it|the action|that) work|pending actions?|verify (the )?(result|action)|follow[- ]?up|improvement verified|recur|still pending|action status/.test(
      q,
    )
  )
    return "follow";
  if (/forecast|eight hours|8 hours|unresolved|projected|drift/.test(q)) return "forecast";
  if (
    /(root cause|possible causes?|causing|troubleshoot|why .*waste|why .*defect|what .*wrong|fault|wajah)/.test(
      q,
    )
  )
    return "fault";
  if (/\b(quality|defect rate|inspection rate|quality defects|muaina)\b/.test(q)) return "quality";
  if (/\b(stops?|downtime|rukawat)\b/.test(q)) return "stops";
  if (/shift briefing|brief me|how are we doing|shift status/.test(q)) return "brief";
}
export type InquiryState = { index: number; excluded: string[]; paused: boolean };
export const initialInquiry: InquiryState = { index: 0, excluded: [], paused: false };
export function candidate(plan: Plan | undefined, m: InquiryState) {
  const route = routesFor(plan)[m.index];
  const step = m.paused
    ? undefined
    : route?.steps.find((s) => !s.referred && !s.repeated && !m.excluded.includes(s.action));
  return { route, step };
}
export function trendText(s: Signals) {
  const t = s.trend;
  if (!t) return "Trend unavailable. Need two complete comparable hours.";
  const d = t.current - t.previous;
  return (
    "Latest hour " +
    pct119(t.current) +
    " vs previous hour " +
    pct119(t.previous) +
    " · " +
    (d === 0 ? "unchanged" : (d > 0 ? "rose" : "fell") + " by " + Math.abs(d).toFixed(2) + " pp") +
    ". " +
    t.hours +
    " h rolling rate " +
    pct119(t.rolling) +
    "."
  );
}
export function followSummary(t: Tracked) {
  const f = t.followup,
    verdict = gate(t);
  const prefix = "Case " + t.id.slice(-7) + " · " + verdict + ". ";
  const evidence = f?.rates.length
    ? "Waste " +
      f.rates.map(pct119).join(" → ") +
      ". Defect counts " +
      (f.quality.map((v) => v ?? "pending").join(" → ") || "pending") +
      ". "
    : "";
  const next =
    verdict === "Reinvestigate"
      ? "Escalate to the supervisor and check the next supported cause."
      : verdict === "Awaiting evidence"
        ? "Wait for two complete, matching reports."
        : verdict === "Open"
          ? "No recorded action to assess. " + t.step
          : verdict === "Review pending"
            ? "Check the current evidence with the reviewer."
            : t.step;
  return prefix + evidence + next;
}
export function finding(
  topic: Topic,
  line: Line | undefined,
  s: Signals,
  l: Limits,
  plan: Plan | undefined,
  tasks: Tracked[],
  forecast: string,
  question: string,
  memory: InquiryState = initialInquiry,
) {
  if (topic === "forecast") return { who: 0, chain: [0], text: forecast };
  if (topic === "follow") {
    const t = tasks.length === 1 ? tasks[0] : undefined;
    return {
      who: 2,
      chain: [2, 1, 0],
      text: t
        ? followSummary(t)
        : tasks.length
          ? "Choose a case in Actions before assessing improvement."
          : "No corrective action is available to verify. Check the case history.",
    };
  }
  if (!line)
    return {
      who: 0,
      chain: [0],
      text: "Shift coverage is incomplete. Hold the investigation until the reports reconcile.",
    };
  const { route, step: first } = candidate(plan, memory);
  const tag = route?.tag;
  const available =
    first &&
    s.quality != null &&
    !line.decision.hold &&
    line.paths.some((p) => p.channel === route.channel && p.tag === tag) &&
    line.quality.matches.some((m) => m.tag === tag);
  const cause = available
    ? "A possible cause for " +
      tag +
      " on channel " +
      route.channel +
      " is " +
      first.hypothesis.toLowerCase() +
      ". " +
      first.inspection
    : memory.paused
      ? "Review paused. Request an independent sample check."
      : memory.excluded.length && !first
        ? "No supported check remains. Escalate for review."
        : "Cause unconfirmed. Reconcile the sample, channel and inspection evidence.";
  const quality =
    s.quality == null
      ? "Quality rate unavailable. Check quarter-hour coverage."
      : "Training defect rate " +
        pct119(s.quality) +
        " vs " +
        pct119(l.quality) +
        " target (" +
        s.count +
        " defects / " +
        s.sample +
        " assumed inspections).";
  const stop =
    s.stops == null
      ? "Stop history unavailable."
      : s.stops +
        " distinct unplanned " +
        (s.stops === 1 ? "stop" : "stops") +
        " vs " +
        l.stops +
        " allowed for this shift.";
  if (topic === "quality")
    return {
      who: 1,
      chain: s.highQuality && available ? [0, 1, 2] : [0, 1],
      text:
        quality +
        " " +
        trendText(s) +
        (s.highQuality
          ? available
            ? " Above target. Forge recommends a sample check."
            : " Above target. Reconcile inspection evidence."
          : ""),
    };
  if (topic === "stops")
    return {
      who: s.highStops ? 2 : 0,
      chain: s.highStops ? [0, 2] : [0],
      text:
        stop +
        (s.stops != null
          ? " " +
            (s.hours!.reduce((a, h) => a + (h.unplanned_stop_seconds ?? 0), 0) / 60).toFixed(1) +
            " minutes down."
          : ""),
    };
  if (topic === "fault") {
    const rise = /ris|increas|went up|jump|spike/.test(question);
    const change = rise && !line.decision.triggers.includes("rise") ? "No confirmed hourly rise. " : "";
    return {
      who: available ? 2 : 1,
      chain: available ? [0, 1, 2] : [0, 1],
      text: change + "Waste " + pct119(line.rate) + ". " + quality + " " + cause,
    };
  }
  return {
    who: 0,
    chain: available ? [0, 1, 2] : [0, 1],
    text: "Shift waste " + pct119(line.rate) + " vs " + pct119(l.waste) + ". " + quality + " " + stop,
  };
}
export function csvText(rows: (string | number | null | undefined)[][]) {
  return rows
    .map((row) =>
      row
        .map((x) => {
          const v = String(x ?? "Unavailable");
          return '"' + (/^[\s]*[=+@-]/.test(v) ? "'" : "") + v.replaceAll('"', '""') + '"';
        })
        .join(","),
    )
    .join("\r\n");
}
