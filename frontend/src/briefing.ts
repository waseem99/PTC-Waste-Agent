import { priorityScore } from "./analyst";
import { bounds, names, simulate, trend, uncertain } from "./decision";
import { type Row, order, value, total } from "./factory";
import { date, fmt, type WindowRange } from "./presentation";

export const reviewWeights = { units: 1, downtime: 1, stops: 1 };
const hour = 3600000;

export function reconciled(rows: Row[], range: WindowRange) {
  return (
    !!bounds(rows, range) &&
    rows.every((r) => {
      const reports = r.k!.reports;
      return (
        Array.isArray(r.k!.source_ids) &&
        new Set(reports.map((x) => x.report_id)).size === reports.length &&
        reports.every((x) => x.report_id && x.source_id && r.k!.source_ids.includes(x.source_id)) &&
        value(r, "rate") != null &&
        Math.abs(value(r, "rate")! - (100 * r.k!.waste!) / r.k!.production!) <= 0.0050001
      );
    })
  );
}

function median(xs: number[]) {
  const a = [...xs].sort((a, b) => a - b);
  return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
}
// The reference sample ends BEFORE each observation. No look-ahead.
export function spikes(row: Row, range: WindowRange, floor = 1) {
  const missing = { items: [] as string[], available: false };
  if (!reconciled([row], range)) return missing;
  const hours = [...row.k!.reports].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  if (
    hours.length < 7 ||
    hours.some((h) => !h.production || Date.parse(h.ends_at) - Date.parse(h.starts_at) !== hour)
  )
    return missing;
  const rates = hours.map((h) => (100 * h.waste) / h.production);
  const items: string[] = [];
  for (let i = 6; i < rates.length; i++) {
    const prior = rates.slice(i - 6, i);
    const center = median(prior);
    const limit = center + Math.max(floor, 3 * median(prior.map((x) => Math.abs(x - center))));
    if (rates[i] > limit + 1e-9)
      items.push(
        date(hours[i].starts_at) +
          " · " +
          fmt(rates[i], true) +
          " vs " +
          fmt(center, true) +
          " median · review line " +
          fmt(limit, true),
      );
  }
  return { items, available: true };
}
export const spikeRule =
  "Hourly waste above the previous six hours’ median by more than three median absolute deviations or 1 percentage point, whichever is larger. Review signal only.";
export function spikeLabel(row: Row, range: WindowRange) {
  const { items, available } = spikes(row, range);
  return (
    row.machine.name +
    " · " +
    (!available
      ? "Insufficient aligned hourly evidence. Need seven or more complete hours with production."
      : !items.length
        ? "No upward spikes detected."
        : items.length + " flagged. Latest · " + items.at(-1))
  );
}
export function ledger(rows: Row[]) {
  return (
    fmt(total(rows, "units")) +
    " / " +
    fmt(total(rows, "production")) +
    " · " +
    fmt(total(rows, "rate"), true) +
    " weighted waste"
  );
}
export function reviewPlan(rows: Row[], range: WindowRange, cut = 10) {
  const blocked = (message: string) => ({
    leaders: [] as Row[],
    lines: [message],
    options: [] as { label: string; saved: number; machine: string }[],
  });
  if (!reconciled(rows, range)) return blocked(uncertain);
  if (!(cut >= 0 && cut <= 100 && Math.round(cut * 100) / 100 === cut))
    return blocked("Use a reduction between 0 and 100% with up to two decimal places.");
  const lines = [ledger(rows)];
  if (
    rows.some((r) => {
      const d = value(r, "downtime"),
        s = value(r, "stops");
      return (
        d == null ||
        !Number.isFinite(d) ||
        d < 0 ||
        d > (Date.parse(range.end) - Date.parse(range.start)) / 60000 ||
        s == null ||
        !Number.isSafeInteger(s) ||
        s < 0
      );
    })
  )
    return blocked(lines[0] + ". Priority withheld. Check stop history and downtime coverage.");
  lines.push(
    fmt(total(rows, "downtime")) + " min unplanned downtime · " + fmt(total(rows, "stops")) + " stops.",
  );
  const change = trend(rows, range);
  if (change)
    lines.push(
      "First vs last half · " +
        fmt(change.first.rate, true) +
        " → " +
        fmt(change.last.rate, true) +
        " weighted waste.",
    );
  if (!total(rows, "units") && !total(rows, "stops") && !total(rows, "downtime"))
    return blocked(lines.join("\n") + "\nNo measured burden to prioritize.");
  const blend = priorityScore(rows, range, reviewWeights);
  const leaders = rows.length === 1 ? rows : blend.leaders;
  if (rows.length > 1) {
    lines.push(
      blend.text,
      "Equal rank weights for waste units, unplanned minutes and stops. Scores are relative to this group.",
    );
    for (const { label } of blend.ranked) lines.push(label);
    const winners = (m: "units" | "downtime") => {
      const top = value(order(rows, m, false)[0], m);
      return top ? names(rows.filter((r) => value(r, m) === top)) : "none";
    };
    lines.push(
      "If waste units alone matter · " +
        winners("units") +
        ". If downtime alone matters · " +
        winners("downtime") +
        ".",
    );
  } else lines.push("Single machine review · " + names(rows) + ". No peer comparison.");
  const options = (rows.length > 1 ? blend.ranked.map((r) => r.row) : rows).map((r) => {
    const result = simulate(rows, range, [r.machine.id], cut)!;
    return {
      saved: result.saved,
      machine: r.machine.name,
      label:
        r.machine.name +
        " alone · " +
        fmt(result.saved) +
        " fewer unit equivalents → " +
        fmt(result.rate, true) +
        " group waste",
    };
  });
  lines.push(
    "1. Check " +
      names(leaders) +
      " for repeated stops and dominant waste tags. Confirm the hourly records with the operator.",
    "2. Review existing cases before starting an investigation. Use approved guidance and verify the next comparable period independently.",
  );
  return { leaders, lines, options };
}
