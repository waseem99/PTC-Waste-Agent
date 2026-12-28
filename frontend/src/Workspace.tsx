import {
  metrics,
  measure,
  sortRows,
  scopeLabel,
  machineMetrics,
  caseMetrics,
  type Metric,
  type Reading,
} from "./metrics";
import type { Comparison } from "./analysis";
import { Exports } from "./Review";
import { useEffect, useState } from "react";
import {
  Activity,
  BookOpen,
  Bot,
  ChartNoAxesCombined,
  ChevronRight,
  Factory,
  Gauge,
  LayoutGrid,
  ListChecks,
  Menu,
  Settings2,
  Sparkles,
  Table2,
} from "lucide-react";
import { date, fmt, type WindowRange } from "./presentation";
export { date, fmt, query, type WindowRange } from "./presentation";
import type { Equipment, Evaluation, Report } from "./main";

export const screens = {
  overview: ["Overview", "Waste overview", LayoutGrid],
  factory: ["Factory", "Factory overview", Factory],
  machines: ["Machines", "Machine comparison", Factory],
  waste: ["Waste intelligence", "Waste & quality", ChartNoAxesCombined],
  reliability: ["Reliability", "Machine reliability", Activity],
  cases: ["Investigations", "Investigations", ListChecks],
  analytics: ["Predictive analytics", "Predictive analytics", Gauge],
  studio: ["Operator mode", "Operator console", Activity],
  assistant: ["AI assistant", "Waste Agent", Bot],
  library: ["Knowledge library", "Knowledge library", BookOpen],
  admin: ["Administration", "Administration", Settings2],
  native: ["Native evidence", "Evidence review", Table2],
} as const;
export type Screen = keyof typeof screens;
export function route(): Screen {
  const id = location.hash.slice(2);
  return Object.hasOwn(screens, id) && id !== "native" ? (id as Screen) : "overview";
}
export function Sidebar({
  page,
  go,
  count,
  native,
  studio,
  chat,
}: {
  page: Screen;
  go: (s: Screen) => void;
  count?: number;
  native: boolean;
  studio: boolean;
  chat: boolean;
}) {
  const [expanded, toggle] = useState(false);
  return (
    <aside className={"rail" + (expanded ? " expanded" : "")}>
      <div className="brand">
        <span className="mark">
          <Factory size={21} />
        </span>
        <div>
          Waste Agent<small>Production intelligence</small>
        </div>
        <button
          className="menuToggle"
          aria-label="All sections"
          aria-expanded={expanded}
          onClick={() => toggle(!expanded)}
        >
          <Menu size={17} /> Menu
        </button>
      </div>
      <nav aria-label="Workspace">
        {(Object.keys(screens) as Screen[]).map((id) => {
          if (
            (id === "studio" && !studio) ||
            (id === "native") !== native ||
            ((id === "assistant" || id === "factory") && !chat)
          )
            return null;
          const [title, , Icon] = screens[id];
          return (
            <button
              key={id}
              className={id === page ? "active" : ""}
              aria-current={page === id ? "page" : undefined}
              onClick={() => {
                toggle(false);
                go(id);
              }}
            >
              <Icon size={17} aria-hidden="true" />
              {title}
              {id === "cases" && count != null ? " (" + count + ")" : ""}
            </button>
          );
        })}
      </nav>
      <div className="railnote">
        <Sparkles size={17} /> {native ? "Evidence review" : "Human review required"}
        <small>No machine control</small>
      </div>
    </aside>
  );
}
export function Machines({
  items,
  range,
  refresh,
  select,
  initial,
  synthetic,
}: {
  items: Equipment[];
  range: WindowRange | null;
  refresh: number;
  select: (id: string, page: Screen) => void;
  initial?: Comparison;
  synthetic: boolean;
}) {
  const [metric, pick] = useState<Metric>(initial?.metric ?? "rate");
  const [low, reverse] = useState(initial?.low ?? false);
  const [filter, restrict] = useState(initial?.ids ?? []);
  const [tag, setTag] = useState(initial?.tag ?? "");
  const [rows, setRows] = useState<Reading[] | null>(null);
  const selected = items.filter((m) => !filter.length || filter.includes(m.id));
  const unit = metrics[metric][1],
    label =
      (tag ? tag + " " : "") +
      (tag && metric === "share"
        ? "Tag share"
        : tag && metric === "observations"
          ? "Recorded inspection quantity"
          : metrics[metric][0]);
  const scope = scopeLabel(metric);
  useEffect(() => {
    let active = true;
    setRows(null);
    if (range)
      Promise.all(
        items
          .filter((m) => !filter.length || filter.includes(m.id))
          .map((m) => measure(m, range, metric, tag || undefined)),
      ).then((r) => {
        if (active) setRows(r);
      });
    return () => {
      active = false;
    };
  }, [items, range, refresh, metric, filter, tag]);
  const sorted = rows ? sortRows(rows, low) : [];
  const high = Math.max(1, ...sorted.map((r) => r.value ?? 0));
  const destination = machineMetrics.includes(metric)
    ? "reliability"
    : caseMetrics.includes(metric)
      ? "cases"
      : metric === "breaches"
        ? "overview"
        : ["outcomes", "recurrences", "forecast"].includes(metric)
          ? "analytics"
          : "waste";
  return (
    <section className="panel">
      <div className="heading">
        <div>
          <h2>Fleet performance</h2>
          <p className="muted">
            {scope} · {selected.length} machines · select a row for evidence.
          </p>
        </div>
        {synthetic && range && rows && (
          <Exports
            label="Fleet comparison"
            range={range}
            sheets={() => [
              {
                name: "Comparison",
                rows: [
                  ["Machine", "Equipment", label + (unit ? " (" + unit.trim() + ")" : ""), "Evidence"],
                  ...sorted.map((r) => [r.machine.name, r.machine.code, r.value, r.detail ?? scope]),
                ],
              },
              {
                name: "Scope",
                rows: [
                  ["Data", "Selection"],
                  ["Mode", "Synthetic only"],
                  ["Period", scope],
                  ["Applied filter", date(range.start) + " to " + date(range.end)],
                  ["Sort", low ? "Ascending" : "Descending"],
                ],
              },
            ]}
          />
        )}
      </div>
      <div className="rank-controls">
        <label>
          Rank by
          <select
            value={metric}
            onChange={(e) => {
              pick(e.target.value as Metric);
              setTag("");
            }}
          >
            {Object.entries(metrics).map(([key, [name]]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Order
          <select value={low ? "low" : "high"} onChange={(e) => reverse(e.target.value === "low")}>
            <option value="high">Highest first</option>
            <option value="low">Lowest first</option>
          </select>
        </label>
        {["share", "tags", "observations"].includes(metric) && (
          <label>
            Defect
            <select value={tag} onChange={(e) => setTag(e.target.value)}>
              <option value="">All tags</option>
              <option>D-A</option>
              <option>D-B</option>
            </select>
          </label>
        )}
        {filter.length > 0 && filter.length < items.length && (
          <button className="secondary" onClick={() => restrict([])}>
            Show all machines
          </button>
        )}
      </div>
      {!range ? (
        <p>Apply a reporting window.</p>
      ) : !rows ? (
        <p role="status">Comparing machines…</p>
      ) : (
        sorted.map(({ machine: m, value: n, detail }, i) => (
          <button
            key={m.id}
            className="rank-row"
            aria-label={
              m.code +
              " " +
              m.name +
              " " +
              (metric === "rate" ? "Waste rate" : label) +
              " " +
              fmt(n) +
              (n == null ? "" : unit)
            }
            onClick={() => select(m.id, destination)}
          >
            <span>{n == null ? "—" : sorted.findIndex((r) => r.value === n) + 1}</span>
            <span>
              <b>{m.name}</b>
              <small>
                {m.code} {detail}
              </small>
            </span>
            <span className="track">
              <span style={{ width: ((n ?? 0) * 100) / high + "%" }} />
            </span>
            <strong>{n == null ? "Unavailable" : fmt(n) + unit}</strong>
            <ChevronRight size={17} />
          </button>
        ))
      )}
      {rows && sorted.some((r) => r.value == null) && (
        <p className="muted">Unavailable records are excluded from the ranking.</p>
      )}
    </section>
  );
}

export function ReportChart({
  reports,
  limits,
  pick,
}: {
  reports: Report[];
  limits: Evaluation[];
  pick: (r: Report) => void;
}) {
  const [i, focus] = useState(-1);
  const lookup = new Map(
    limits
      .filter((e) => e.status !== "suppressed" && e.metric === "waste_percent")
      .map((e) => [Date.parse(e.starts_at) + "/" + Date.parse(e.ends_at), e]),
  );
  const match = (r: Report) => lookup.get(Date.parse(r.starts_at) + "/" + Date.parse(r.ends_at));
  const peak = Math.max(
    1,
    ...reports.map((r) => Math.max(Number(r.computed_rate ?? 0), Number(match(r)?.threshold ?? 0))),
  );
  const active = reports[i] ?? reports.at(-1);
  return (
    <section className="panel trend">
      <div className="heading">
        <h2>Waste rate by report</h2>
        <small>UTC · %</small>
      </div>
      {!active ? (
        <p>No reports in this window.</p>
      ) : (
        <>
          <div className="plot">
            <div className="columns" style={{ minWidth: reports.length * 22 }}>
              {reports.map((r, index) => {
                const e = match(r);
                return (
                  <button
                    key={r.report_id}
                    aria-label={date(r.starts_at) + " · " + fmt(r.computed_rate, true) + " · Inspect report"}
                    title={
                      date(r.starts_at) +
                      " · " +
                      fmt(r.waste) +
                      " waste / " +
                      fmt(r.production) +
                      " units · " +
                      fmt(r.computed_rate, true) +
                      (e ? " · limit " + fmt(e.threshold, true) : "")
                    }
                    onKeyDown={(event) => {
                      const indexShift = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
                      if (indexShift) {
                        event.preventDefault();
                        (
                          event.currentTarget.parentElement?.children[index + indexShift] as
                            | HTMLElement
                            | undefined
                        )?.focus();
                      }
                    }}
                    onFocus={() => focus(index)}
                    onMouseEnter={() => focus(index)}
                    onClick={() => pick(r)}
                  >
                    <span className="shaft">
                      {e?.threshold != null && (
                        <i style={{ bottom: (Number(e.threshold) * 90) / peak + "%" }} />
                      )}
                      {r.computed_rate != null ? (
                        <b
                          className={e?.status === "breach" ? "over" : ""}
                          style={{ height: (Number(r.computed_rate) * 90) / peak + "%" }}
                        />
                      ) : (
                        "—"
                      )}
                    </span>
                    <small>
                      {reports.length < 25 ? date(r.starts_at).slice(11, 13) : date(r.starts_at).slice(8, 10)}
                    </small>
                  </button>
                );
              })}
            </div>
          </div>
          <div className="readout" aria-live="polite">
            {date(active.starts_at)} · {fmt(active.computed_rate, true)}{" "}
            {match(active)?.threshold != null && " / " + fmt(match(active)?.threshold, true) + " limit"}
            {" · "}
            {fmt(active.waste)} waste / {fmt(active.production)} units
          </div>
          <small>Choose a bar to inspect its report. Amber marks a recorded breach.</small>
        </>
      )}
    </section>
  );
}
