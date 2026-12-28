import { selected as selectedRate, projectionText } from "./Prediction";
import { Inquiry, type Dialog } from "./Inquiry";
import { type Discussion, DecisionPanel, type DecisionReview } from "./ShiftReview";
import { outcome } from "./outcome";
import { useEffect, useState, useRef } from "react";
import { AudioLines, ScanEye, Wrench, ArrowRight, Radio, RefreshCw, AlertTriangle } from "lucide-react";
import { request } from "./auth";
import { date, fmt } from "./presentation";
import type { Row } from "./factory";
import type { Packet, Pulse } from "./continuity";
import type { Group } from "./arrival";
import "./team.css";

type Exchange = { agent: "Waste" | "Quality" | "Technical"; to: string; text: string };
export type Line = {
  decision: DecisionReview;
  state: "critical" | "warning" | "normal";
  rate: number;
  forecast: number | null;
  remaining: number;
  observed: number[];
  projected: number[];
  start: string;
  end: string;
  finish: string;
  production: number;
  waste: number;
  edition: number;
  exchange: Exchange[];
  quality: {
    counts: Record<string, number> | null;
    matches: { tag: string; report: string; stop: boolean | null }[];
  };
  sources: string[];
  reports: (Packet["reports"][number] & { source: string })[];
  paths: { component: string; channel: string; tag: string }[];
};
export type Team = {
  command: import("./command").Command;
  lines: Record<string, Line | { state: "unknown"; end: string | null }>;
  aligned: boolean;
  priority: string[];
  warning: number;
  critical: number;
};
const pc = (n: number) => n.toFixed(2) + "%";
const clock = (iso: string) => date(iso).slice(11, 16);
export function useTeam(role: string) {
  const check = useRef<() => void>(() => {});
  const initial = useRef<Promise<Team | undefined> | undefined>(undefined);
  const [version, refresh] = useState(0),
    [data, set] = useState<Team>(),
    [error, fail] = useState(false),
    [notice, alert] = useState("");
  useEffect(() => {
    let live = true,
      busy = false,
      last: Team | undefined;
    async function run() {
      if (!live || busy || document.hidden) return;
      busy = true;
      try {
        const next = await request<Team>("/studio/team?" + new URLSearchParams({ role }));
        if (!live) return;
        if (Object.keys(next.lines).length !== 4) throw Error();
        const changed =
          last &&
          Object.entries(next.lines).filter(
            ([id, line]) => JSON.stringify(last?.lines[id]) !== JSON.stringify(line),
          );
        if (changed?.length)
          alert(
            "New evidence on " +
              changed.length +
              " " +
              (changed.length === 1 ? "line" : "lines") +
              ". Check the updated handoff.",
          );
        last = next;
        set(next);
        fail(false);
        return next;
      } catch {
        if (live) {
          set(undefined);
          fail(true);
          alert("");
        }
      } finally {
        busy = false;
      }
    }
    check.current = run;
    initial.current = run();
    const timer = setInterval(run, 30000);
    document.addEventListener("visibilitychange", run);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [role, version]);
  return {
    data,
    error,
    notice,
    initial,
    check: () => check.current(),
    clear: () => alert(""),
    reload: () => {
      alert("");
      set(undefined);
      fail(false);
      refresh((v) => v + 1);
    },
  };
}

export function agentAnswer(l: Line, agent: string) {
  const summary = l.exchange.find((x) => x.agent === agent)?.text || "";
  const counts = l.quality.counts;
  if (agent === "Quality" && counts)
    return (
      "Inspection quantities · " +
      Object.entries(counts)
        .map(([tag, n]) => tag + " × " + fmt(n))
        .join(" · ") +
      ". " +
      summary
    );
  return agent === "Waste" && l.decision.estimate ? projectionText(l) + " " + summary : summary;
}
export function handover(id: string, l: Line): Packet {
  return {
    eq: id,
    snapshot: JSON.stringify(l),
    order: l.decision.candidates.map(({ tag, channel, action }) => ({ tag, channel, action })),
    window: date(l.start) + " – " + date(l.end),
    reports: l.reports,
    leads: [...new Set(l.paths.map((p) => p.tag))],
    answers: l.exchange.map((e) => e.agent + " → " + e.to + " · " + agentAnswer(l, e.agent)),
    edition: l.edition,
    summary: "Three-agent review · " + pc(l.rate) + " waste",
  };
}
export function Outcome({ p }: { p: Pulse }) {
  const [tone, label] = outcome(p);
  return <span className={"tm-outcome " + tone}>{label}</span>;
}
export function Trace({ l }: { l: Line }) {
  const estimate = l.decision.estimate;
  // A calibrated endpoint has no hourly trajectory. Draw a dashed guide to it.
  const points = [...l.observed, ...(estimate ? [estimate.value] : l.projected)],
    floor = Math.min(...points),
    ceiling = Math.max(...points);
  const span = Math.max(0.25, ceiling - floor),
    mid = (ceiling + floor) / 2;
  const x = (i: number) =>
    3 +
    194 *
      (estimate && i === l.observed.length ? 1 : i / Math.max(1, l.observed.length + l.projected.length - 1));
  const y = (n: number) => 21 - (30 * (n - mid)) / span;
  const last = l.observed.length - 1;
  const segment = (a: number, b: number) =>
    points
      .slice(a, b)
      .map((n, i) => x(a + i) + "," + y(n))
      .join(" ");
  return (
    <svg viewBox="0 0 200 42" aria-hidden="true" className="tm-trace">
      <path d="M0 39H200M0 21H200M0 3H200" stroke="currentColor" opacity=".14" strokeDasharray="2 3" />
      <polygon
        points={"3,41 " + segment(0, last + 1) + " " + x(last) + ",41"}
        fill="currentColor"
        opacity=".09"
      />
      <polyline
        points={segment(0, last + 1)}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.3"
        strokeLinejoin="round"
      />
      {l.projected.length > 0 && (
        <polyline
          points={segment(last, points.length)}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray="4 4"
        />
      )}
      <circle cx={x(last)} cy={y(l.rate)} r="3.3" fill="currentColor" />
    </svg>
  );
}
export function TeamBoard({
  team,
  desk,
  rows,
  row,
  discussion,
  role,
  agentDialog,
  ask,
  choose,
  inspect,
  speak,
  groups,
  busy,
}: {
  desk: () => void;
  team: ReturnType<typeof useTeam>;
  rows: Row[];
  row: Row;
  role: string;
  agentDialog: import("react").Ref<Dialog>;
  discussion: import("react").Ref<Discussion>;
  ask: (question: string) => void;
  choose: (r: Row) => void;
  inspect: (packet: Packet) => void;
  speak: (s: string) => void;
  groups: Group[];
  busy: boolean;
}) {
  const { data, notice, error } = team;
  const [active, select] = useState(0);
  const current = data?.lines[row.machine.id];
  const line = current?.state !== "unknown" ? current : undefined;
  useEffect(() => select(0), [row.machine.id]);
  const work = data?.command.lines[row.machine.id];
  const directed = work && ["resume", "escalate", "hold", "verify", "watch"].includes(work.stage);
  const labels = data?.command.leaders
    .map((id) => rows.find((r) => r.machine.id === id)?.machine.name)
    .join(" / ");
  const statuses = groups
    .flatMap((g) => Object.values(g.records || {}).map((p) => ({ name: g.machine.name, p })))
    .filter((x) => x.p.case_status !== "investigating" || outcome(x.p)[0] === "danger");
  const urgent =
    statuses.find((x) => outcome(x.p)[0] === "danger") || statuses.find((x) => x.p.status !== "verified");
  return (
    <section className="team" aria-label="Shift agents">
      <div className="tm-heading">
        <div>
          <small>
            <Radio size={14} /> AGENT COMMAND CENTRE · SYNTHETIC
          </small>
          <h2 aria-live="polite">
            {error
              ? "Briefing unavailable"
              : !data
                ? "Checking the latest reports…"
                : !data.aligned
                  ? "Different coverage · ranking withheld"
                  : labels
                    ? labels + (data.command.leaders.length > 1 ? " need attention" : " needs attention")
                    : "Monitoring all lines"}
          </h2>
          {data && (
            <span className="cc-reason">
              {data.command.reason} · Reviewing {row.machine.name}
            </span>
          )}
        </div>
        <div>
          {data && (
            <span>
              Warning ≥ {data.warning}% · Critical ≥ {data.critical}%
            </span>
          )}
          <button aria-label="Refresh shift agents" onClick={team.reload}>
            <RefreshCw size={15} />
          </button>
        </div>
      </div>
      {data &&
        [...new Set([...data.command.leaders, ...data.priority])]
          .filter((id) => id !== row.machine.id)
          .map((id) => {
            const target = rows.find((r) => r.machine.id === id);
            return (
              target && (
                <button key={id} disabled={busy} onClick={() => choose(target)}>
                  Review priority · {target.machine.name}
                </button>
              )
            );
          })}
      {notice && (
        <button aria-live="polite" onClick={team.clear}>
          {notice} Dismiss
        </button>
      )}
      {line && (
        <>
          <div className="tm-exchange" aria-label="Agent handoffs">
            {line.exchange.map((e, i) => {
              const Icon = [AudioLines, ScanEye, Wrench][i];
              return (
                <button
                  key={e.agent}
                  className={"tm-agent agent" + i}
                  aria-pressed={active === i}
                  onClick={() => select(i)}
                >
                  <span className="tm-ring">
                    <Icon size={23} />
                  </span>
                  <span>
                    <b>{e.agent} Agent</b>
                    <small>
                      To {e.to} <ArrowRight size={13} />
                    </small>
                  </span>
                  <p>{directed && e.agent === "Technical" ? work.step : e.text}</p>
                </button>
              );
            })}
          </div>
        </>
      )}
      {work &&
        (work.tasks.some((t) => t.saved || t.stage === "escalate") ||
          work.alerts.some((a) => a.kind === "overdue")) && (
          <div className="cc-focus">
            <div>
              <b>
                {row.machine.name} · {work.pending} open · {work.awaiting} awaiting checks
              </b>
              <p>
                {work.tasks.find((t) => t.saved)?.component || "Saved work"} ·{" "}
                {work.stage === "escalate" ? "Supervisor review required" : work.step}
              </p>
            </div>
            <button onClick={desk}>Review saved work</button>
          </div>
        )}
      {data && (
        <div className="tm-fleet">
          {rows.map((r) => {
            const l = data.lines[r.machine.id],
              selected = row.machine.id === r.machine.id;
            return (
              <button
                className={"tm-line " + (l?.state || "unknown")}
                disabled={busy}
                key={r.machine.id}
                aria-pressed={selected}
                onClick={() => choose(r)}
              >
                <span>
                  <b>{r.machine.name}</b>
                  <em>{l?.state === "normal" ? "Within band" : l?.state || "unknown"}</em>
                </span>
                {l && l.state !== "unknown" ? (
                  <>
                    <strong>{pc(l.rate)}</strong>
                    <Trace l={l} />
                    <span>
                      {l.remaining ? "By " + clock(l.finish) : "Shift complete"}
                      <b>{l.forecast !== null ? pc(selectedRate(l)!) : l.remaining ? "Pending" : "Actual"}</b>
                    </span>
                  </>
                ) : (
                  <span>Insufficient hourly data</span>
                )}
              </button>
            );
          })}
        </div>
      )}
      {data && (
        <div className="tm-meta">
          <span>{line ? date(line.start) + " – " + date(line.end) : "Select a line with coverage"}</span>
          <span>Shift to date · dashed guide to shift-end estimate</span>
        </div>
      )}
      {data && (
        <Inquiry
          control={agentDialog}
          team={data}
          id={row.machine.id}
          role={role}
          name={(id) => rows.find((r) => r.machine.id === id)?.machine.name || id}
          choose={(id) => {
            const target = rows.find((r) => r.machine.id === id);
            if (target) choose(target);
          }}
          disabled={busy}
          resume={desk}
          handoff={
            line
              ? (notes) => {
                  const packet = handover(row.machine.id, line);
                  inspect({ ...packet, answers: [...packet.answers, ...notes] });
                }
              : undefined
          }
        />
      )}
      {urgent && (
        <div className="tm-flag">
          <AlertTriangle size={15} />
          {urgent.name} · {urgent.p.tag}
          <Outcome p={urgent.p} />
          {urgent.p.recovery && <span>{urgent.p.recovery}</span>}
        </div>
      )}
      {line && (
        <>
          <DecisionPanel
            key={JSON.stringify([row.machine.id, line])}
            line={line}
            discussion={discussion}
            name={row.machine.name}
            ask={ask}
            busy={busy}
            handoff={(notes) => {
              const packet = handover(row.machine.id, line);
              inspect({ ...packet, answers: [...packet.answers, ...notes] });
            }}
          />
          <div className="tm-detail">
            <div>
              {active === 0 ? (
                <>
                  <b>
                    {fmt(line.waste)} wasted / {fmt(line.production)} produced
                  </b>
                  <p>
                    Projection uses the last three hours of production and waste. Training bands are separate
                    from case limits.
                  </p>
                </>
              ) : active === 1 ? (
                <>
                  <b>
                    {line.quality.counts
                      ? Object.entries(line.quality.counts)
                          .map(([tag, n]) => tag + " × " + fmt(n))
                          .join(" · ")
                      : "Coverage gap"}
                  </b>
                  <p>
                    Independent inspection counts · {line.quality.matches.length} matching tag-hours. Counts
                    are not unique waste units.
                  </p>
                </>
              ) : (
                <>
                  <b>{line.paths.length ? "First mapped checks" : "No matched check"}</b>
                  <p>
                    {line.paths
                      .map((p) => p.tag + " / Ch " + p.channel + " · " + p.component)
                      .join("  •  ") || "Request a manual review."}
                  </p>
                </>
              )}
            </div>
            <div>
              <button
                disabled={busy}
                onClick={() =>
                  speak(directed && active === 2 ? work.step : agentAnswer(line, line.exchange[active].agent))
                }
              >
                Read aloud
              </button>
              <button
                className="tm-start"
                disabled={busy || !line.paths.length}
                onClick={() => inspect(handover(row.machine.id, line))}
              >
                Inspect {row.machine.name} <ArrowRight size={15} />
              </button>
            </div>
          </div>
          <details>
            <summary>Trace the handoff · {line.reports.length} hourly reports</summary>
            {line.reports.map((r) => (
              <p key={r.id}>
                {clock(r.at)} UTC · {r.id} · {r.source} ·{" "}
                {line.quality.matches
                  .filter((m) => m.report === r.id)
                  .map((m) => m.tag + (m.stop ? " + stop" : ""))
                  .join(", ") || "No confirmed match"}
              </p>
            ))}
            <p>Inspection and state sources · {line.sources.join(", ") || "Unknown"}</p>
          </details>
        </>
      )}
    </section>
  );
}
