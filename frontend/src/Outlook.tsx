import { useEffect, useState } from "react";
import { date, fmt, type WindowRange } from "./presentation";
import type { Row } from "./factory";
import { impactLabel, risk, recovery } from "./reasoning";
import { horizon, type Effect } from "./operatorModel";
import { readHistory } from "./analyst";
export function Outlook({ rows, focus, range }: { rows: Row[]; focus: Row; range: WindowRange }) {
  const [cut, change] = useState(10),
    [all, fleet] = useState(false);
  const data = horizon(all ? rows : [focus], range, cut);
  const estimate = recovery(all ? rows : [focus], range, cut);
  const actual = data?.observed || [],
    future = data?.forecasts || [];
  const top = Math.max(1, ...actual, ...future.map((r) => r.rate)) * 1.15;
  const points = (values: number[], start: number) =>
    values.map((v, i) => [36 + (i + start) * 53, 172 - (150 * v) / top].join(",")).join(" ");
  return (
    <div>
      <div className="st-actions">
        <h3>8-hour outlook</h3>
        <button aria-pressed={!all} onClick={() => fleet(false)}>
          {focus.machine.name}
        </button>
        <button aria-pressed={all} onClick={() => fleet(true)}>
          Fleet
        </button>
      </div>
      {!data ? (
        <p>
          Forecast withheld. Choose at least 14 complete hourly reports with positive production and a common
          window.
        </p>
      ) : (
        <>
          <div className="studio-split">
            <div>
              <svg
                viewBox="0 0 658 211"
                role="img"
                aria-label="Hourly history, projected waste and illustrative reduction"
              >
                {[0, 0.5, 1].map((v) => (
                  <g key={v}>
                    <line x1="36" x2="620" y1={172 - 150 * v} y2={172 - 150 * v} stroke="#385362" />
                    <text x="1" y={175 - 150 * v} fill="#bad2d5" fontSize="12">
                      {(top * v).toFixed(1)}%
                    </text>
                  </g>
                ))}
                <line x1={195} x2={195} y1="18" y2="175" stroke="#9cb6c0" strokeDasharray="4 5" />
                <polyline fill="none" strokeWidth="3" stroke="#f7fafb" points={points(actual, 0)} />
                {["rate", "scenario"].map((k, i) => (
                  <polyline
                    fill="none"
                    strokeDasharray={i ? "5 4" : ""}
                    strokeWidth="3"
                    key={k}
                    stroke={i ? "#7de3d4" : "#ffc170"}
                    points={points([actual[3], ...future.map((f) => (i ? f.scenario : f.rate))], 3)}
                  />
                ))}
                {["−3h", "End", "+4h", "+8h"].map((t, i) => (
                  <text key={t} x={[36, 195, 407, 619][i]} y="198" fill="#bad2d5" textAnchor="middle">
                    {t}
                  </text>
                ))}
              </svg>
              <p>White · recorded &nbsp; / &nbsp; Amber · projection &nbsp; / &nbsp; Mint · scenario</p>
            </div>
            <div>
              <h3>At +8 hours</h3>
              <strong className="st-big">
                {fmt(future[7].rate, true)} → {fmt(future[7].scenario, true)}
              </strong>
              {estimate && (
                <p>
                  Next eight hours at {fmt(estimate.output)} units produced per hour (window average) ·{" "}
                  {fmt(estimate.projected)} projected waste units vs {fmt(estimate.scenario)} in the scenario.
                  Illustrative difference {fmt(estimate.difference)} units.
                </p>
              )}
              <p>{risk(all ? rows : [focus], range)}</p>
              <label>
                Illustrative relative reduction · {cut}%
                <input type="range" min="0" max="100" value={cut} onChange={(e) => change(+e.target.value)} />
              </label>
              <p>
                Fixed output assumption. No measured saving or weight conversion. Each horizon keeps the last
                rate unless a trend beats it across at least five historical comparisons.
              </p>
            </div>
          </div>
          <details>
            <summary>Inspect all eight estimates and historical errors</summary>
            {future.map((f) => (
              <p key={f.h}>
                +{f.h} h · {fmt(f.rate, true)} / {fmt(f.scenario, true)} ·{" "}
                {f.useTrend ? "trend" : "last rate"} · mean absolute error in pp, trend {fmt(f.model)} vs last
                rate {fmt(f.base)} · {f.n} comparisons
              </p>
            ))}
          </details>
        </>
      )}
    </div>
  );
}
export function Log({
  focus,
  open,
  effects,
  select,
}: {
  focus: Row;
  open: (id: string) => void;
  effects: Record<string, Effect>;
  select: (id: string) => void;
}) {
  const [result, set] = useState<Awaited<ReturnType<typeof readHistory>> | null>(null),
    [query, filter] = useState("");
  useEffect(() => {
    let live = true;
    readHistory(focus.machine).then((h) => {
      if (live) set(h);
    });
    return () => {
      live = false;
    };
  }, [focus]);
  if (!result) return <p>{result === null ? "Reading case history…" : "Outcomes unavailable."}</p>;
  const rows = result.outcomes.filter((r) =>
    [r.case_id, r.metric, r.defect_id, r.action_id]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  function download() {
    const csv = [
      [
        "Case",
        "Action",
        "Metric",
        "Tag",
        "Baseline %",
        "Post %",
        "Change pp",
        "Threshold passed",
        "Current sources",
        "Post end",
        "Two-window estimate (units)",
        "Linked recurrence",
      ],
      ...rows.map((r) => [
        r.case_id,
        r.action_id,
        r.metric,
        r.defect_id,
        r.baseline_value,
        r.value,
        r.change_pp,
        r.passed,
        r.baseline_source_current && r.post_source_current,
        r.post_end,
        effects[r.case_id]?.report === r.report_id ? effects[r.case_id].units : "",
        effects[r.case_id]?.report === r.report_id ? effects[r.case_id].recurring : "",
      ]),
    ]
      .map((rr) =>
        rr
          .map((x) => {
            const v = String(x ?? "");
            return (
              '"' +
              (/^[=+@\s-]/.test(v) && !Number.isFinite(Number(v)) ? "'" : "") +
              v.replaceAll('"', '""') +
              '"'
            );
          })
          .join(","),
      )
      .join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "training-outcomes.csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <div>
      <h3>{focus.machine.name} · Review history across all dates</h3>
      <p>
        {result.recurrences.length} linked recurrences · changes are observational. A passing metric alone
        does not establish closure.
      </p>
      <div className="st-actions">
        <input
          aria-label="Search outcomes"
          value={query}
          placeholder="Case, action, metric or tag"
          onChange={(e) => filter(e.target.value)}
        />
        <button disabled={!rows.length} onClick={download}>
          Export results
        </button>
      </div>
      {!rows.length && <p>No measured outcomes match.</p>}
      {rows.map((r) => (
        <article key={r.action_id}>
          <b>
            {r.metric} · {r.defect_id || "Overall"} · {date(r.post_end)}
          </b>
          <p>
            {r.comparable && r.baseline_source_current && r.post_source_current
              ? fmt(Number(r.baseline_value), true) +
                " → " +
                fmt(Number(r.value), true) +
                " · " +
                fmt(Number(r.change_pp)) +
                " pp"
              : "Superseded or incomparable evidence"}{" "}
            · {r.passed ? "Met target" : "Above target"}
          </p>
          {effects[r.case_id]?.report === r.report_id && (
            <>
              <p>{impactLabel(effects[r.case_id])}</p>
              <button onClick={() => select(r.case_id)}>Discuss this result</button>
            </>
          )}
          <button onClick={() => open(r.case_id)}>Review case {r.case_id.slice(0, 8)}</button>
        </article>
      ))}
    </div>
  );
}
