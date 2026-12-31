import { request } from "./auth";
import { date, fmt, query, type WindowRange } from "./presentation";
import type { Evaluation, Page } from "./main";
import { metrics, comparableHours, hours, number } from "./metrics";
import { total, value, format, order, priority, type Row } from "./factory";

export const objectives = ["units", "rate", "downtime", "stops", "mtbf"] as const;
export type Objective = (typeof objectives)[number];
export type Decision = {
  cap?: number;
  slots?: number;
  excluded?: string[];
  panel:
    | "Capacity"
    | "Review plan"
    | "Investigation signals"
    | "Summary"
    | "What-if simulator"
    | "Trends"
    | "Data health";
  objective?: Objective;
  affected?: string[];
  reduction?: number;
  goal?: number;
  span?: number;
  cuts?: Record<string, number>;
  strict?: boolean;
  weights?: Partial<Record<Objective, number>>;
};
const hour = 3600000;
const percent = (n: number) => Number.isFinite(n) && n >= 0 && n <= 100;
export const names = (rows: Row[]) => rows.map((r) => r.machine.name).join(", ");
export const uncertain =
  "Unavailable. Check for missing, rejected or incompatible reports and nonzero production.";
export function bounds(rows: Row[], range: WindowRange) {
  const a = Date.parse(range.start),
    b = Date.parse(range.end);
  if (!(a < b) || !rows.length || total(rows, "rate") == null || !rows[0].definition) return;
  for (const r of rows) {
    const reports = sorted(r);
    let cursor = a,
      w = 0,
      p = 0;
    for (const x of reports) {
      const end = Date.parse(x.ends_at);
      if (
        Date.parse(x.starts_at) !== cursor ||
        !(end > cursor) ||
        !Number.isSafeInteger(x.waste) ||
        !Number.isSafeInteger(x.production) ||
        x.waste < 0 ||
        x.production < x.waste
      )
        return;
      cursor = end;
      w += x.waste;
      p += x.production;
    }
    if (cursor !== b || w !== value(r, "units") || p !== value(r, "production") || !p) return;
  }
  return { a, b };
}
function sorted(r: Row) {
  return [...(r.k?.reports ?? [])].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
}
export function simulate(
  rows: Row[],
  range: WindowRange,
  affected: string[] | undefined,
  reduction?: number,
  goal?: number,
  cuts?: Record<string, number>,
  strict = false,
) {
  if (!bounds(rows, range)) return;
  const subset = affected ? rows.filter((r) => affected.includes(r.machine.id)) : rows;
  const subject = total(subset, "units"),
    w = total(rows, "units"),
    p = total(rows, "production");
  if (subject == null || w == null || !p || (affected && subset.length !== affected.length)) return;
  const valid = (x: number) => percent(x) && Math.round(x * 100) / 100 === x;
  if (
    (goal != null && !valid(goal)) ||
    (reduction != null && !valid(reduction)) ||
    (cuts && reduction != null)
  )
    return;
  if (!cuts && reduction == null && goal == null) return;
  if (
    cuts &&
    (!Object.keys(cuts).length ||
      Object.keys(cuts).some((id) => !subset.some((r) => r.machine.id === id) || !valid(cuts[id])))
  )
    return;
  // Keep the target ceiling and remaining gap exact even at a strict boundary.
  const scale = 10000n;
  const bp = (n: number) => BigInt(Math.round(n * 100));
  const limit = goal == null ? 0 : Number((BigInt(p) * bp(goal) - (strict ? 1n : 0n)) / scale);
  if (strict && goal === 0) return;
  const needed = goal == null ? undefined : Math.max(0, w - limit);
  const savedScaled = subset.reduce(
    (sum, r) => sum + BigInt(value(r, "units")!) * bp(cuts?.[r.machine.id] ?? reduction ?? 0),
    0n,
  );
  const saved = Number(savedScaled) / 10000;
  const remaining = Number(BigInt(w) * scale - savedScaled) / 10000;
  const lines = [
    "Baseline · " +
      names(rows) +
      " · " +
      fmt(w) +
      " waste / " +
      fmt(p) +
      " produced · " +
      fmt((w * 100) / p, true),
  ];
  if (reduction != null || cuts) {
    const changes = cuts
      ? subset
          .filter((r) => cuts[r.machine.id] != null)
          .map((r) => r.machine.name + " by " + fmt(cuts[r.machine.id], true))
          .join(", ")
      : names(subset) + " by " + fmt(reduction, true);
    lines.push(
      "Reduce waste on " +
        changes +
        " → " +
        fmt(saved) +
        " fewer unit equivalents. Projected " +
        fmt(remaining) +
        " / " +
        fmt(p) +
        " · " +
        fmt((remaining * 100) / p, true) +
        ".",
    );
  }
  if (needed != null) {
    lines.push(
      "Goal " +
        (strict ? "< " : "≤ ") +
        fmt(goal, true) +
        " · " +
        fmt(needed) +
        " whole waste units to remove from baseline (maximum " +
        fmt(limit) +
        ").",
    );
    if (!needed) lines.push("Already met.");
    else if (needed > subject)
      lines.push(
        "Unreachable from " +
          names(subset) +
          " alone. Even removing all " +
          fmt(subject) +
          " leaves " +
          fmt(needed - subject) +
          " more units to remove elsewhere.",
      );
    else {
      const minimum = Number((BigInt(needed) * scale + BigInt(subject) - 1n) / BigInt(subject)) / 100;
      lines.push(
        "Minimum reduction across " +
          names(subset) +
          " · " +
          fmt(minimum, true) +
          " of measured waste (rounded up to 0.01%).",
      );
      if (subset.length > 1) {
        let gap = needed;
        const plan: string[] = [];
        for (const r of order(subset, "units", false)) {
          if (!gap) break;
          const take = Math.min(gap, value(r, "units")!);
          plan.push(r.machine.name + " −" + fmt(take));
          gap -= take;
        }
        lines.push(
          "Fewest machines at theoretical capacity · " +
            plan.join(", ") +
            " units. Largest recorded quantities first. Confirm feasibility.",
        );
      }
    }
    if (reduction != null || cuts) {
      const gap = BigInt(needed) * scale - savedScaled;
      lines.push(
        "Remaining gap · " +
          (gap <= 0n ? "0" : fmt(Number((gap + 99n) / 100n) / 100)) +
          " unit equivalents. " +
          (gap <= 0n ? "Goal met." : "Goal unmet."),
      );
    }
  }
  lines.push("Illustrative only. Fixed production and unchanged waste elsewhere.");
  return { lines, remaining, rate: (remaining * 100) / p, p, saved, needed };
}
export function trend(rows: Row[], range: WindowRange, span?: number) {
  const interval = bounds(rows, range);
  if (!interval) return;
  const { a, b } = interval;
  const size = span == null ? (b - a) / 2 : span * hour;
  if (!(size > 0) || 2 * size > b - a) return;
  function period(start: number) {
    let w = 0,
      p = 0;
    for (const row of rows) {
      for (const x of row.k!.reports) {
        const s = Date.parse(x.starts_at),
          e = Date.parse(x.ends_at);
        if (s >= start + size || e <= start) continue;
        if (s < start || e > start + size) return;
        p += x.production;
        w += x.waste;
      }
    }
    if (!p) return;
    const rate = (w * 100) / p;
    return {
      rate,
      w,
      p,
      label:
        date(new Date(start).toISOString()) +
        " – " +
        date(new Date(start + size).toISOString()) +
        " · " +
        fmt(rate, true) +
        " (" +
        fmt(w) +
        " / " +
        fmt(p) +
        ")",
    };
  }
  const first = period(a),
    last = period(b - size);
  if (!first || !last) return;
  const delta = last.rate - first.rate;
  return {
    first,
    last,
    delta,
    text:
      "Weighted waste rate · " +
      (delta < 0 ? "improved" : delta > 0 ? "worsened" : "unchanged") +
      " by " +
      fmt(Math.abs(delta)) +
      " percentage points.\nFirst · " +
      first.label +
      "\nLast · " +
      last.label,
  };
}
export const trendUnavailable =
  "Trend unavailable. Choose two non-overlapping intervals with complete, aligned reports and positive production.";
export function focus(rows: Row[], objective: Objective, range: WindowRange) {
  const ranked = order(rows, objective, objective === "mtbf");
  const metric = metrics[objective][0];
  if (
    !rows.length ||
    rows.some((r) => value(r, objective) == null) ||
    (["units", "rate"].includes(objective) && !bounds(rows, range))
  )
    return { leaders: [], text: "Check coverage before ranking " + metric + "." };
  const n = value(ranked[0], objective);
  if (!n && objective !== "mtbf")
    return { leaders: [], text: "No recorded " + metric.toLowerCase() + " in the selection." };
  const leaders = ranked.filter((r) => value(r, objective) === n);
  const guidance =
    objective === "rate"
      ? "Compare production volumes and reject tags."
      : objective === "downtime"
        ? "Review the longest unplanned stops and their state history."
        : "Inspect repeated stops and running time.";
  return {
    leaders,
    text:
      objective === "units"
        ? priority(rows)
        : "Review " +
          names(leaders) +
          " first. " +
          metric +
          " · " +
          format(n, objective) +
          (leaders.length > 1 ? " each." : ".") +
          " " +
          guidance,
  };
}
export function summary(rows: Row[], range: WindowRange, objective: Objective) {
  const valid = !!bounds(rows, range);
  const changes = rows.map((r) => ({ r, t: trend([r], range) }));
  const rising = changes.filter((x) => x.t && x.t.delta > 0).map((x) => x.r);
  return [
    valid
      ? "Combined waste rate · " +
        format(total(rows, "rate"), "rate") +
        " (" +
        fmt(total(rows, "units")) +
        " waste / " +
        fmt(total(rows, "production")) +
        " produced)"
      : "Combined waste rate · " + uncertain,
    "Unplanned downtime · " +
      format(total(rows, "downtime"), "downtime") +
      " · Unplanned stops · " +
      format(total(rows, "stops"), "stops"),
    "Second half vs first · " +
      (rising.length ? "Waste rate rose on " + names(rising) + "." : "No increase identified.") +
      " " +
      changes.filter((x) => x.t).length +
      " of " +
      rows.length +
      " comparable.",
    focus(rows, objective, range).text,
  ];
}

export async function runEvidence(r: Row, range: WindowRange) {
  const page = await request<Page<Evaluation>>(
    "/evaluations?" + query(r.machine.id, range) + "&limit=100",
  ).catch(() => undefined);
  if (!page || !comparableHours(page, range) || !bounds([r], range)) return;
  let start = "",
    end = "",
    count = 0,
    best = 0;
  const list = hours(page).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  if (list.length !== page.items.filter((x) => x.metric === "waste_percent").length) return;
  const sources = new Set(r.k!.source_ids);
  for (const [i, x] of list.entries()) {
    if (x.source_ids?.some((id) => !sources.has(id))) return;
    if (
      number(x.threshold) == null ||
      number(x.value) == null ||
      !["breach", "within_target"].includes(x.status)
    )
      return;
    count = x.status === "breach" ? count + 1 : 0;
    if (count > best) {
      best = count;
      start = list[i + 1 - count].starts_at;
      end = x.ends_at;
    }
  }
  const text =
    "Longest run · " +
    best +
    (best === 1 ? " hour" : " consecutive hours") +
    " above the applicable hourly target" +
    (best ? " · " + date(start) + " – " + date(end) : "") +
    ".";
  return { best, text };
}
export async function streak(r: Row, range: WindowRange) {
  return (await runEvidence(r, range))?.text;
}

type Point = {
  report_id: string;
  source_id: string;
  revision: string;
  ingested_at: string | null;
  starts_at: string;
  ends_at: string;
};
export async function health(r: Row, range: WindowRange) {
  const reports = sorted(r);
  const from = Date.parse(range.start),
    to = Date.parse(range.end);
  let cursor = from,
    gap = 0;
  const gaps: string[] = [];
  function addGap(start: number, end: number) {
    if (end > start) {
      gap += end - start;
      gaps.push(date(new Date(start).toISOString()) + " – " + date(new Date(end).toISOString()));
    }
  }
  if (!r.k || !(from < to)) return "Report coverage unavailable.";
  for (const x of reports) {
    const start = Date.parse(x.starts_at),
      end = Date.parse(x.ends_at);
    if (!(start >= cursor && end > start && end <= to))
      return "Coverage unavailable · overlapping or unaligned intervals.";
    addGap(cursor, start);
    cursor = end;
  }
  addGap(cursor, to);
  const data = reports.length
    ? await request<{ points: Point[] }>(
        "/analytics?" + query(r.machine.id, range) + "&horizon=7&reduction=0",
      ).catch(() => undefined)
    : undefined;
  const byId = new Map(data?.points?.map((x) => [x.report_id, x]));
  const aligned =
    reports.length &&
    byId.size === reports.length &&
    reports.every((x) => {
      const p = byId.get(x.report_id);
      return (
        p?.revision &&
        p.source_id === x.source_id &&
        Date.parse(p.starts_at) === Date.parse(x.starts_at) &&
        Date.parse(p.ends_at) === Date.parse(x.ends_at)
      );
    });
  const latest = aligned ? byId.get(reports[reports.length - 1].report_id) : undefined;
  const warnings = r.k.warnings.map((x) => x.replaceAll("_", " "));
  return [
    fmt(100 * (1 - gap / (to - from)), true) +
      " time covered · " +
      reports.length +
      " reports · " +
      (bounds([r], range) ? "KPI usable" : "Check KPI coverage"),
    gaps.length
      ? fmt(gap / 60000) + " min missing · " + gaps.slice(0, 3).join(", ") + (gaps.length > 3 ? " …" : "")
      : "No missing intervals.",
    reports.length
      ? "Last report ends " +
        date(new Date(cursor).toISOString()) +
        " · " +
        fmt((to - cursor) / 60000) +
        " min behind window end."
      : "No last report available.",
    latest
      ? "Latest interval revision " +
        latest.revision +
        " · " +
        "distinct revision labels · " +
        new Set(data!.points.map((p) => p.revision)).size +
        " · imported " +
        date(latest.ingested_at)
      : "Revision unavailable or mismatched.",
    ...warnings,
  ].join("\n");
}
