import type { Equipment, KPI, Quality } from "./main";
import { request } from "./auth";
import { type WindowRange, query, fmt } from "./presentation";
import { metrics, type Metric, measure, valueOf, machineMetrics, qualityMetrics } from "./metrics";

export type Row = {
  machine: Equipment;
  values: Partial<Record<Metric, number | null>>;
  sources: string[];
  definition?: string;
  k?: KPI;
  quality?: Quality;
};
export type Rule = { op: ">" | ">=" | "<" | "<=" | "="; value: number; metric: Metric };
export const value = (row: Row, m: Metric) => row.values[m] ?? null;
export const format = (n: number | null, m: Metric) => (n == null ? "Unavailable" : fmt(n) + metrics[m][1]);
export const matches = (n: number | null, rule: Rule) =>
  n != null &&
  {
    ">": n > rule.value,
    ">=": n >= rule.value,
    "<": n < rule.value,
    "<=": n <= rule.value,
    "=": n === rule.value,
  }[rule.op];
export const additive: Metric[] = [
  "units",
  "production",
  "stops",
  "downtime",
  "uptime",
  "planned",
  "operating",
  "reports",
  "cases",
  "open",
  "breaches",
  "reviews",
  "observations",
  "recurrences",
  "outcomes",
  "observed",
  "scheduled",
  "tags",
];
const reportMetrics: Metric[] = ["rate", "production", "units", "reports", "tags", "share"];
export const order = (rows: Row[], m: Metric, low: boolean) =>
  [...rows].sort((a, b) => {
    const x = value(a, m),
      y = value(b, m);
    return x == null ? (y == null ? 0 : 1) : y == null ? -1 : (low ? 1 : -1) * (x - y);
  });
export function total(rows: Row[], metric: Metric): number | null {
  if (!rows.length) return null;
  if (metric === "rate") {
    const units = total(rows, "units"),
      production = total(rows, "production");
    return production && units != null ? (100 * units) / production : null;
  }
  if (!additive.includes(metric)) return null;
  if (reportMetrics.includes(metric) && new Set(rows.map((r) => r.definition)).size > 1) return null;
  let sum = 0;
  for (const r of rows) {
    const n = value(r, metric);
    if (n == null) return null;
    sum += n;
  }
  return Number.isFinite(sum) && Math.abs(sum) <= Number.MAX_SAFE_INTEGER ? sum : null;
}
export function contribution(row: Row, rows: Row[]) {
  const all = total(rows, "units"),
    n = value(row, "units");
  return all && n != null ? (n * 100) / all : null;
}
export function priority(rows: Row[]) {
  const all = total(rows, "units");
  if (all == null) return "Check report coverage before prioritizing waste across this selection.";
  if (!all) return "No recorded waste units in the selection.";
  const ranked = order(rows, "units", false);
  const leads = ranked.filter((r) => value(r, "units") === value(ranked[0], "units"));
  const n = value(leads[0], "units");
  return (
    "Review " +
    leads.map((r) => r.machine.name).join(" and ") +
    " first. " +
    fmt(n) +
    " waste units" +
    (leads.length > 1 ? " each" : "") +
    " (" +
    fmt(contribution(leads[0], rows), true) +
    " of selected waste" +
    (leads.length > 1 ? " each" : "") +
    "). Inspect the largest tags and breach hours before assigning a cause."
  );
}
export async function readRows(
  items: Equipment[],
  range: WindowRange,
  requested: Metric[],
  tag?: string,
  quarters = false,
): Promise<Row[]> {
  const fields = new Set(requested);
  if (fields.has("rate")) {
    fields.add("production");
    fields.add("units");
  }
  return Promise.all(
    items.map(async (machine) => {
      const row: Row = { machine, values: {}, sources: [] };
      const path = query(machine.id, range);
      const needK = [...fields].some((m) => reportMetrics.includes(m));
      const needQ = [...fields].some((m) => machineMetrics.includes(m) || qualityMetrics.includes(m));
      const [k, v] = await Promise.all([
        needK ? request<KPI>("/kpis?" + path).catch(() => undefined) : undefined,
        needQ
          ? request<Quality>("/quality?" + path + (quarters ? "&quarter_hours=true" : "")).catch(
              () => undefined,
            )
          : undefined,
      ]);
      row.sources = [
        ...new Set([
          ...(k?.source_ids ?? []),
          ...(v?.machine.source_ids ?? []),
          ...(v?.quality.source_ids ?? []),
        ]),
      ];
      row.definition = k?.definition;
      row.k = k;
      row.quality = v;
      await Promise.all(
        [...fields].map(async (m) => {
          row.values[m] =
            reportMetrics.includes(m) || machineMetrics.includes(m) || qualityMetrics.includes(m)
              ? valueOf(m, { k, v }, tag)
              : (await measure(machine, range, m, tag)).value;
        }),
      );
      return row;
    }),
  );
}
