import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  ArrowRightLeft,
  AudioLines,
  CheckCircle2,
  Database,
  History,
  Pause,
  Play,
  RotateCcw,
  ScanEye,
  SkipForward,
  Wrench,
  X,
} from "lucide-react";
import { request } from "./auth";
import { date, fmt } from "./presentation";
import type { Row } from "./factory";
import "./shift-lab.css";

type Turn = { line: string; source: string; question: string; response: string };
type Action = {
  action: string;
  component: string;
  hypothesis: string;
  verified: number;
  failed: number;
  repeated: number;
  pending: number;
  flag: boolean;
  examples: { id: string; at: string; outcome: string }[];
};
export type Cohort = {
  tag: string;
  channel: string;
  sku: string;
  edition: number;
  current: boolean;
  review: boolean;
  leaders: string[];
  actions: Action[];
};
type Frame = {
  hour: number;
  at: number;
  state: string;
  rate: number | null;
  forecast: number | null;
  production: number | null;
  waste: number | null;
  counts: Record<string, number> | null;
  action: boolean;
  exchange: string[];
};
type Feed = {
  enabled: boolean;
  accepted: number;
  next_hour: number | null;
  complete: boolean;
  issues: string[];
  feeds: { kind: string; lines: number; rows: number; aligned: boolean; cutoff: string | null }[];
  journal: {
    at: string;
    hour: number;
    interval: number;
    status: string;
    attempts: Record<string, number>;
    sources: Record<string, string>;
    story: string;
  }[];
};
const stories = [
  ["spike", "Waste spike"],
  ["defect", "Conflicting defects"],
  ["recovery", "Successful response"],
  ["failure", "Failed response"],
  ["gap", "Delayed report"],
  ["recurrence", "Recurring defect"],
];
const roles = ["Waste", "Quality", "Technical"];
const icons = [AudioLines, ScanEye, Wrench];
const statuses: Record<string, string> = {
  challenge: "Resolve disagreement",
  monitor: "Monitoring",
  investigate: "Investigating",
  missing: "Waiting for data",
  waiting: "Verifying",
  review: "Independent review",
  recurrence: "Repeat detected",
  escalate: "Escalation needed",
};
const sections = ["Simulation", "Prior cases", "Conversation", "Imports"] as const;
type Section = (typeof sections)[number];

function useRead<T>(path: string, poll = false) {
  const [value, put] = useState<{ path: string; data?: T; error?: boolean }>();
  const [tick, reload] = useState(0);
  useEffect(() => {
    let live = true,
      running = false;
    async function read() {
      if (running || document.hidden) return;
      running = true;
      try {
        const data = await request<T>(path);
        if (live) put({ path, data });
      } catch {
        if (live) put({ path, error: true });
      } finally {
        running = false;
      }
    }
    read();
    const timer = poll ? window.setInterval(read, 30000) : undefined;
    document.addEventListener("visibilitychange", read);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", read);
    };
  }, [path, tick, poll]);
  return {
    ...(value?.path === path ? value : {}),
    refresh: () => {
      put(undefined);
      reload((v) => v + 1);
    },
  };
}

function Simulation({ equipment, role }: { equipment: string; role: string }) {
  const [story, pick] = useState("spike"),
    [response, select] = useState("scripted"),
    [step, jump] = useState(0),
    [playing, play] = useState(false),
    [speed, pace] = useState(4);
  const { data, error, refresh } = useRead<{ frames: Frame[] }>(
    "/studio/practice?" + new URLSearchParams({ equipment_id: equipment, story, response, role }),
  );
  const frame = data?.frames[step];
  useEffect(() => {
    if (!playing || !frame) return;
    if (step >= 7) {
      play(false);
      return;
    }
    const t = window.setTimeout(() => jump((s) => Math.min(s + 1, 7)), speed * 1000);
    return () => clearTimeout(t);
  }, [frame, playing, step, speed]);
  function move(i: number) {
    play(false);
    jump(i);
  }
  function change(v: string) {
    move(0);
    pick(v);
    select("scripted");
  }
  return (
    <section aria-label="Shift simulation">
      <div className="sl-intro">
        <div>
          <small>EIGHT-HOUR REHEARSAL</small>
          <h2>Run a shift</h2>
        </div>
        <span>Isolated simulation · no case or report changes</span>
      </div>
      <div className="sl-stories">
        {stories.map(([id, title]) => (
          <button key={id} aria-pressed={story === id} onClick={() => change(id)}>
            {title}
          </button>
        ))}
      </div>
      {error ? (
        <button onClick={refresh}>Retry simulation</button>
      ) : !frame ? (
        <p role="status">Preparing hourly reports…</p>
      ) : (
        <>
          <div className="sl-scene">
            <div>
              <div className="sl-current">
                <span>Shift waste · {frame.at}:00 UTC</span>
                <b data-state={frame.state}>{statuses[frame.state]}</b>
              </div>
              <strong className="sl-rate">{frame.rate === null ? "Pending" : fmt(frame.rate, true)}</strong>
              <span>
                Projected at 18:00 · {frame.forecast === null ? "Unavailable" : fmt(frame.forecast, true)}
              </span>
              <div className="sl-bars" role="group" aria-label="Hourly playback">
                {data!.frames.map((f, i) => (
                  <button
                    key={i}
                    aria-pressed={step === i}
                    aria-label={"Hour " + (i + 1)}
                    onClick={() => move(i)}
                  >
                    <span className={i > step ? "future" : f.rate === null ? "absent" : ""}>
                      <i
                        style={{ height: i > step || f.rate === null ? 0 : Math.min(f.rate * 10, 100) + "%" }}
                      />
                    </span>
                    {f.at}:00
                  </button>
                ))}
              </div>
              <div className="sl-controls">
                <button aria-label="Restart shift" onClick={() => move(0)}>
                  <RotateCcw size={15} />
                </button>
                <button
                  className="sl-primary"
                  onClick={() => {
                    if (step === 7) jump(0);
                    play(!playing);
                  }}
                >
                  {playing ? <Pause size={15} /> : <Play size={15} />}
                  {playing ? "Pause" : step === 7 ? "Replay" : "Play"}
                </button>
                <button disabled={step === 7} aria-label="Next hour" onClick={() => move(step + 1)}>
                  <SkipForward size={15} />
                </button>
                <select
                  aria-label="Playback speed"
                  value={speed}
                  onChange={(e) => pace(Number(e.target.value))}
                >
                  {[1, 4, 10].map((n) => (
                    <option value={n} key={n}>
                      {n}s / hour
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="sl-exchange" aria-live="polite" key={step}>
              {roles.map((name, i) => {
                const Icon = icons[i];
                return (
                  <article key={name}>
                    <Icon size={19} />
                    <div>
                      <b>{name} Agent</b>
                      <p>{frame.exchange[i]}</p>
                      {i === 1 && frame.counts && (
                        <small>
                          Shift inspections ·{" "}
                          {Object.entries(frame.counts)
                            .map(([tag, n]) => tag + " × " + n)
                            .join(" · ")}
                        </small>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
          <div className="sl-foot">
            <label>
              Response after hour 4
              <select
                value={response}
                onChange={(e) => {
                  select(e.target.value);
                  move(Math.min(step, 3));
                }}
              >
                <option value="scripted">Follow the scenario</option>
                <option value="observe">Monitor only</option>
                <option value="effective">Simulate improvement</option>
                <option value="ineffective">Simulate no improvement</option>
              </select>
            </label>
            <span>
              {frame.action
                ? "Simulated intervention · awaiting human decision"
                : step < 4
                  ? "Select a response to compare outcomes."
                  : "Monitoring without intervention"}
            </span>
          </div>
          <details>
            <summary>Review elapsed hours · {step + 1} of 8</summary>
            {data!.frames.slice(0, step + 1).map((f) => (
              <p key={f.at}>
                {f.at}:00 UTC · {fmt(f.waste)} waste / {fmt(f.production)} produced · {statuses[f.state]}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}

function Imports({ role }: { role: string }) {
  const { data: d, error, refresh } = useRead<Feed>("/studio/imports?" + new URLSearchParams({ role }), true);
  return (
    <section aria-label="Import monitoring">
      <div className="sl-intro">
        <div>
          <small>LOCAL TRAINING · EVERY 30 SECONDS</small>
          <h2>Report intake</h2>
        </div>
        <button onClick={refresh}>Refresh imports</button>
      </div>
      {error ? (
        <p role="alert">Import evidence unavailable. Check the local training profile.</p>
      ) : !d ? (
        <p>Checking receipts…</p>
      ) : (
        <>
          <div className="sl-note">
            <Database size={17} /> {d.enabled ? "Local retrieval enabled" : "Local retrieval disabled"} ·{" "}
            {d.accepted} batches accepted ·{" "}
            {d.complete
              ? "Fixture complete"
              : d.next_hour === null
                ? "Schedule on hold"
                : "Next fixture hour " + d.next_hour}
          </div>
          {!!d.issues.length && (
            <p role="alert">Check before resuming · {d.issues.join(", ").replaceAll("_", " ")}</p>
          )}
          <div className="sl-feeds">
            {d.feeds.map((f) => (
              <article key={f.kind}>
                <b>
                  {f.kind} · {f.aligned ? "Aligned" : "Check coverage"}
                </b>
                <h2>{fmt(f.rows)} rows</h2>
                <p>
                  {f.lines} lines · {date(f.cutoff)}
                </p>
              </article>
            ))}
          </div>
          <h3>Download attempts</h3>
          {d.journal.length === 0 ? (
            <p>No scheduled downloads recorded. The local scheduler runs separately.</p>
          ) : (
            d.journal.map((j, i) => (
              <details key={j.at + i} open={i === 0}>
                <summary>
                  Hour {j.hour} · {j.status.replaceAll("_", " ")} · {date(j.at)}
                </summary>
                <p>
                  {j.story} · every {j.interval}s
                </p>
                {Object.entries(j.sources).map(([kind, source]) => (
                  <p key={kind}>
                    {source} → {kind} · {j.attempts[kind] ?? 0} attempts
                  </p>
                ))}
                {j.status === "download_unavailable" && (
                  <p>
                    Retry the same schedule after restoring the source. The last complete batch is retained.
                  </p>
                )}
              </details>
            ))
          )}
        </>
      )}
    </section>
  );
}

function Learning({ groups, open }: { groups: Cohort[]; open: (id: string) => void }) {
  const [filter, choose] = useState("");
  const tags = [...new Set(groups.map((g) => g.tag))];
  return (
    <section aria-label="Outcome learning">
      <div className="sl-intro">
        <div>
          <small>REVIEWED EVIDENCE</small>
          <h2>Comparable interventions</h2>
        </div>
        <select aria-label="Prior defect" value={filter} onChange={(e) => choose(e.target.value)}>
          <option value="">All defects</option>
          {tags.map((tag) => (
            <option key={tag}>{tag}</option>
          ))}
        </select>
      </div>
      <p>
        Ranked by verified improvements, then fewer failed checks. Recurrence or two failures trigger a
        procedure review. Changes require separate approval.
      </p>
      {!groups.length && (
        <div className="sl-note">
          No comparable interventions yet. Run a simulation to explore outcomes without adding case history.
        </div>
      )}
      {groups
        .filter((g) => !filter || filter === g.tag)
        .map((g) => (
          <article className="sl-cohort" key={JSON.stringify([g.edition, g.sku, g.channel, g.tag])}>
            <h3>
              {g.tag} · Channel {g.channel} · {g.sku} · Edition {g.edition}
            </h3>
            <b>
              {!g.current
                ? "Historical edition only"
                : g.leaders.length > 1
                  ? "Tied evidence · " + g.leaders.join(" / ")
                  : g.leaders.length
                    ? "Best supported · " + g.leaders[0]
                    : "No verified preference"}
            </b>
            {g.review && <p role="alert">Repeated or unsuccessful interventions need human review.</p>}
            {g.actions.map((a) => (
              <details key={a.action}>
                <summary>
                  {a.action} · {a.component} · {a.verified} verified · {a.failed} failed · {a.repeated}{" "}
                  recurring · {a.pending} inconclusive
                </summary>
                <p>
                  {a.hypothesis} · {a.flag ? "Refer for review" : "Historical association only"}
                </p>
                {a.examples.map((e) => (
                  <button key={e.id} onClick={() => open(e.id)}>
                    {date(e.at.endsWith("Z") ? e.at : e.at + "Z")} · {e.outcome} <ArrowRight size={14} />
                  </button>
                ))}
              </details>
            ))}
          </article>
        ))}
    </section>
  );
}

export function ShiftLab({
  start,
  rows,
  id,
  role,
  turns,
  close,
  open,
}: {
  start: Section;
  rows: Row[];
  id: string;
  role: string;
  turns: Turn[];
  close: () => void;
  open: (eq: string, cid: string) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [tab, show] = useState<Section>(start),
    [eq, choose] = useState(id);
  const { data, error, refresh } = useRead<{
    learning: Cohort[];
    runs: Record<string, import("./operatorModel").Session>;
  }>("/studio?" + new URLSearchParams({ equipment_id: eq, role }));
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const name = rows.find((r) => r.machine.id === eq)?.machine.name;
  const visible = turns.filter((t) => t.line === name);
  return (
    <dialog
      className="sl-dialog"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-label="Operator tools"
    >
      <header>
        <b>
          <Activity size={18} />
          Operator tools
        </b>
        <button aria-label="Close operator tools" onClick={close}>
          <X size={17} />
        </button>
      </header>
      <nav aria-label="Operator tools">
        {sections
          .filter((s) => s !== "Imports" || role !== "operator")
          .map((s) => (
            <button aria-pressed={tab === s} key={s} onClick={() => show(s)}>
              {s}
            </button>
          ))}
        {tab !== "Imports" && (
          <select aria-label="Tool machine" value={eq} onChange={(e) => choose(e.target.value)}>
            {rows.map((r) => (
              <option value={r.machine.id} key={r.machine.id}>
                {r.machine.name}
              </option>
            ))}
          </select>
        )}
      </nav>
      <div className="sl-body" key={tab + eq}>
        {tab === "Simulation" ? (
          <Simulation equipment={eq} role={role} />
        ) : tab === "Imports" && role !== "operator" ? (
          <Imports role={role} />
        ) : error ? (
          <button onClick={refresh}>Retry case evidence</button>
        ) : !data ? (
          <p>Reading case evidence…</p>
        ) : tab === "Prior cases" ? (
          <Learning
            groups={data.learning}
            open={(cid) => {
              close();
              open(eq, cid);
            }}
          />
        ) : (
          <section>
            <h2>Conversation · {name}</h2>
            <p>Current session · up to 30 exchanges across all lines</p>
            {visible.length === 0 && <p>No questions recorded for this line.</p>}
            {visible.map((t, i) => (
              <article key={i} className="sl-turn">
                <b>{t.question}</b>
                <p>{t.response}</p>
                <small>{t.source}</small>
              </article>
            ))}
            <h3>Saved investigations</h3>
            {!Object.keys(data.runs).length && <p>No visible saved investigations.</p>}
            {Object.values(data.runs).map((r) => (
              <details key={r.case_id}>
                <summary>
                  {r.scope.tag} · Channel {r.scope.channel} · {r.phase} · {r.trail.length} steps
                </summary>
                {r.trail.map((t, i) => (
                  <p key={i}>
                    {date(t.time.replace(" ", "T") + "Z")} · {t.operation} · {t.component || t.action}
                  </p>
                ))}
              </details>
            ))}
          </section>
        )}
      </div>
    </dialog>
  );
}

export function AgentBar({
  children,
  state,
  role,
  onOpen,
}: {
  children: import("react").ReactNode;
  state: string;
  role: string;
  onOpen: (s: Section) => void;
}) {
  return (
    <div className="sl-nav">
      <span role="status">
        <span className="sl-orbits" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        {state}
      </span>
      {children}
      <button onClick={() => onOpen("Simulation")}>
        <Play size={14} />
        Shift lab
      </button>
      <button onClick={() => onOpen("Prior cases")}>
        <CheckCircle2 size={14} />
        Prior cases
      </button>
      <button onClick={() => onOpen("Conversation")}>
        <History size={14} />
        Session history
      </button>
      {role !== "operator" && (
        <button onClick={() => onOpen("Imports")}>
          <ArrowRightLeft size={14} />
          Imports
        </button>
      )}
    </div>
  );
}
export type { Section };
