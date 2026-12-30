import { useEffect, useState } from "react";
import { gate, pct119, type Tracked } from "./coordination";
import { request } from "./auth";
import { ActionsMap } from "./ReviewFlow";
import type { Team } from "./Team";

export function Verdict({ task }: { task: Tracked }) {
  const f = task.followup,
    verdict = gate(task);
  return (
    <div className="co-verdict" data-result={verdict}>
      <div className="co-pair">
        <strong role="status">{verdict}</strong>
        <small>
          {task.tag || "Unclassified"} · {task.component || "Inspection"} · {task.action || "Pending"}
        </small>
      </div>
      <p>
        {verdict === "Reinvestigate"
          ? "Forge · Reopen the evidence review with a supervisor. Check the next supported cause."
          : verdict === "Awaiting evidence"
            ? "Sentinel · Wait for two complete, comparable reports with inspection evidence."
            : verdict === "Review pending"
              ? "Review the latest case evidence before proceeding."
              : task.step}
      </p>
      {f && (
        <div className="co-three">
          {["Before", "After 1 h", "After 2 h"].map((title, i) => (
            <div key={title}>
              <small>{title}</small>
              <b>{pct119(f.rates[i] ?? null)}</b>
              <small>Defect count · {f.quality[i] ?? "Pending"}</small>
              <small>{f.reports[i] ? "Report " + f.reports[i].slice(-7) : "Awaiting source"}</small>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
type Replay = { frame: number; story: string; case: { id: string } | null; team: Team };
function ReplayPanel() {
  const [story, choose] = useState("recovery"),
    [cursor, advance] = useState(0),
    [data, set] = useState<Replay>(),
    [failed, fail] = useState(false),
    [retry, reload] = useState(0);
  const ready = data?.story === story && data.frame === cursor;
  const task = ready
    ? data.team.command.lines["DEMO-03"].tasks.find((t) => t.id === data.case?.id)
    : undefined;
  useEffect(() => {
    if (!cursor) return;
    let active = true;
    fail(false);
    request<Replay>("/studio/factory?" + new URLSearchParams({ story, frame: String(cursor) }))
      .then((r) => {
        if (!active) return;
        if (
          r.story !== story ||
          r.frame !== cursor ||
          !r.case?.id ||
          !r.team.command.lines["DEMO-03"].tasks.some((t) => t.id === r.case?.id)
        )
          throw Error();
        set(r);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [cursor, story, retry]);
  useEffect(() => {
    if (!ready || cursor < 4 || cursor >= 6 || failed) return;
    const tick = setInterval(() => {
      if (!document.hidden) advance(cursor + 1);
    }, 1800);
    return () => clearInterval(tick);
  }, [cursor, ready, failed]);
  function reset() {
    set(undefined);
    advance(0);
    fail(false);
  }
  return (
    <section className="co-box" aria-label="Verification rehearsal">
      <div className="ah-kicker">Isolated rehearsal · Line 3 · D-A</div>
      <h3>Test a corrective action</h3>
      <p>Replay sample reports without touching shared cases or the selected line’s values.</p>
      <div className="co-pair">
        <select
          aria-label="Outcome scenario"
          value={story}
          onChange={(e) => {
            reset();
            choose(e.target.value);
          }}
        >
          <option value="recovery">Improvement</option>
          <option value="failure">No improvement</option>
          <option value="recurrence">Defect returns</option>
        </select>
        {!cursor ? (
          <button className="ah-primary" onClick={() => advance(4)}>
            Simulate recorded action
          </button>
        ) : (
          <button onClick={reset}>Reset rehearsal</button>
        )}
      </div>
      {failed ? (
        <p role="alert">
          Report unavailable. Review paused.{" "}
          <button onClick={() => reload((n) => n + 1)}>Retry report</button>
        </p>
      ) : !!cursor && !ready ? (
        <p role="status">Checking report evidence…</p>
      ) : (
        task && (
          <>
            <Verdict task={task} />
            {cursor === 6 && gate(task) === "Independent review required" && (
              <button onClick={() => advance(7)}>Simulate reviewer approval</button>
            )}
            {cursor === 7 && story === "recurrence" && (
              <button onClick={() => advance(9)}>Replay recurrence</button>
            )}
          </>
        )
      )}
    </section>
  );
}
export function Verification({
  chosen,
  pick,
  task: action,
  tasks,
  open,
  refresh,
}: {
  tasks: Tracked[];
  chosen: string;
  pick: (id: string) => void;
  task?: Tracked;
  open: (id: string) => void;
  refresh: () => void;
}) {
  return (
    <div className="co-split">
      <section className="co-box" aria-label="Recorded actions">
        <div className="co-pair">
          <span className="ah-kicker">Case evidence · All dates</span>
          <button onClick={refresh}>Refresh evidence</button>
        </div>
        <h3>Corrective actions</h3>
        <p>
          Checks refresh every 30 seconds while this page is visible. An in-range reading alone cannot verify
          improvement.
        </p>
        <ActionsMap tasks={tasks} chosen={action?.id} pick={pick} />
        {chosen && <button onClick={() => pick("")}>Return to automatic priority</button>}
        {action ? (
          <>
            <select aria-label="Review case" value={chosen || ""} onChange={(e) => pick(e.target.value)}>
              {!chosen && <option value="">Automatic priority · {action.id.slice(-7)}</option>}
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.id.slice(-7)} · {gate(t)} · {t.tag || t.start?.slice(0, 16) || "Intake"}
                </option>
              ))}
            </select>
            <Verdict task={action} />
            <button onClick={() => open(action.id)}>Open recorded case</button>
          </>
        ) : (
          <p>
            {chosen
              ? "Selected case unavailable. Choose another visible case."
              : "No recorded cases in scope."}
          </p>
        )}
      </section>
      <ReplayPanel />
    </div>
  );
}
