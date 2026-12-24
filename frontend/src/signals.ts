import type { Evaluation, KPI, Page, Quality, Report } from "./main";
import { hours, number } from "./metrics";
type Signal = {
  title: string;
  reason: string;
  screen: "overview" | "reliability" | "waste" | "cases";
  report?: Report;
  caseId?: string;
};
const at = (iso: string) => new Date(iso).toISOString().slice(0, 16).replace("T", " ") + " UTC";
export function signals(k: KPI, v: Quality | null, e: Page<Evaluation> | null) {
  const out: Signal[] = [];
  if (!k.complete || k.waste_percent == null || k.warnings.length)
    out.push({
      title: "Check report coverage",
      reason: "A rate or source check is incomplete. Inspect the reconciliation before comparing results.",
      screen: "waste",
    });
  const evals = hours(e).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const above = evals.filter((t) => t.status === "breach");
  const latest = above.at(-1);
  if (
    latest &&
    k.complete &&
    k.waste_percent != null &&
    evals.every((t) => t.threshold != null && Number(t.threshold) === Number(latest.threshold)) &&
    Number(k.waste_percent) <= Number(latest.threshold)
  ) {
    out.push({
      title: "Hourly exceptions inside the overall limit",
      reason:
        above.length +
        " recorded hours exceeded " +
        Number(latest.threshold) +
        "%. The window rate uses all production units.",
      caseId: latest.case_id ?? undefined,
      screen: "overview",
    });
  }
  let run = 0,
    peak = 0;
  for (const [i, t] of evals.entries()) {
    run = t.status !== "breach" ? 0 : evals[i - 1]?.ends_at === t.starts_at ? run + 1 : 1;
    if (run > peak) peak = run;
  }
  if (peak >= 3 && latest)
    out.push({
      title: peak + " consecutive hours over target",
      reason:
        "Most recent recorded breach at " + at(latest.starts_at) + ". Review the evidence for recurrence.",
      caseId: latest.case_id ?? undefined,
      screen: "overview",
    });
  const sorted = k.reports.slice().sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  let delta = 0,
    report: Report | undefined;
  if (k.complete)
    sorted.forEach((r, i) => {
      const prev = sorted[i - 1],
        a = number(prev?.computed_rate),
        b = number(r.computed_rate);
      if (a != null && b != null && Date.parse(prev.ends_at) === Date.parse(r.starts_at) && b - a > delta) {
        delta = b - a;
        report = r;
      }
    });
  if (report && delta >= 1)
    out.push({
      title: "Waste rose " + delta.toFixed(2) + " percentage points",
      reason: "Largest increase between adjacent reports at " + at(report.starts_at) + ".",
      screen: "waste",
      report,
    });
  const top = k.pareto?.[0];
  if (k.complete && top && Number(top.share_of_tag_counts) >= 70)
    out.push({
      title: top.defect_id + " accounts for most tags",
      reason:
        top.quantity +
        " tags, " +
        Number(top.share_of_tag_counts).toFixed(2) +
        "% of tag counts. Check the underlying observations.",
      screen: "waste",
    });
  const stop = v?.machine.stop_windows;
  if (stop && !stop.overall.coverage_complete)
    out.push({
      title: "Machine coverage gap",
      reason: "Period totals are unavailable. Inspect fully covered hours.",
      screen: "reliability",
    });
  if (stop?.overall.stops != null && stop.hours.reduce((n, h) => n + (h.stops ?? 0), 0) > stop.overall.stops)
    out.push({
      title: "Stop spans hourly windows",
      reason: "A continuous event appears in each affected hour but counts once overall.",
      screen: "reliability",
    });
  const sample = v?.quality;
  // A missing sample can suppress compliance even when both counts are known.
  if (
    sample?.scheduled_slots != null &&
    sample.observed_slots != null &&
    sample.observed_slots < sample.scheduled_slots
  )
    out.push({
      title: "Sampling gap",
      reason:
        sample.observed_slots +
        " of " +
        sample.scheduled_slots +
        " scheduled slots have observations. Check coverage before judging compliance.",
      screen: "waste",
    });
  return out;
}
