import { PlanView } from "./PlanView";
import { spikes, reviewWeights } from "./briefing";
import { useEffect, useState } from "react";
import {
  readHistory,
  recurrenceCount,
  priorityScore,
  rankingNote,
  watches,
  investigate,
  historyNote,
  track,
  type Weights,
} from "./analyst";
import { ScanSearch, Activity, Calculator, ClipboardList, TrendingUp } from "lucide-react";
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
  "Review plan": ScanSearch,
  "What-if simulator": Calculator,
  Trends: TrendingUp,
  "Data health": Activity,
  "Investigation signals": ScanSearch,
};
type Props = {
  rows: Row[];
  range: WindowRange;
  initial?: Decision;
  objective: Objective;
  weights?: Weights;
  weigh: (weights?: Weights) => void;
  change: (o: Objective) => void;
};
const valid = (s: string) => /^\d+(?:\.\d{1,2})?$/.test(s) && Number(s) <= 100;
export function DecisionReview({ rows, range, initial, objective, change, weights, weigh }: Props) {
  const [panel, open] = useState<Decision["panel"]>(initial?.panel ?? "Summary");
  const [goal, setGoal] = useState(String(initial?.goal ?? ""));
  const [cut, setCut] = useState(String(initial?.reduction ?? (initial?.goal != null ? "" : 20)));
  const [span, choose] = useState(String(initial?.span ?? ""));
  const [scope, setScope] = useState(initial?.affected?.join(",") ?? "");
  const [split, setSplit] = useState(!!initial?.cuts);
  const [strict, limit] = useState(initial?.strict ?? false);
  const [cuts, adjust] = useState<Record<string, string>>(() =>
    Object.fromEntries(rows.map((r) => [r.machine.id, String(initial?.cuts?.[r.machine.id] ?? "")])),
  );
  const chosen = Object.entries(cuts).filter(([, v]) => v !== "");
  const affected = split ? chosen.map(([id]) => id) : scope ? scope.split(",") : undefined;
  const inputError =
    (!split && ((!cut && !goal) || (cut && !valid(cut)))) ||
    (goal && !valid(goal)) ||
    (split && (!chosen.length || chosen.some(([, v]) => !valid(v)))) ||
    (strict && goal !== "" && Number(goal) === 0);
  const result = inputError
    ? undefined
    : simulate(
        rows,
        range,
        affected,
        !split && cut ? Number(cut) : undefined,
        goal ? Number(goal) : undefined,
        split ? Object.fromEntries(chosen.map(([id, v]) => [id, Number(v)])) : undefined,
        strict,
      );
  const blended = weights ? priorityScore(rows, range, weights) : undefined;
  const [info, store] = useState<Record<string, string>>({});
  useEffect(() => {
    let active = true;
    store({});
    if (panel === "Investigation signals" || panel === "Data health" || panel === "Trends") {
      Promise.all(
        rows.map(async (r) => [
          r.machine.id,
          panel === "Investigation signals"
            ? (await Promise.all([investigate(r, range), track(r.machine)])).join(
                "\n\nAction reviews · all dates\n",
              )
            : panel === "Data health"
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
  const [repeated, showRepeated] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    showRepeated([]);
    Promise.all(
      rows.map(async (r) => {
        const history = await readHistory(r.machine);
        if (!history) return r.machine.name + " · Action history unavailable.";
        const count = recurrenceCount(history);
        return count
          ? r.machine.name +
              " · " +
              count +
              " linked recurrences across all dates. Review the action history."
          : "";
      }),
    )
      .then((items) => {
        if (active) showRepeated(items.filter(Boolean));
      })
      .catch(() => {
        if (active) showRepeated(["Action history unavailable."]);
      });
    return () => {
      active = false;
    };
  }, [rows]);
  function selectPanel(next: Decision["panel"]) {
    if (next === "Review plan" && rows.length > 1) weigh(reviewWeights);
    open(next);
  }
  const lines = summary(rows, range, objective);
  const periods = span === "" ? undefined : /^[1-9]\d*$/.test(span) ? Number(span) : NaN;
  const subset = !split && affected && affected.length > 1;
  return (
    <section className="panel decisions" aria-label="Decision review">
      <div className="decision-tabs" role="group" aria-label="Decision tools">
        {(Object.keys(panels) as Decision["panel"][]).map((k) => {
          const Icon = panels[k];
          return (
            <button key={k} aria-pressed={panel === k} onClick={() => selectPanel(k)}>
              <Icon size={16} />
              {k}
            </button>
          );
        })}
      </div>
      {panel === "Review plan" && <PlanView rows={rows} range={range} initial={initial?.reduction} />}
      {panel === "Summary" && (
        <>
          <div className="heading">
            <h2>Management summary</h2>
            <label>
              Investigation objective
              <select
                value={weights ? "blend" : objective}
                onChange={(e) => {
                  if (e.target.value === "blend") weigh({ units: 1, downtime: 1 });
                  else {
                    weigh(undefined);
                    change(e.target.value as Objective);
                  }
                }}
              >
                <option value="blend">Weighted priorities</option>
                {objectives.map((k) => (
                  <option value={k} key={k}>
                    {metrics[k][0]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {weights && blended && (
            <div className="weight-panel">
              <p>Assign relative weights. Zero excludes a measure. {rankingNote}</p>
              <div className="decision-inputs">
                {objectives.map((k) => (
                  <label key={k}>
                    {metrics[k][0]} weight
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={weights[k] ?? ""}
                      placeholder="0"
                      onChange={(e) => {
                        const next = { ...weights };
                        if (!Number(e.target.value)) delete next[k];
                        else next[k] = Number(e.target.value);
                        weigh(next);
                      }}
                    />
                  </label>
                ))}
              </div>
              <div aria-live="polite">
                <strong>{blended.description}</strong>
                <p>{blended.text}</p>
                {blended.ranked.map(({ row, score, label }) => (
                  <div className="score-row" key={row.machine.id}>
                    <meter min={0} max={100} value={score} aria-label={row.machine.name + " priority"} />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="decision-lines">
            {lines.slice(0, 3).map((line, i) => (
              <div key={i}>
                <small>{["Waste", "Reliability", "Watch list"][i]}</small>
                {line}
              </div>
            ))}
          </div>
          <div className="watch-items">
            <strong>Review prompts</strong>
            {rows.map((row) => {
              const count = spikes(row, range).items.length;
              return (
                count > 0 && (
                  <p key={row.machine.id}>
                    <button className="link" onClick={() => selectPanel("Review plan")}>
                      {row.machine.name} · Review {count} hourly waste {count === 1 ? "spike" : "spikes"}
                    </button>
                  </p>
                )
              );
            })}
            {[...watches(rows, range), ...repeated].map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        </>
      )}
      {panel === "Investigation signals" && (
        <>
          <h2>Waste, tags and stop history</h2>
          <p>Compare hours with and without unplanned downtime over the displayed period. {historyNote}</p>
          {rows.map((r) => (
            <div key={r.machine.id} className="decision-record">
              <b>{r.machine.name}</b>
              <div>{info[r.machine.id] ?? "Checking source records…"}</div>
            </div>
          ))}
        </>
      )}
      {panel === "What-if simulator" && (
        <>
          <div className="decision-inputs">
            <label>
              Reduction mode
              <select value={split ? "split" : "same"} onChange={(e) => setSplit(e.target.value === "split")}>
                <option value="same">Shared rate</option>
                <option value="split">By machine</option>
              </select>
            </label>
            {split ? (
              rows.map((r) => (
                <label key={r.machine.id}>
                  {r.machine.name} reduction (%)
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={100}
                    placeholder="Unchanged"
                    value={cuts[r.machine.id]}
                    onChange={(e) => adjust({ ...cuts, [r.machine.id]: e.target.value })}
                  />
                </label>
              ))
            ) : (
              <>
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
              </>
            )}
            <label>
              Goal condition
              <select value={strict ? "below" : "at"} onChange={(e) => limit(e.target.value === "below")}>
                <option value="at">At most</option>
                <option value="below">Strictly below</option>
              </select>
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
                {inputError
                  ? "Enter a valid percentage (0–100, up to two decimals). Specify at least one reduction in split mode. A rate below zero is impossible."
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
