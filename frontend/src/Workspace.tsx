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
import { request } from "./auth";
import type { Equipment, KPI, Evaluation, Report } from "./main";

export const screens = {
  overview: ["Overview", "Waste overview", LayoutGrid],
  machines: ["Machines", "Machine comparison", Factory],
  waste: ["Waste intelligence", "Waste & quality", ChartNoAxesCombined],
  reliability: ["Reliability", "Machine reliability", Activity],
  cases: ["Investigations", "Investigations", ListChecks],
  analytics: ["Predictive analytics", "Predictive analytics", Gauge],
  assistant: ["AI assistant", "Waste Agent", Bot],
  library: ["Knowledge library", "Knowledge library", BookOpen],
  admin: ["Administration", "Administration", Settings2],
  native: ["Native evidence", "Evidence review", Table2],
} as const;
export type Screen = keyof typeof screens;
export type WindowRange = { start: string; end: string };
export const fmt = (n: number | string | null | undefined, percent = false) =>
  n == null ? "—" : Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 }) + (percent ? "%" : "");
export const date = (s: string | null | undefined) =>
  s ? new Date(s).toISOString().slice(0, 16).replace("T", " ") + " UTC" : "—";
export const query = (id: string, range: WindowRange) =>
  new URLSearchParams({ equipment_id: id, ...range }).toString();
export const fleet = async (items: Equipment[], range: WindowRange) =>
  Promise.all(
    items.map(async (machine) => {
      try {
        return { machine, kpi: await request<KPI>("/kpis?" + query(machine.id, range)) };
      } catch {
        return { machine, kpi: null };
      }
    }),
  );

export function route(): Screen {
  const id = location.hash.slice(2);
  return Object.hasOwn(screens, id) && id !== "native" ? (id as Screen) : "overview";
}
export function Sidebar({
  page,
  go,
  count,
  native,
  chat,
}: {
  page: Screen;
  go: (s: Screen) => void;
  count?: number;
  native: boolean;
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
          if ((id === "native") !== native || (id === "assistant" && !chat)) return null;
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
}: {
  items: Equipment[];
  range: WindowRange | null;
  refresh: number;
  select: (id: string) => void;
}) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof fleet>> | null>(null);
  const [sort, setSort] = useState<"waste" | "waste_percent" | "production">("waste_percent");
  useEffect(() => {
    let active = true;
    setRows(null);
    if (range)
      fleet(items, range).then((r) => {
        if (active) setRows(r);
      });
    return () => {
      active = false;
    };
  }, [items, range, refresh]);
  const sorted = rows?.slice().sort((a, b) => Number(b.kpi?.[sort] ?? -1) - Number(a.kpi?.[sort] ?? -1));
  return (
    <section className="panel">
      <div className="heading">
        <div>
          <h2>Fleet performance</h2>
          <p className="muted">
            Same applied UTC window across authorized machines. Select a machine to inspect its reports.
          </p>
        </div>
        <label>
          Rank by
          <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
            <option value="waste_percent">Waste rate</option>
            <option value="waste">Waste units</option>
            <option value="production">Production</option>
          </select>
        </label>
      </div>
      {!range ? (
        <p>Select a reporting window.</p>
      ) : !sorted ? (
        <p role="status">Comparing machines…</p>
      ) : (
        sorted.map(({ machine: m, kpi: k }) => (
          <button key={m.id} className="fleetline" onClick={() => select(m.id)}>
            <span>
              <b>{m.code}</b>
              <small>{m.name}</small>
            </span>
            <span>
              <small>Production</small>
              {fmt(k?.production)}
            </span>
            <span>
              <small>Waste</small>
              {fmt(k?.waste)}
            </span>
            <span>
              <small>Waste rate</small>
              {fmt(k?.waste_percent, true)}
            </span>
            <span>
              <small>Top tag</small>
              {k?.pareto?.[0]?.defect_id ?? "—"}
            </span>
            <span>
              <small>Coverage</small>
              {!k ? "Unavailable" : k.complete ? "Complete" : "Partial"}
            </span>
            <ChevronRight size={18} />
          </button>
        ))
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
          <div className="readout">
            {date(active.starts_at)} · {fmt(active.computed_rate, true)}{" "}
            {match(active)?.threshold != null && " / " + fmt(match(active)?.threshold, true) + " limit"}
          </div>
          <small>Choose a bar to inspect its report. Amber marks a recorded breach.</small>
        </>
      )}
    </section>
  );
}
