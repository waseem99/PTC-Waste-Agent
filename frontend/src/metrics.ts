import { request } from "./auth";
import type { Case, Equipment, Evaluation, KPI, Page, Quality } from "./main";
import type { WindowRange } from "./presentation";

export const metrics = {
  rate: ["Weighted waste rate", "%"],
  units: ["Waste units", ""],
  production: ["Production", ""],
  reports: ["Reports", ""],
  stops: ["Unplanned stops", ""],
  longest: ["Longest single stop", " min"],
  downtime: ["Unplanned downtime", " min"],
  uptime: ["Uptime", " min"],
  mtbf: ["MTBF", " h"],
  planned: ["Planned stop time", " h"],
  operating: ["Operating time", " h"],
  observations: ["Quality observations", ""],
  compliance: ["VI compliance", "%"],
  observed: ["Observed slots", ""],
  scheduled: ["Scheduled slots", ""],
  tags: ["Tag count", ""],
  share: ["Top tag share", "%"],
  breaches: ["Hourly breaches", ""],
  cases: ["Investigations", ""],
  open: ["Open cases", ""],
  reviews: ["Awaiting verification", ""],
  forecast: ["7-day no-action forecast", "%"],
  recurrences: ["Recurring cases", ""],
  outcomes: ["Measured outcomes", ""],
} as const;
export type Metric = keyof typeof metrics;
export type Evidence = { k?: KPI; v?: Quality; evals?: Page<Evaluation> };
export type Reading = { machine: Equipment; value: number | null; detail?: string };
export function number(value: unknown) {
  if (value == null || value === "" || !Number.isFinite(Number(value))) return null;
  return Number(value);
}
export function minutes(n: number | null | undefined) {
  return n == null ? null : n / 60;
}
export const machineMetrics: Metric[] = [
  "longest",
  "stops",
  "uptime",
  "downtime",
  "mtbf",
  "planned",
  "operating",
];
export const qualityMetrics: Metric[] = ["observations", "observed", "scheduled", "compliance"];
export const caseMetrics: Metric[] = ["cases", "open", "reviews"];
export function hours(page?: Page<Evaluation> | null) {
  if (!page || page.total !== page.items.length) return [];
  const values = page.items.filter(
    (e) =>
      e.metric === "waste_percent" &&
      e.status !== "suppressed" &&
      e.value != null &&
      Date.parse(e.ends_at) - Date.parse(e.starts_at) === 3600000,
  );
  return new Set(values.map((e) => Date.parse(e.starts_at))).size === values.length ? values : [];
}
export function valueOf(metric: Metric, { k, v, evals }: Evidence, tag?: string): number | null {
  const m = v?.machine,
    q = v?.quality,
    o = m?.stop_windows.overall;
  if (metric === "breaches") {
    const records = hours(evals);
    return records.length ? records.filter((e) => e.status === "breach").length : null;
  }
  if (o?.coverage_complete) {
    switch (metric) {
      case "longest":
        return minutes(o.longest_stop_seconds);
      case "stops":
        return o.stops;
      case "uptime":
        return minutes(o.running_seconds);
      case "downtime":
        return minutes(o.unplanned_stop_seconds);
      case "mtbf":
        return number(m?.mtbf_hours);
      case "planned":
        return number(m?.planned_stop_hours);
      case "operating":
        return number(m?.operating_hours);
    }
  }
  if (q)
    switch (metric) {
      case "compliance":
        return number(q.compliance_percent);
      case "observed":
        return q.observed_slots;
      case "scheduled":
        return q.scheduled_slots;
      case "observations":
        return tag ? (q.defect_quantities?.[tag] ?? null) : q.observations;
    }
  if (!k?.complete || k.valid_counts === false || k.warnings?.includes("latest_source_rejected")) return null;
  switch (metric) {
    case "production":
      return k.production;
    case "units":
      return k.waste;
    case "reports":
      return k.reports.length;
    case "rate":
      return number(k.waste_percent);
    case "share":
      return number((tag ? k.pareto?.find((t) => t.defect_id === tag) : k.pareto?.[0])?.share_of_tag_counts);
    case "tags":
      return !k.pareto
        ? null
        : tag
          ? (k.pareto.find((t) => t.defect_id === tag)?.quantity ?? null)
          : k.pareto.reduce((n, t) => n + t.quantity, 0);
    default:
      return null;
  }
}
export function comparableHours(page: Page<Evaluation>, range: WindowRange) {
  const list = hours(page).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const first = Date.parse(range.start);
  return (
    list.length > 0 &&
    list.length * 3600000 === Date.parse(range.end) - first &&
    list.every((e, i) => Date.parse(e.starts_at) === first + i * 3600000)
  );
}
export async function measure(
  machine: Equipment,
  range: WindowRange,
  metric: Metric,
  tag?: string,
): Promise<Reading> {
  const eq = "equipment_id=" + encodeURIComponent(machine.id);
  const params = new URLSearchParams({ equipment_id: machine.id, ...range }).toString();
  try {
    if (caseMetrics.includes(metric)) {
      const status =
        metric === "open" ? "&status=open" : metric === "reviews" ? "&status=awaiting_verification" : "";
      return { machine, value: (await request<Page<Case>>("/cases?" + eq + status + "&limit=1")).total };
    }
    if (metric === "forecast") {
      const r = await request<{ forecast: { projection: { no_action: number }[] } }>(
        "/analytics?" + params + "&horizon=7&reduction=0",
      );
      const value = number(r.forecast.projection.at(-1)?.no_action);
      return { machine, value, detail: value == null ? "No projection for this window" : undefined };
    }
    if (metric === "recurrences" || metric === "outcomes") {
      const r = await request<{ recurrences: unknown[]; outcomes: unknown[] }>(
        "/analytics/action-outcomes?" + eq,
      );
      return { machine, value: r[metric].length };
    }
    let data: Evidence;
    if (machineMetrics.includes(metric) || qualityMetrics.includes(metric))
      data = { v: await request<Quality>("/quality?" + params) };
    else if (metric === "breaches") {
      const evals = await request<Page<Evaluation>>("/evaluations?" + params + "&limit=100");
      if (!comparableHours(evals, range)) return { machine, value: null };
      data = { evals };
    } else data = { k: await request<KPI>("/kpis?" + params) };
    const value = valueOf(metric, data, tag);
    if (value == null && data.v && ["compliance", "observed", "scheduled"].includes(metric))
      return { machine, value, detail: "Inspection schedule or sample coverage unverified" };
    return {
      machine,
      value,
      detail: metric === "share" && !tag ? data.k?.pareto?.[0]?.defect_id : undefined,
    };
  } catch {
    return { machine, value: null };
  }
}
export const higherIsBetter = (m: Metric) =>
  ["mtbf", "production", "uptime", "operating", "compliance", "observed"].includes(m);
export function sortRows(rows: Reading[], low = false) {
  return [...rows].sort((a, b) =>
    a.value == null ? (b.value == null ? 0 : 1) : b.value == null ? -1 : (low ? 1 : -1) * (a.value - b.value),
  );
}
export const scopeLabel = (m: Metric) =>
  caseMetrics.includes(m) || m === "recurrences" || m === "outcomes"
    ? "Machine records · all dates"
    : m === "forecast"
      ? "Directional scenario · 7 days"
      : "Applied UTC window";
