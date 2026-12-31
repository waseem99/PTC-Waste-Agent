import { useEffect, useState } from "react";
import type { Equipment } from "./main";
import { request } from "./auth";
import { fmt, date } from "./presentation";
import { labels, type Tool } from "./shift";
import type { Session } from "./operatorModel";
import { message, type Pulse } from "./continuity";
import { explain } from "./advice";
import "./activity.css";

const next = {
  ...labels,
  escalate: "Refer exceptions for supervisor review",
  recurrence: "Review repeat cases before opening new work",
};
type Match = { at: string; tag: string; report: string; stopped: boolean };
type Line = {
  decision?: import("./ShiftReview").DecisionReview | null;
  end: string | null;
  current: { rate: number; production: number; waste: number } | null;
  previous: { rate: number } | null;
  order: Tool[];
  gaps: string[];
  next: keyof typeof next;
  edition: number;
  flags: number;
  open: number;
  recurring: number;
  pending: Record<string, number>;
  review_stages?: Record<string, number>;
  leaders: string[];
  matches: Match[];
  sources: string[];
  reports: { id: string; source: string }[];
  stops: number | null;
  watch: Record<string, number>;
  periods: number;
  rising: boolean;
};
type ActivityData = {
  lines: Record<string, Line>;
  common: { lines: string[]; at: string; tag: string }[] | null;
  history: { line: string; version: number; at: string; current: boolean; brief: Line }[];
};
const describe = (v: Line) => next[v.next] ?? "Check underlying evidence";
const rate = (v: Line) =>
  v.previous && v.current
    ? fmt(v.previous.rate, true) + " → " + fmt(v.current.rate, true)
    : "Comparison unavailable";
const title = (v: Line) =>
  v.flags
    ? "Review required"
    : v.gaps.length
      ? "Evidence gap"
      : v.rising
        ? "Rate increased"
        : v.recurring
          ? "Recurring"
          : "Monitoring";
export function Activity({
  items,
  role,
  selected,
  inspect,
  follow,
}: {
  items: Equipment[];
  role: string;
  selected: string;
  inspect: (id: string) => void;
  follow: () => void;
}) {
  const [data, set] = useState<ActivityData>();
  const [error, fail] = useState(false);
  const [seq, refresh] = useState(0);
  const [chosen, choose] = useState(selected);
  useEffect(() => {
    let live = true,
      busy = false;
    const run = async () => {
      if (!live || busy || document.hidden) return;
      busy = true;
      try {
        const d = await request<ActivityData>("/studio/activity?" + new URLSearchParams({ role }));
        if (items.length !== 4 || items.some((m) => !Object.hasOwn(d.lines, m.id))) throw Error();
        if (live) {
          set(d);
          fail(false);
        }
      } catch {
        if (live) {
          fail(true);
          set(undefined);
        }
      } finally {
        busy = false;
      }
    };
    run();
    const t = setInterval(run, 60000);
    document.addEventListener("visibilitychange", run);
    return () => {
      live = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", run);
    };
  }, [seq, items, role]);
  const name = (id: string) => items.find((m) => m.id === id)?.name ?? "Unknown line";
  const line = data?.lines[chosen];
  return (
    <section className="ops" aria-label="Agent activity">
      <div className="ops-head">
        <div>
          <small>SUPERVISION · SYNTHETIC</small>
          <h3>Agent activity</h3>
        </div>
        <button
          onClick={() => {
            set(undefined);
            fail(false);
            refresh((n) => n + 1);
          }}
        >
          Reassess
        </button>
      </div>
      <p>Latest available reports per line · open work across dates · updates every minute in this view</p>
      {error ? (
        <p role="alert">Review unavailable. Check source access before deciding.</p>
      ) : !data || !line ? (
        <p role="status">Reconciling shift evidence…</p>
      ) : (
        <>
          <div className="ops-lines">
            {items.map((m) => {
              const v = data.lines[m.id];
              return (
                <button key={m.id} aria-pressed={m.id === chosen} onClick={() => choose(m.id)}>
                  <b>{m.name}</b>
                  <span className={v.flags || v.gaps.length || v.rising ? "warn" : ""}>{title(v)}</span>
                  <strong>{rate(v)}</strong>
                  <small>
                    {v.open} open · {v.flags} exceptions
                  </small>
                </button>
              );
            })}
          </div>
          <div className="ops-grid">
            <section>
              <small>
                INVESTIGATION · {name(chosen)} · EDITION {line.edition}
              </small>
              <h3>{describe(line)}</h3>
              <p>{line.end ? "Two 8h periods ending " + date(line.end) : "No complete comparison"}</p>
              {line.gaps.length > 0 ? (
                <p className="warn">Resolve {line.gaps.join(", ")} before drawing conclusions.</p>
              ) : (
                <p>
                  {line.leaders.join(" / ") || "No leading tag"} · {line.stops ?? "—"} distinct stops ·{" "}
                  {line.matches.length} matching tag and inspection signals
                </p>
              )}
              <ol>
                {line.order.map((k) => (
                  <li key={k}>{labels[k]}</li>
                ))}
              </ol>
              <div className="st-actions">
                <button onClick={() => inspect(chosen)}>Inspect selected dashboard period</button>
                <button onClick={follow}>Review open work</button>
              </div>
              <details>
                <summary>Why this check?</summary>
                <p>
                  Review failed checks first, then missing evidence and recurrence. Matching inspections and
                  coincident stops are investigation leads only.
                </p>
                {line.matches.map((m) => (
                  <p key={m.at + m.tag}>
                    {date(m.at)} · {m.tag} · {m.stopped ? "Stop in same hour" : "No overlapping stop"} ·{" "}
                    {m.report}
                  </p>
                ))}
                {line.reports.map((r) => (
                  <small key={r.id}>
                    {r.id} · {r.source}
                  </small>
                ))}
                {line.sources.map((r) => (
                  <small key={r}>{r}</small>
                ))}
              </details>
            </section>
            <section>
              <small>CROSS-LINE REVIEW</small>
              <h3>Shared signals</h3>
              {data.common === null ? (
                <p>
                  Comparison withheld until all four lines have aligned waste, quality, state and mapping
                  evidence.
                </p>
              ) : data.common.length === 0 ? (
                <p>No matching tag was observed across lines in the same elevated hour.</p>
              ) : (
                <>
                  <p>Check for a shared event. A timing match cannot confirm a common cause.</p>
                  {data.common.map((m) => (
                    <p key={m.at + m.tag}>
                      <strong>
                        {m.tag} · {m.lines.map(name).join(" / ")}
                      </strong>
                      <small>{date(m.at)}</small>
                    </p>
                  ))}
                </>
              )}
              <hr />
              <small>FOLLOW-UP · {name(chosen)}</small>
              <h3>{line.periods} consecutive periods</h3>
              <p>
                {line.watch.sustained ?? 0} sustained · {line.watch.failed ?? 0} failed ·{" "}
                {line.watch.waiting ?? 0} waiting
              </p>
              <small>Advisory only. A reviewer still verifies the case.</small>
              {line.review_stages && (
                <p>
                  {line.review_stages.verified || 0} independently verified · {line.review_stages.verify || 0}{" "}
                  awaiting verification · {line.review_stages.escalate || 0} requiring escalation
                </p>
              )}
              <p>{line.recurring} recurring open cases</p>
              {Object.entries(line.pending).map(([k, n]) => (
                <div className="ops-row" key={k}>
                  <span>{k.replaceAll("_", " ")}</span>
                  <b>{n}</b>
                </div>
              ))}
            </section>
          </div>
          {role !== "operator" && (
            <section className="ops-log">
              <small>SAVED SHIFT HANDOVERS</small>
              <h3>Background assessments</h3>
              {!data.history.length ? (
                <p>No saved assessments. The scheduled monitor is optional.</p>
              ) : (
                data.history.map((h) => (
                  <details key={h.line + h.version}>
                    <summary>
                      {name(h.line)} · {date(h.at)} · {describe(h.brief)}
                    </summary>
                    <p>
                      {h.current ? "Matches current evidence" : "Historical evidence · reassess before use"} ·{" "}
                      {rate(h.brief)} · {h.brief.open} open · {h.brief.flags} exceptions
                    </p>
                    {h.brief.decision && (
                      <p>
                        Shift investigation ·{" "}
                        {h.brief.decision.triggers.join(" / ").replaceAll("_", " ") || "monitoring"} ·{" "}
                        {h.brief.decision.step}
                      </p>
                    )}
                    <small>
                      Report cutoff {h.brief.end ? date(h.brief.end) : "unavailable"} · revision {h.version}
                    </small>
                  </details>
                ))
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}

export function BranchTree({ s, p }: { s: Session; p: Pulse }) {
  if (!s.pinned || !s.advice) return null;
  const a = s.advice;
  const option = a.otherwise && s.pinned.actions[a.otherwise];
  const ready = a.step === "check" && p.case_status === "investigating" && s.version === p.version;
  const active = s.queue[s.index];
  if (!active || !s.pinned.actions[active.id]) return null;
  const failed = p.status === "reassess";
  const alternate = failed && s.queue.slice(s.index + 1).find((q) => !a.comparisons[q.id]?.review_library);
  return (
    <section className="ops-tree" aria-label="Investigation branches">
      <small>DECISION TREE · STEP {s.version}</small>
      <b>
        {s.scope.tag} → {s.pinned.actions[active.id].component}
      </b>
      {ready ? (
        <div className="ops-fork">
          <div>
            <b>Supported</b>Save the reference for human review.
          </div>
          <div>
            <b>Ruled out</b>
            {option
              ? "Check " + option.component + " after recording the exclusion."
              : "Refer the unresolved case."}
          </div>
          <div>
            <b>Uncertain</b>Pause and request another observation.
          </div>
        </div>
      ) : (
        <div className="ops-hold">
          {a.step === "review_library" ? explain(s, p) : message(p)}
          {alternate && (
            <p>
              For independent reassessment, compare {s.pinned.actions[alternate.id].component} ·{" "}
              {alternate.id}. No new action has been recorded.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
