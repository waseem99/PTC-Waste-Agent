import { request } from "./auth";
import type { Case, Equipment, Page } from "./main";
import { fmt, date, query, type WindowRange } from "./presentation";
import { format, value, type Row } from "./factory";
import { metrics, number } from "./metrics";
import { bounds, trend, names, objectives, type Objective, type Decision } from "./decision";

export type Weights = NonNullable<Decision["weights"]>;
export function priorityScore(rows: Row[], range: WindowRange, weights: Weights) {
  const keys = objectives.filter((m) => weights[m] != null);
  const sum = keys.reduce((n, m) => n + weights[m]!, 0);
  const description =
    !Number.isFinite(sum) || sum <= 0
      ? "Invalid weights"
      : keys.map((m) => metrics[m][0] + " " + fmt((100 * weights[m]!) / sum, true)).join(" · ");
  const empty = {
    leaders: [] as Row[],
    ranked: [] as { row: Row; score: number; label: string }[],
    description,
  };
  if (
    !Number.isFinite(sum) ||
    sum > 1000000 ||
    keys.length < 2 ||
    keys.some((m) => !Number.isFinite(weights[m]) || weights[m]! <= 0)
  )
    return { ...empty, text: "Choose at least two positive weights totaling no more than 1,000,000." };
  if (
    rows.length < 2 ||
    rows.some((r) => keys.some((m) => value(r, m) == null)) ||
    (keys.some((m) => m === "rate" || m === "units") && !bounds(rows, range))
  )
    return { ...empty, text: "Ranking unavailable. Compare at least two fully measured machines." };
  // Share rank points for ties. Lower MTBF indicates greater review priority.
  const ranked = rows
    .map((row) => {
      let points = 0;
      for (const m of keys) {
        for (const other of rows) {
          if (row === other) continue;
          const d = (value(row, m)! - value(other, m)!) * (m === "mtbf" ? -1 : 1);
          points += (d === 0 ? 0.5 : d > 0 ? 1 : 0) * weights[m]!;
        }
      }
      const score = (points * 100) / (sum * (rows.length - 1));
      return {
        row,
        score,
        label:
          row.machine.name +
          " · " +
          fmt(score) +
          "/100 · " +
          keys.map((m) => metrics[m][0] + " " + format(value(row, m), m)).join(" · "),
      };
    })
    .sort((a, b) => b.score - a.score);
  const leaders = ranked.filter((r) => Math.abs(r.score - ranked[0].score) < 1e-8).map((r) => r.row);
  const text =
    (leaders.length > 1 ? "Tied for first · " : "Review first · ") +
    names(leaders) +
    ". Check the relevant reports and stop history.";
  return { ranked, leaders, text, description };
}
export const rankingNote =
  "Relative priority across the selection. Higher burden earns one point per machine outranked, ties earn half. Lower MTBF ranks first. Scores do not measure probability or savings.";
export function watches(rows: Row[], range: WindowRange, includeStops = true) {
  const alerts: string[] = [];
  for (const row of rows) {
    const t = trend([row], range);
    const prefix = row.machine.name + " · ";
    if (!t) alerts.push(prefix + "Check coverage before comparing periods.");
    else if (t.delta > 0)
      alerts.push(
        prefix + "Waste rate rose " + fmt(t.delta) + " pp. Compare later reject tags with the first half.",
      );
    const h = row.quality?.machine.stop_windows.overall;
    if (!h?.coverage_complete) alerts.push(prefix + "Verify missing machine history.");
    else if (includeStops && h.stops != null && h.stops > 1)
      alerts.push(prefix + h.stops + " unplanned stops. Review repeated interruptions.");
  }
  return alerts.length
    ? alerts
    : [
        includeStops
          ? "No rising half-window rate or repeated stops detected."
          : "No rising half-window rate detected.",
      ];
}
type History = {
  outcomes: {
    action_id: string;report_id:string;
    case_id: string;
    metric: string;
    defect_id?: string;
    comparable: boolean;
    baseline_source_current: boolean;
    post_source_current: boolean;
    baseline_value: unknown;
    value: unknown;
    change_pp: unknown;
    passed: boolean;
    post_end: string;
  }[];
  recurrences: { case_id: string; recurrence_of: string }[];
};
export async function readHistory(machine: Equipment) {
  return request<History>("/analytics/action-outcomes?equipment_id=" + encodeURIComponent(machine.id)).catch(
    () => undefined,
  );
}
export const recurrenceCount = (h: History) => new Set(h.recurrences.map((r) => r.case_id)).size;
export async function track(machine: Equipment) {
  const history = await readHistory(machine);
  if (!history) return "Action history unavailable.";
  const observations: string[] = [];
  let improved = 0,
    worse = 0;
  for (const a of history.outcomes) {
    const change = number(a.change_pp),
      before = number(a.baseline_value),
      after = number(a.value);
    if (
      !a.comparable ||
      !a.post_source_current ||
      !a.baseline_source_current ||
      change == null ||
      before == null ||
      after == null ||
      Math.abs(after - before - change) > 0.00001 ||
      typeof a.passed !== "boolean"
    )
      continue;
    if (change < 0) improved++;
    if (change > 0) worse++;
    observations.push(
      date(a.post_end) +
        " · " +
        (a.defect_id ?? a.metric.replaceAll("_", " ")) +
        " · " +
        fmt(before, true) +
        " → " +
        fmt(after, true) +
        " (" +
        (change > 0 ? "+" : "") +
        fmt(change) +
        " pp) · " +
        (a.passed ? "target met" : "target missed") +
        " · action " +
        a.action_id +
        " · case " +
        a.case_id,
    );
  }
  const repeated = recurrenceCount(history);
  const withheld = history.outcomes.length - observations.length;
  return [
    observations.length
      ? improved +
        " improved · " +
        worse +
        " worsened · " +
        (observations.length - improved - worse) +
        " unchanged"
      : "No comparable reviewed actions.",
    repeated + " linked recurrences" + (repeated ? ". Review recurring cases." : "."),
    ...(withheld ? [withheld + " stale or incomparable reviews withheld."] : []),
    ...observations.reverse().slice(0, 4),
    ...(observations.length > 4 ? ["Latest four comparisons shown."] : []),
  ].join("\n");
}
export const historyNote =
  "All dates · measured action reviews. Before/after changes do not prove effectiveness or link an action to a particular suggestion.";
type Point = {
  starts_at: string;
  ends_at: string;
  source_id: string;
  report_id: string;
  production: number;
  numerator: number;
  tags: Record<string, number> | null;
  valid: boolean;
};
export async function investigate(row: Row, range: WindowRange, tag?: string) {
  const missing = "Investigation unavailable. Verify hourly report, tag and machine coverage.";
  if (!bounds([row], range) || !row.quality?.machine.stop_windows.overall.coverage_complete) return missing;
  const data = await request<{ points: Point[] }>(
    "/analytics?" + query(row.machine.id, range) + "&horizon=7&reduction=0",
  ).catch(() => undefined);
  const reports = row.k!.reports;
  const hours = row.quality.machine.stop_windows.hours;
  if (!data?.points || data.points.length !== reports.length || hours.length !== reports.length)
    return missing;
  const points = new Map(data.points.map((p) => [p.report_id, p]));
  const windows = new Map(hours.map((h) => [Date.parse(h.start), h]));
  const counts = new Map<string, number>();
  const groups = [0, 1].map(() => ({ w: 0, p: 0, hours: 0, tags: new Map<string, number>() }));
  for (const r of reports) {
    const p = points.get(r.report_id),
      h = windows.get(Date.parse(r.starts_at));
    if (
      !p?.valid ||
      !p.tags ||
      p.source_id !== r.source_id ||
      p.numerator !== r.waste ||
      p.production !== r.production ||
      Date.parse(p.starts_at) !== Date.parse(r.starts_at) ||
      Date.parse(p.ends_at) !== Date.parse(r.ends_at) ||
      Date.parse(r.ends_at) - Date.parse(r.starts_at) !== 3600000 ||
      !h?.coverage_complete ||
      Date.parse(h.end) !== Date.parse(r.ends_at) ||
      h.unplanned_stop_seconds == null
    )
      return missing;
    const group = groups[h.unplanned_stop_seconds > 0 ? 1 : 0];
    group.w += p.numerator;
    group.p += p.production;
    group.hours++;
    for (const [k, n] of Object.entries(p.tags)) {
      if (!Number.isSafeInteger(n) || n < 0) return missing;
      counts.set(k, (counts.get(k) ?? 0) + n);
      group.tags.set(k, (group.tags.get(k) ?? 0) + n);
    }
  }
  const max = Math.max(...counts.values());
  const selected = tag ? [tag] : [...counts.keys()].filter((k) => counts.get(k) === max && max > 0);
  if (tag && !counts.has(tag)) return "Requested tag unavailable.";
  const lines = groups.map(
    (g, i) =>
      (i ? "With" : "Without") +
      " unplanned downtime · " +
      g.hours +
      (g.hours === 1 ? " hour · " : " hours · ") +
      (g.p
        ? fmt((g.w * 100) / g.p, true) +
          " waste (" +
          fmt(g.w) +
          " / " +
          fmt(g.p) +
          ")" +
          selected.map((k) => " · " + k + " × " + fmt(g.tags.get(k) ?? 0)).join("")
        : "rate unavailable"),
  );
  if (groups.every((g) => g.p > 0)) {
    const delta = (groups[1].w * 100) / groups[1].p - (groups[0].w * 100) / groups[0].p;
    lines.push(
      "With minus without · " +
        (delta > 0 ? "+" : "") +
        fmt(delta) +
        " pp. Compare the source reports with the stop timeline.",
    );
  } else lines.push("Both groups need production to compare.");
  return [
    (tag ? "Selected tag" : "Leading tags") + " · " + (selected.join(", ") || "none recorded"),
    ...lines,
    "Association only. Tags can overlap. Verify with an operator before assigning a cause.",
  ].join("\n");
}

export async function agedCases(machine: Equipment, cutoff: number, onlyOpen = false) {
  const seen = new Set<string>();
  let count = 0,
    total = -1;
  for (let offset = 0; offset < 1000; offset += 100) {
    const page = await request<Page<Case>>(
      "/cases?equipment_id=" + encodeURIComponent(machine.id) + "&limit=100&offset=" + offset,
    ).catch(() => undefined);
    if (
      !page ||
      page.offset !== offset ||
      page.total > 1000 ||
      (total >= 0 && page.total !== total) ||
      page.items.length !== Math.min(100, page.total - offset)
    )
      return;
    total = page.total;
    for (const c of page.items) {
      if (!c.id || seen.has(c.id) || !Number.isFinite(Date.parse(c.created_at))) return;
      seen.add(c.id);
      if ((onlyOpen ? c.status === "open" : c.status !== "closed") && Date.parse(c.created_at) < cutoff)
        count++;
    }
    if (seen.size === total) return count;
  }
}
