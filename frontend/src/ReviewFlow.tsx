import { useState, useEffect } from "react";
import { readRows, type Row } from "./factory";
import { date, type WindowRange } from "./presentation";
import type { Line } from "./Team";
import { gate, pct119, nextTask, stationState, type Tracked, type Signals } from "./coordination";
import { measured, type Notes, type Check } from "./partnership";

// A shift rolls ahead of the operator's report filter. Keep the original
// filter intact and anchor the predictive history independently to the latest cutoff.
export function useLatestWindow(row: Row, range: WindowRange, line?: Line) {
  const [rolling, set] = useState<{ row: Row; range: WindowRange }>();
  const end = line?.end;
  const aligned = end && Date.parse(end) === Date.parse(range.end);
  useEffect(() => {
    if (!end || aligned) return;
    let active = true;
    const range = { end, start: new Date(Date.parse(end) - 16 * 3600000).toISOString() };
    readRows([row.machine], range, ["rate"])
      .then(([r]) => {
        if (active) set({ row: r, range });
      })
      .catch(() => {
        if (active) set(undefined);
      });
    return () => {
      active = false;
    };
  }, [line, aligned, row.machine.id]);
  return aligned
    ? { row, range }
    : rolling && rolling.range.end === end && rolling.row.machine.id === row.machine.id
      ? rolling
      : undefined;
}

type MapProps = { tasks: Tracked[]; chosen?: string; pick: (id: string) => void };
export function ActionsMap({ tasks, chosen, pick }: MapProps) {
  const current = tasks.find((t) => t.id === chosen);
  const components = [...new Set(tasks.map((t) => t.component || "Intake"))];
  return (
    <section aria-label="Case heat map" className="incident-map">
      <div className="co-pair">
        <strong>Recorded cases · All dates</strong>
        <small>{current ? "Case " + current.id.slice(-7) + " · " + gate(current) : "Select a case"}</small>
      </div>
      <div className="incident-grid">
        {components.map((c) => {
          const group = tasks.filter((t) => (t.component || "Intake") === c);
          const first = nextTask(group)!;
          return (
            <button key={c} data-result={gate(first)} onClick={() => pick(first.id)}>
              <b>
                {c} · {group.length}
              </b>
              <span>
                {gate(first)} · {first.id.slice(-7)}
              </span>
              <span className="incident-dots">
                {group.slice(0, 24).map((t) => (
                  <i key={t.id} data-result={gate(t)} title={t.id.slice(-7) + " · " + gate(t)} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
      {current?.action && (
        <small>
          {current.tag} · {current.component} · {current.action} · {current.step}
        </small>
      )}
    </section>
  );
}
export function stationStatus(n: Notes, i: number) {
  const answer = n.answers[i]?.at(-1);
  const result = stationState(n.readings, i);
  if (answer === "Unable to verify" || result === "Escalate") return "Escalate";
  if (answer === "Completed") return "Awaiting evidence";
  if (answer === "Adjustment required" || answer === "Non-standard") return "Adjustment review";
  if (answer === "Standard" && result === "Not checked") return "Standard checked";
  return result;
}
export function StandardCheck({
  n,
  i,
  edit,
  next,
  task,
}: {
  n: Notes;
  i: number;
  edit: (patch: Partial<Notes>) => void;
  next: () => void;
  task?: Tracked;
}) {
  const previous = n.answers[i] || [],
    last = previous.at(-1);
  const failed = n.readings.filter((r) => r.index === i).at(-1)?.state === "Outside range";
  const [prompt, choices]: [string, Check[]] =
    last === "Non-standard"
      ? ["Does the recorded deviation require adjustment?", ["Adjustment required", "Unable to verify"]]
      : last === "Adjustment required"
        ? ["Has an authorized person documented completion?", ["Completed", "Unable to verify"]]
        : last === "Completed"
          ? ["Awaiting evidence · Check the recorded case for both follow-up reports.", []]
          : last === "Unable to verify"
            ? ["Escalate · Ask the supervisor to verify this sample.", []]
            : last === "Standard" && !failed
              ? ["Standard confirmed for this rehearsal.", []]
              : [
                  "Does the sample meet the line standard?",
                  failed
                    ? ["Non-standard", "Unable to verify"]
                    : ["Standard", "Non-standard", "Unable to verify"],
                ];
  function mark(c: Check) {
    edit({ answers: { ...n.answers, [i]: [...previous, c] } });
  }
  return (
    <section className="guided" aria-label="Standard check">
      <small>Practice · {task ? "Case " + task.id.slice(-7) : "No case selected"} · No case changes</small>
      <b>{prompt}</b>
      <div className="ah-controls">
        {choices.map((c) => (
          <button key={c} onClick={() => mark(c)}>
            {c}
          </button>
        ))}
        {!choices.length && last !== "Unable to verify" && <button onClick={next}>Next station</button>}
        {last && (
          <button onClick={() => edit({ answers: { ...n.answers, [i]: [] } })}>Restart question</button>
        )}
      </div>
    </section>
  );
}
export function OutcomeComparison({
  task,
  summary,
  measured: observed,
  learned,
  reset,
}: {
  task?: Tracked;
  summary: string;
  measured: ReturnType<typeof measured>;
  learned?: number;
  reset: () => void;
}) {
  return (
    <div className="co-box">
      <div className="co-pair">
        <b>Observed recovery · {task ? "Case " + task.id.slice(-7) : "Select a case in Actions"}</b>
        {learned != null && <button onClick={reset}>Use verified history · {pct119(learned)}</button>}
      </div>
      <p>
        {observed
          ? observed.rates.map(pct119).join(" → ") +
            " · " +
            (observed.difference > 0 ? "+" : "") +
            observed.difference.toFixed(2) +
            " pp vs baseline · " +
            observed.status
          : "Waiting for a complete matching baseline and two follow-ups."}
      </p>
      <small>{summary} Historical comparisons do not establish causality.</small>
    </div>
  );
}
export function Timeline({ signals: s }: { signals: Signals }) {
  const rows = s.timeline;
  if (!rows?.length) return <p>State timeline unavailable · check coverage.</p>;
  const labels = { RUN: "Running", PLANNED: "Planned stop", UNPLANNED: "Unplanned stop" };
  return (
    <section className="episode" aria-label="Machine state timeline">
      <h3>State timeline · UTC</h3>
      <div className="episode-bar">
        {rows.map((x) => (
          <i
            key={x.start}
            data-kind={x.state}
            style={{ flexGrow: x.seconds }}
            title={labels[x.state] + " · " + x.seconds + " s"}
          />
        ))}
      </div>
      {rows.map((x) => (
        <div className="co-pair co-rule" key={x.start}>
          <span>
            {date(x.start).slice(11, 16)} – {date(x.end).slice(11, 16)}
          </span>
          <b data-kind={x.state}>{labels[x.state]}</b>
          <small>{x.seconds / 60} min</small>
        </div>
      ))}
    </section>
  );
}
