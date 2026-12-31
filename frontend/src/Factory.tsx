import { priorityScore, type Weights } from "./analyst";
import { DecisionReview } from "./DecisionReview";
import { focus, summary, type Objective } from "./decision";
import { useEffect, useState, useMemo } from "react";
import { ArrowRight, ArrowDownUp, ListFilter } from "lucide-react";
import type { Equipment } from "./main";
import type { Comparison } from "./analysis";
import { type WindowRange, fmt, date } from "./presentation";
import { type Metric, metrics, scopeLabel } from "./metrics";
import { type Rule, type Row, readRows, matches, order, value, total, format, contribution } from "./factory";
import { Exports } from "./Review";
import "./factory.css";

const core: Metric[] = ["production", "units", "rate", "downtime", "stops"];
const colors = ["#096f69", "#286788", "#6c64a3", "#bb621c"];
type Props = {
  items: Equipment[];
  range: WindowRange;
  refresh: number;
  onSelection: (codes: string) => void;
  initial?: Comparison;
  inspect: (id: string) => void;
};
export default function Factory({ items, range, refresh, onSelection, initial, inspect }: Props) {
  const [chosen, choose] = useState(initial?.rule ? initial.scope : initial?.ids);
  const [sort, setSort] = useState<Metric>(initial?.metric ?? "units");
  const [low, reverse] = useState(initial?.low ?? false);
  const [metric, measure] = useState<Metric>(initial?.rule?.metric ?? "rate");
  const [op, change] = useState<Rule["op"]>(initial?.rule?.op ?? ">");
  const [cut, limit] = useState(initial?.rule ? String(initial.rule.value) : "");
  const [second, setSecond] = useState(initial?.second);
  const [either, combine] = useState(initial?.either ?? false);
  const [objective, aim] = useState<Objective>(initial?.decision?.objective ?? "units");
  const [weights, weigh] = useState<Weights | undefined>(initial?.decision?.weights);
  const [preset, setPreset] = useState(initial?.decision);
  const [loaded, store] = useState<Row[]>();
  const [extra, extend] = useState(initial?.fields ?? []);
  const [tag, setTag] = useState(initial?.tag);
  const columns = [
    ...new Set([
      ...extra,
      ...core,
      "mtbf" as const,
      metric,
      sort,
      objective,
      ...(second ? [second.metric] : []),
    ]),
  ];
  const key = columns.join(",");
  useEffect(() => {
    let active = true;
    store(undefined);
    readRows(items, range, key.split(",") as Metric[], tag).then((r) => {
      if (active) store(r);
    });
    return () => {
      active = false;
    };
  }, [items, range, key, refresh, tag]);
  const included = (id: string) => !chosen || chosen.includes(id);
  const { rows, missing } = useMemo(() => {
    const selected = (loaded ?? []).filter((r) => !chosen || chosen.includes(r.machine.id));
    const rule = cut !== "" ? { op, value: Number(cut), metric } : undefined;
    const known = selected.filter(
      (r) => (!rule || value(r, metric) != null) && (!second || value(r, second.metric) != null),
    );
    const results = known.filter((r) => {
      const a = rule && matches(value(r, metric), rule);
      const b = second && matches(value(r, second.metric), second);
      return rule && second ? (either ? a || b : a && b) : (a ?? b ?? true);
    });
    return { rows: order(results, sort, low), missing: selected.length - known.length };
  }, [loaded, chosen, cut, op, metric, second, either, sort, low]);
  const codes = rows.map((r) => r.machine.code).join(", ");
  useEffect(() => {
    onSelection(codes);
    return () => onSelection("");
  }, [codes, onSelection]);
  const shares = order(rows, "units", false);
  const name = (m: Metric) =>
    (tag && ["share", "tags", "observations"].includes(m) ? tag + " " : "") +
    (tag && m === "observations" ? "Inspection quantity" : metrics[m][0]);
  const unit = (m: Metric) => metrics[m][1].trim();
  const label = (m: Metric) => name(m) + (unit(m) ? " (" + unit(m) + ")" : "");
  const period = date(range.start) + " – " + date(range.end);
  const windowStatus =
    [
      cut !== "" ? label(metric) + " " + op + " " + cut : "",
      second ? label(second.metric) + " " + second.op + " " + second.value : "",
    ]
      .filter(Boolean)
      .join(either ? " OR " : " AND ") || "No threshold";
  const blended = weights ? priorityScore(rows, range, weights) : undefined;
  const { leaders: attention, text: recommendation } = blended ?? focus(rows, objective, range);
  const objectiveLabel = blended?.description ?? name(objective);

  function reset() {
    weigh(undefined);
    setSecond(undefined);
    combine(false);
    aim("units");
    setPreset(undefined);
    choose(undefined);
    measure("rate");
    change(">");
    limit("");
    setSort("units");
    reverse(false);
    extend([]);
    setTag(undefined);
  }
  return (
    <div className="factory">
      <section className="panel factory-controls">
        <div className="heading">
          <h2>
            <ListFilter size={16} /> Machine selection
          </h2>
          <button className="link" onClick={reset}>
            Reset selection
          </button>
        </div>
        <div className="fleet-picks">
          {items.map((e) => (
            <button
              key={e.id}
              className={included(e.id) ? "" : "secondary"}
              aria-pressed={included(e.id)}
              onClick={() =>
                choose(
                  items.filter((m) => (m.id === e.id ? !included(m.id) : included(m.id))).map((m) => m.id),
                )
              }
            >
              {e.name}
            </button>
          ))}
        </div>
        <div className="fleet-picks">
          <label>
            Filter measure
            <select
              value={metric}
              onChange={(e) => {
                measure(e.target.value as Metric);
                limit("");
              }}
            >
              {(Object.keys(metrics) as Metric[]).map((k) => (
                <option key={k} value={k}>
                  {label(k)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Condition
            <select value={op} onChange={(e) => change(e.target.value as Rule["op"])}>
              {Object.entries({
                ">": "Above",
                ">=": "At least",
                "=": "Exactly",
                "<=": "At most",
                "<": "Below",
              }).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label>
            Threshold {unit(metric)}
            <input
              type="number"
              min={0}
              step="any"
              placeholder="Any"
              value={cut}
              onChange={(e) => limit(e.target.value)}
            />
          </label>
          <small role="status">
            {loaded ? rows.length + " of " + items.length + " shown" : "Loading evidence…"}
            {missing ? " · " + missing + " unmeasured" : ""}
          </small>
        </div>
        <div className="rule-pair">
          {second ? (
            <>
              <label>
                Match
                <select value={either ? "any" : "both"} onChange={(e) => combine(e.target.value === "any")}>
                  <option value="both">Both (AND)</option>
                  <option value="any">Either (OR)</option>
                </select>
              </label>
              <label>
                Second measure
                <select
                  value={second.metric}
                  onChange={(e) => setSecond({ ...second, metric: e.target.value as Metric })}
                >
                  {(Object.keys(metrics) as Metric[]).map((k) => (
                    <option key={k} value={k}>
                      {label(k)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Second condition
                <select
                  value={second.op}
                  onChange={(e) => setSecond({ ...second, op: e.target.value as Rule["op"] })}
                >
                  {[">", ">=", "=", "<=", "<"].map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
              </label>
              <label>
                Second limit {unit(second.metric)}
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={second.value}
                  onChange={(e) => setSecond({ ...second, value: Number(e.target.value) })}
                />
              </label>
              <button className="link" onClick={() => setSecond(undefined)}>
                Remove condition
              </button>
            </>
          ) : (
            <button className="link" onClick={() => setSecond({ metric: "downtime", op: "<", value: 30 })}>
              Add condition
            </button>
          )}
        </div>
      </section>
      {loaded &&
        (!rows.length ? (
          <section className="panel">
            <h2>No machines match</h2>
            <p>Change the selection or clear the threshold. Unknown values are excluded.</p>
          </section>
        ) : (
          <>
            <div className="cards">
              {core.slice(0, 4).map((m) => (
                <article key={m}>
                  <h2>{name(m)}</h2>
                  <strong>{format(total(rows, m), m)}</strong>
                  <small>
                    {m === "rate"
                      ? "Total waste / total production"
                      : m === "downtime"
                        ? "Machine minutes"
                        : "Selected machines"}
                  </small>
                </article>
              ))}
            </div>
            <DecisionReview
              key={
                rows
                  .map((r) => r.machine.id)
                  .sort()
                  .join(",") + JSON.stringify(preset)
              }
              rows={rows}
              range={range}
              initial={
                preset?.affected?.some((id) => !rows.find((r) => r.machine.id === id)) ? undefined : preset
              }
              objective={objective}
              weights={weights}
              weigh={weigh}
              change={aim}
            />
            <div className="factory-grid">
              <section className="panel">
                <h2>Share of waste units</h2>
                <div className="fleet-strip" aria-hidden="true">
                  {shares.map((r, i) => (
                    <span
                      key={r.machine.id}
                      style={{ width: (contribution(r, rows) ?? 0) + "%", background: colors[i % 4] }}
                    />
                  ))}
                </div>
                {shares.map((r, i) => (
                  <button className="split-row" key={r.machine.id} onClick={() => inspect(r.machine.id)}>
                    <i style={{ background: colors[i % 4] }} />
                    <b>{r.machine.name}</b>
                    <span>{fmt(value(r, "units"))} units</span>
                    <strong>{fmt(contribution(r, rows), true)}</strong>
                    <ArrowRight size={15} />
                  </button>
                ))}
                <small>
                  Share uses waste units across the displayed machines. A dash indicates an unavailable share.
                </small>
              </section>
              <section className="panel first-look">
                <span className="eyebrow">Investigation priority</span>
                <h2>
                  {attention.length
                    ? attention.map((r) => r.machine.name).join(" · ")
                    : "No priority selected"}
                </h2>
                <p>{recommendation}</p>
                <small>Ranked by {objectiveLabel}. Confirm the evidence before assigning a cause.</small>
                {attention.length
                  ? attention.map((r) => (
                      <button key={r.machine.id} onClick={() => inspect(r.machine.id)}>
                        Inspect {r.machine.name} <ArrowRight size={14} />
                      </button>
                    ))
                  : null}
              </section>
            </div>
            <section className="panel">
              <div className="heading">
                <h2>Machine breakdown</h2>
                <Exports
                  label="Factory"
                  range={range}
                  sheets={() => [
                    {
                      name: "Summary",
                      rows: [
                        ["Scope", "Value"],
                        ["Environment", "Synthetic only"],
                        ["Window", period],
                        ["Filter", windowStatus],
                        ["Machines", rows.map((r) => r.machine.name).join(", ")],
                        ...core.map((m) => [label(m), total(rows, m)]),
                        ["Objective", objectiveLabel],
                        ...(blended?.ranked.map((r) => [r.row.machine.name + " priority / 100", r.score]) ??
                          []),
                        ...summary(rows, range, objective).map((line, i) => [
                          ["Waste", "Reliability", "Watch list", "Priority"][i],
                          i === 3 ? recommendation : line,
                        ]),
                      ],
                    },
                    {
                      name: "Breakdown",
                      rows: [
                        ["Machine", "Equipment", "Waste contribution (%)", ...columns.map(label)],
                        ...rows.map((r) => [
                          r.machine.name,
                          r.machine.code,
                          contribution(r, rows),
                          ...columns.map((k) => value(r, k)),
                        ]),
                      ],
                    },
                    {
                      name: "Evidence",
                      rows: [
                        ["Machine", "Report and state sources"],
                        ...rows.map((r) => [r.machine.name, r.sources.join(", ") || null]),
                      ],
                    },
                    {
                      name: "Definitions",
                      rows: [["Measure", "Scope"], ...columns.map((k) => [label(k), scopeLabel(k)])],
                    },
                  ]}
                />
              </div>
              <div className="tablewrap" tabIndex={0} role="region" aria-label="Machine metrics">
                <table>
                  <thead>
                    <tr>
                      <th>Machine</th>
                      {columns.map((m) => (
                        <th key={m} aria-sort={sort !== m ? "none" : low ? "ascending" : "descending"}>
                          <button
                            className="link"
                            onClick={() => {
                              reverse(sort === m ? !low : false);
                              setSort(m);
                            }}
                          >
                            {label(m)} <ArrowDownUp size={13} />
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.machine.id}>
                        <td>
                          <button className="link" onClick={() => inspect(r.machine.id)}>
                            {r.machine.name}
                          </button>
                        </td>
                        {columns.map((m) => (
                          <td key={m}>{format(value(r, m), m)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <small>
                {period} · {[...new Set(columns.map(scopeLabel))].join(" · ")}. Missing records prevent
                complete totals.
              </small>
            </section>
          </>
        ))}
    </div>
  );
}
