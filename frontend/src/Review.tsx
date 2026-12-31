import type { Screen } from "./Workspace";
import { useState, useEffect } from "react";
import { FileSpreadsheet, FileDown, ScanLine, ArrowUpRight } from "lucide-react";
import type { Sheet } from "./downloads";
import { date, fmt, query, type WindowRange } from "./presentation";
import type { Case, Equipment, KPI, Quality, Evaluation, Page, Report } from "./main";
import { request } from "./auth";
import { signals } from "./signals";
import { number, minutes } from "./metrics";

export function Exports({
  sheets,
  label,
  range,
}: {
  sheets: () => Sheet[];
  label: string;
  range: WindowRange;
}) {
  const [working, wait] = useState(false),
    [error, fail] = useState("");
  async function save(ext: "xlsx" | "pdf") {
    wait(true);
    fail("");
    try {
      const header = date(range.start) + " to " + date(range.end);
      const data = sheets();
      const { download } = await import("./downloads");
      await download(data, label, header, ext);
    } catch {
      fail("Export failed. Refresh the view and retry.");
    } finally {
      wait(false);
    }
  }
  return (
    <div className="export-buttons">
      <button className="secondary" disabled={working} onClick={() => save("xlsx")}>
        <FileSpreadsheet size={15} /> Excel
      </button>
      <button className="secondary" disabled={working} onClick={() => save("pdf")}>
        <FileDown size={15} /> PDF
      </button>
      {error && <small role="alert">{error}</small>}
    </div>
  );
}

export function snapshot(
  item: Equipment,
  range: WindowRange,
  k: KPI,
  v: Quality | null,
  e: Page<Evaluation> | null,
): Sheet[] {
  const o = v?.machine.stop_windows.overall;
  const notes = signals(k, v, e);
  const output: Sheet[] = [
    {
      name: "Summary",
      rows: [
        ["Measure", "Value"],
        ["Environment", "Synthetic data only"],
        ["Machine", item.name + " / " + item.code],
        ["From", date(range.start)],
        ["To", date(range.end)],
        ["Definition", k.definition],
        ["Report coverage", k.complete ? "Complete" : "Partial"],
        ["Report warnings", k.warnings.join(", ") || "None recorded"],
        ["Production", k.production],
        ["Waste units", k.waste],
        ["Weighted waste (%)", number(k.waste_percent)],
        ["Reports", k.reports.length],
        ["Quality observations", v?.quality.observations ?? null],
        ["VI compliance (%)", number(v?.quality.compliance_percent)],
        ["Unplanned stops", o?.stops ?? null],
        ["Unplanned downtime (min)", minutes(o?.unplanned_stop_seconds)],
        ["Uptime (min)", minutes(o?.running_seconds)],
        ["MTBF (h)", number(v?.machine.mtbf_hours)],
        ["Quality sources", v?.quality.source_ids?.join(", ") || null],
        ["Machine sources", v?.machine.source_ids?.join(", ") || null],
        ["Generated", date(new Date().toISOString())],
      ],
    },
  ];
  if (notes.length)
    output.push({
      name: "Review signals",
      rows: [["Observation", "Evidence"], ...notes.map((s) => [s.title, s.reason])],
    });
  if (k.reports.length)
    output.push({
      name: "Reports",
      rows: [
        ["Start (UTC)", "End (UTC)", "Production", "Waste", "Reported (%)", "Computed (%)", "Source"],
        ...k.reports.map((r) => [
          date(r.starts_at),
          date(r.ends_at),
          r.production,
          r.waste,
          number(r.reported_rate),
          number(r.computed_rate),
          r.source_id,
        ]),
      ],
    });
  if (k.pareto?.length)
    output.push({
      name: "Defects",
      rows: [
        ["Tag", "Quantity", "Share of tags (%)", "Cumulative (%)"],
        ...k.pareto.map((t) => [
          t.defect_id,
          t.quantity,
          number(t.share_of_tag_counts),
          number(t.cumulative_share),
        ]),
      ],
    });
  if (v?.machine.stop_windows.hours.length)
    output.push({
      name: "Hourly reliability",
      rows: [
        ["Start (UTC)", "End (UTC)", "Stops", "Downtime (min)", "Uptime (min)", "MTBF (h)"],
        ...v.machine.stop_windows.hours.map((h) => [
          date(h.start),
          date(h.end),
          h.stops,
          minutes(h.unplanned_stop_seconds),
          minutes(h.running_seconds),
          number(h.mtbf_hours),
        ]),
      ],
    });
  if (e?.items.length)
    output.push({
      name: "Evaluations",
      rows: [
        ["Start (UTC)", "Metric", "Target", "Value", "Result", "Source"],
        ...e.items.map((t) => [
          date(t.starts_at),
          t.metric,
          number(t.threshold),
          number(t.value),
          t.status,
          t.source_ids?.join(", ") || null,
        ]),
      ],
    });
  if (e && e.total > e.items.length)
    output[0].rows.push([
      "Evaluation coverage",
      "Visible rows " + (e.offset + 1) + " to " + (e.offset + e.items.length) + " of " + e.total,
    ]);
  return output;
}

const focus = {
  manager: {
    title: "Manager priorities",
    label: "Review open queue",
    status: "open",
    note: "Check exceptions and assign an owner.",
  },
  operator: {
    title: "Operator worklist",
    label: "Inspect active cases",
    status: "investigating",
    note: "Check your assigned cases and document observations.",
  },
  reviewer: {
    title: "Quality review",
    label: "Review submissions",
    status: "awaiting_verification",
    note: "Compare independent post-action evidence before closing.",
  },
};
type ReviewProps = {
  k: KPI;
  v: Quality | null;
  e: Page<Evaluation> | null;
  role: keyof typeof focus;
  item: Equipment;
  range: WindowRange;
  refresh: number;
  queue: (status: string) => void;
  open: (id: string) => void;
  inspect: (screen: Screen, r?: Report) => void;
};
export function Review({ k, v, e, role, item, range, refresh, queue, open, inspect }: ReviewProps) {
  const attention = signals(k, v, e);
  const f = focus[role];
  const [total, setTotal] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    setTotal(null);
    request<Page<Case>>(
      "/cases?" + new URLSearchParams({ equipment_id: item.id, status: f.status, limit: "1" }),
    )
      .then((r) => {
        if (active) setTotal(r.total);
      })
      .catch(() => {
        if (active) setTotal(null);
      });
    return () => {
      active = false;
    };
  }, [role, item.id, refresh]);
  return (
    <section className="panel priority">
      <div className="heading">
        <div>
          <h2>
            <ScanLine size={17} /> {f.title}
          </h2>
          <small>{f.note}</small>
        </div>
        <div className="review-actions">
          <button onClick={() => queue(f.status)}>
            {f.label} · {fmt(total)} <small>all dates</small>
          </button>
          <Exports label={item.name} range={range} sheets={() => snapshot(item, range, k, v, e)} />
        </div>
      </div>
      {attention.length > 0 ? (
        <div className="signals">
          {attention.map((s) => (
            <button key={s.title} onClick={() => (s.caseId ? open(s.caseId) : inspect(s.screen, s.report))}>
              <strong>
                {s.title} <ArrowUpRight size={14} />
              </strong>
              <span>{s.reason}</span>
            </button>
          ))}
        </div>
      ) : (
        <p className="muted">No review signals found in the available records.</p>
      )}
      <details>
        <summary>How signals are flagged</summary>Historical checks highlight three or more consecutive hourly
        breaches, a rise of at least one percentage point, a tag with at least 70% share, sampling or coverage
        gaps and overlapping stops. These are synthetic review rules. They do not create cases or establish
        causes.
      </details>
    </section>
  );
}

export function Drilldown({
  r,
  item,
  range,
  tag,
  limits,
}: {
  r: Report | null;
  item: Equipment;
  range: WindowRange;
  tag: string;
  limits: Evaluation[];
}) {
  type Point = {
    report_id: string;
    starts_at: string;
    source_id: string;
    tags: Record<string, number> | null;
    channels: { defect_id: string; channel: string; quantity: number }[] | null;
  };
  const [data, set] = useState<Point[] | null>(null);
  useEffect(() => {
    let active = true;
    set(null);
    request<{ points: Point[] }>("/analytics?" + query(item.id, range) + "&horizon=7&reduction=0")
      .then((x) => {
        if (active) set(x.points);
      })
      .catch(() => {
        if (active) set([]);
      });
    return () => {
      active = false;
    };
  }, [item.id, range]);
  if (!data) return <small role="status">Checking report evidence…</small>;
  if (r) {
    const row = data.find((t) => t.report_id === r.report_id && t.source_id === r.source_id);
    const target = limits.filter(
      (t) =>
        t.metric === "waste_percent" &&
        Date.parse(t.starts_at) === Date.parse(r.starts_at) &&
        Date.parse(t.ends_at) === Date.parse(r.ends_at) &&
        t.source_ids.includes(r.source_id),
    );
    return (
      <div>
        <p>
          End {date(r.ends_at)} · reported {fmt(r.reported_rate, true)} ·{" "}
          {target.length === 1
            ? target[0].status.replaceAll("_", " ") + " at " + fmt(target[0].threshold, true)
            : "No matching evaluation in view"}
        </p>
        <small>
          {row?.tags
            ? Object.entries(row.tags)
                .map(([key, n]) => key + " × " + fmt(n))
                .join(" · ")
            : "Report tag details unavailable"}
        </small>
      </div>
    );
  }
  const points = data.filter((t) => t.tags?.[tag] != null);
  if (!points.length) return <small>Per-report tag counts unavailable.</small>;
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th>Report (UTC)</th>
            <th>Tag count</th>
            <th>Channels</th>
          </tr>
        </thead>
        <tbody>
          {points.map((t) => (
            <tr key={t.report_id}>
              <td>{date(t.starts_at)}</td>
              <td>{fmt(t.tags?.[tag])}</td>
              <td>
                {t.channels
                  ?.filter((c) => c.defect_id === tag)
                  .map((c) => c.channel + " × " + fmt(c.quantity))
                  .join(", ") || "Unavailable"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
