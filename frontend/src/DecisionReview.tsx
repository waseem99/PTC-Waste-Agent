import { useEffect, useState } from "react";
import { Activity, Calculator, ClipboardList, TrendingUp } from "lucide-react";
import {
  type Decision,
  type Objective,
  simulate,
  trend,
  summary,
  streak,
  health,
  uncertain,
  trendUnavailable,
  objectives,
} from "./decision";
import { metrics } from "./metrics";
import { fmt, type WindowRange } from "./presentation";
import { type Row, total } from "./factory";
import "./decision.css";
const panels = {
  Summary: ClipboardList,
  "What-if simulator": Calculator,
  Trends: TrendingUp,
  "Data health": Activity,
};
type Props = {
  rows: Row[];
  range: WindowRange;
  initial?: Decision;
  objective: Objective;
  change: (o: Objective) => void;
};
const valid = (s: string) => /^\d+(?:\.\d{1,2})?$/.test(s) && Number(s) <= 100;
export function DecisionReview({ rows, range, initial, objective, change }: Props) {
  const [panel, open] = useState<Decision["panel"]>(initial?.panel ?? "Summary");
  const [goal, setGoal] = useState(String(initial?.goal ?? ""));
  const [cut, setCut] = useState(String(initial?.reduction ?? (initial?.goal != null ? "" : 20)));
  const [span, choose] = useState(String(initial?.span ?? ""));
  const [scope, setScope] = useState(initial?.affected?.join(",") ?? "");
  const affected = scope ? scope.split(",") : undefined;
  const result =
    (!goal || valid(goal)) && (!cut || valid(cut)) && (cut || goal)
      ? simulate(rows, range, affected, cut ? Number(cut) : undefined, goal ? Number(goal) : undefined)
      : undefined;
  const [info, store] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    store({});
    if (panel === "Data health" || panel === "Trends") {
      Promise.all(
        rows.map(async (r) => [
          r.machine.id,
          panel === "Data health"
            ? await health(r, range)
            : ((await streak(r, range)) ?? "Complete hourly evaluations unavailable."),
        ]),
      )
        .then((entries) => {
          if (active) store(Object.fromEntries(entries));
        })
        .catch(() => {
          if (active) store(Object.fromEntries(rows.map((r) => [r.machine.id, "Evidence unavailable."])));
        });
    }
    return () => {
      active = false;
    };
  }, [panel, rows, range]);
  const lines = summary(rows, range, objective);
  const periods = span === "" ? undefined : /^[1-9]\d*$/.test(span) ? Number(span) : NaN;
  const subset = affected && affected.length > 1;
  return (
    <section className="panel decisions" aria-label="Decision review">
      <div className="decision-tabs" role="group" aria-label="Decision tools">
        {(Object.keys(panels) as Decision["panel"][]).map((k) => {
          const Icon = panels[k];
          return (
            <button key={k} aria-pressed={panel === k} onClick={() => open(k)}>
              <Icon size={16} />
              {k}
            </button>
          );
        })}
      </div>
      {panel === "Summary" && (
        <>
          <div className="heading">
            <h2>Management summary</h2>
            <label>
              Investigation objective
              <select value={objective} onChange={(e) => change(e.target.value as Objective)}>
                {objectives.map((k) => (
                  <option value={k} key={k}>
                    {metrics[k][0]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="decision-lines">
            {lines.slice(0, 3).map((line, i) => (
              <div key={i}>
                <small>{["Waste", "Reliability", "Watch list"][i]}</small>
                {line}
              </div>
            ))}
          </div>
        </>
      )}
      {panel === "What-if simulator" && (
        <>
          <div className="decision-inputs">
            <label>
              Reduce waste on
              <select value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="">All displayed machines</option>
                {subset && (
                  <option value={initial?.affected?.join(",")}>
                    {rows
                      .filter((r) => affected?.includes(r.machine.id))
                      .map((r) => r.machine.name)
                      .join(", ")}
                  </option>
                )}
                {rows.map((r) => (
                  <option key={r.machine.id} value={r.machine.id}>
                    {r.machine.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Waste reduction (%)
              <input
                type="number"
                min={0}
                max={100}
                step={0.01}
                value={cut}
                onChange={(e) => setCut(e.target.value)}
                placeholder="Optional"
              />
            </label>
            <label>
              Target rate (%)
              <input
                type="number"
                min={0}
                max={100}
                step={0.01}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="Optional"
              />
            </label>
          </div>
          <div aria-live="polite">
            {result ? (
              <>
                <div className="decision-lines">
                  <div>
                    <small>Recorded rate</small>
                    <b>{fmt(total(rows, "rate"), true)}</b>
                  </div>
                  <div>
                    <small>After reduction</small>
                    <b>{fmt(result.rate, true)}</b>
                  </div>
                  <div>
                    <small>{goal ? "Units to remove from baseline" : "Fewer unit equivalents"}</small>
                    <b>{fmt(result.needed ?? result.saved)}</b>
                  </div>
                </div>
                {result.lines.slice(1).map((line) => (
                  <p key={line}>{line}</p>
                ))}
              </>
            ) : (
              <p>
                {(!cut && !goal) || (cut && !valid(cut)) || (goal && !valid(goal))
                  ? "Enter a reduction or target from 0 to 100 with up to two decimal places."
                  : uncertain}
              </p>
            )}
          </div>
        </>
      )}
      {panel === "Trends" && (
        <>
          <div className="heading">
            <h2>Weighted waste rate</h2>
            <label>
              Hours at each end
              <input
                type="number"
                min={1}
                step={1}
                value={span}
                onChange={(e) => choose(e.target.value)}
                placeholder="Equal halves"
              />
            </label>
          </div>
          {(rows.length > 1 ? [rows, ...rows.map((r) => [r])] : [rows]).map((rs) => {
            const t = trend(rs, range, periods),
              one = rs.length === 1 ? rs[0] : undefined;
            return (
              <div className="decision-record" key={one?.machine.id ?? "combined"}>
                <b>{one?.machine.name ?? "Combined"}</b>
                <div>
                  {t ? (
                    <>
                      <strong>
                        {fmt(t.first.rate, true)} → {fmt(t.last.rate, true)} · {t.delta > 0 ? "+" : ""}
                        {fmt(t.delta)} pp
                      </strong>
                      <div className="decision-bars" aria-hidden="true">
                        {[t.first, t.last].map((x, i) => (
                          <i
                            key={i}
                            style={{
                              width: (100 * x.rate) / Math.max(t.first.rate, t.last.rate, 0.0001) + "%",
                            }}
                          />
                        ))}
                      </div>
                      <small>
                        {t.first.label}
                        <br />
                        {t.last.label}
                      </small>
                    </>
                  ) : (
                    trendUnavailable
                  )}
                  {one && <p>{info[one.machine.id] ?? "Checking hourly evaluations…"}</p>}
                </div>
              </div>
            );
          })}
          <small>
            Each pair shares a scale. Changes are in percentage points. Consecutive hours use the full
            selected window.
          </small>
        </>
      )}
      {panel === "Data health" && (
        <>
          <h2>Report coverage</h2>
          <p>Delays are relative to the selected UTC end. Import times describe synthetic history.</p>
          {rows.map((r) => (
            <div className="decision-record" key={r.machine.id}>
              <b>{r.machine.name}</b>
              <div>{info[r.machine.id] ?? "Checking sources…"}</div>
            </div>
          ))}
        </>
      )}
    </section>
  );
}
