import { Inquiry, type Dialog } from "./Inquiry";
import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowRight,
  AudioLines,
  CheckCircle2,
  Pause,
  Play,
  RotateCcw,
  ScanEye,
  SkipForward,
  Wrench,
  X,
} from "lucide-react";
import { request } from "./auth";
import { date } from "./presentation";
import { Trace, agentAnswer, type Team } from "./Team";
import { decisionQuery } from "./shiftQuery";
import { explainDecision } from "./ShiftReview";
import { describe, requestTopic, type Task } from "./command";
import type { Row } from "./factory";
import "./factory-demo.css";
import { selected } from "./Prediction";
import { OpenShift } from "./OpenShift";

const stories = {
  recovery: "Successful response",
  failure: "Failed response",
  recurrence: "Returning defect",
  watch: "Continuous day",
};
type Story = keyof typeof stories;
const focus = "DEMO-03";
type Hour = {
  at: string;
  lines: Record<
    string,
    { production: number; waste: number; rate: number; stops: number; inspections: number; status: string }
  >;
};
type Frame = {
  frame: number;
  story: Story;
  hour: number;
  team: Team;
  shift: { production: number; waste: number; rate: number; breaches: number };
  case: Task | null;
  hourly: Hour[];
  receipts: Record<string, { rows: number; source: string }>[];
  events: { hour: number; kind: string; role?: string; lines?: string[] }[];
};
type Name = (id: string) => string;
const pct = (n: number) => Number(n).toFixed(2) + "%";
const clock = (s: string) => date(s).slice(11, 16);
const guided = (story: Story, frame: number) => story !== "watch" && (frame === 3 || frame === 6);

function answer(data: Frame, id: string, input: string, name: Name) {
  const topic = requestTopic(input),
    question = decisionQuery(input);
  const n = topic?.n || question?.n;
  const eq = n ? "DEMO-0" + n : id;
  const line = data.team.lines[eq];
  const cmd = data.team.command;
  if (topic?.topic === "priority") return [...cmd.leaders.map(name), cmd.reason].join(" · ");
  if (topic?.topic === "handover")
    return Object.entries(cmd.lines)
      .map(([k, w]) => name(k) + " · " + w.step)
      .join(" ");
  if (!line || line.state === "unknown") return "Wait for complete evidence on this line.";
  const prefix = name(eq) + " · ";
  if (question) return prefix + explainDecision(line, question.topic);
  if (topic) return prefix + describe(data.team, eq, topic.topic);
  if (/^(?:quality agent|what did quality find|quality ka kya kehna hai)[?]?$/i.test(input))
    return prefix + agentAnswer(line, "Quality");
  return "Ask about shift risk, quality, the next check or the outcome. This rehearsal cannot issue commands.";
}

function Exchange({
  data,
  id,
  name,
  control,
}: {
  control: import("react").RefObject<Dialog | null>;
  data: Frame;
  id: string;
  name: Name;
}) {
  const [query, edit] = useState(""),
    [reply, set] = useState("");
  const line = data.team.lines[id];
  if (!line || line.state === "unknown") return <p>Waiting for comparable reports.</p>;
  const work = data.team.command.lines[id];
  const action = id === focus && data.case?.saved;
  const ask = (s: string) => {
    set(control.current?.ask(s) || answer(data, id, s.trim(), name));
    edit("");
  };
  return (
    <section className="fd-team" aria-label="Factory agents">
      <h3>{name(id)} · Agent briefing</h3>
      {line.exchange.map((e, i) => {
        const Icon = [AudioLines, ScanEye, Wrench][i];
        const note =
          i === 2 && action ? (data.case?.stage === "verified" ? data.case.step : work.step) : e.text;
        return (
          <article key={e.agent}>
            <Icon size={18} />
            <div>
              <b>
                {e.agent} <ArrowRight size={12} /> {e.to}
              </b>
              <p>{note}</p>
            </div>
          </article>
        );
      })}
      <div className="fd-chips">
        {["Which machine first?", "What if we wait?", "Did it work?", "Team handover"].map((q) => (
          <button key={q} onClick={() => ask(q)}>
            {q}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(query);
        }}
      >
        <input
          aria-label="Demo question"
          placeholder="Ask about this report…"
          value={query}
          maxLength={200}
          onChange={(e) => edit(e.target.value)}
        />
        <button disabled={!query.trim()}>Ask</button>
      </form>
      {reply && (
        <p role="status" className="fd-answer">
          {reply}
        </p>
      )}
    </section>
  );
}

function CaseGuide({
  data,
  name,
  advance,
  busy,
}: {
  data: Frame;
  name: Name;
  advance: () => void;
  busy: boolean;
}) {
  const [sample, setSample] = useState<"new" | "confirmed" | "hold">("new");
  const { frame, story, team, case: item } = data;
  const line = team.lines[focus];
  if (line.state === "unknown") return <p>Waiting for complete shift coverage.</p>;
  const lead = line.decision.candidates.find((c) => c.tag === "D-A" && c.channel === "1");
  const watch = story === "watch";
  const stage = item?.stage;
  const entry = frame === 3,
    review = frame === 6;

  const verified = stage === "verified";
  const repeat = item?.closed && stage === "escalate";
  const escalated = item?.status === "escalated";
  const title = watch
    ? "Continuous monitoring"
    : !item
      ? "Establishing the baseline"
      : entry
        ? "Inspect the sample"
        : repeat
          ? "Defect returned"
          : verified
            ? "Improvement verified"
            : escalated
              ? "Escalated for review"
              : stage === "escalate"
                ? frame === 5
                  ? "First follow-up above target"
                  : "Response unsuccessful"
                : review
                  ? "Independent review required"
                  : frame === 4
                    ? "Intervention recorded"
                    : "Waiting for a second report";
  const band = verified ? "good" : stage === "escalate" ? "bad" : "";
  const names = team.command.leaders.map(name);
  return (
    <section className={"fd-guide " + band} aria-label="Demonstration case">
      <small>{watch ? "OBSERVATION ONLY" : name(focus) + " · GUIDED CASE"}</small>
      <h2 aria-live="polite">
        {verified && <CheckCircle2 size={21} />}
        {title}
      </h2>
      {watch ? (
        <p>One day repeats across three shifts. Automatic checks continue without operator actions.</p>
      ) : !item ? (
        <p>Watch the four lines. Playback pauses at the sample check and again for a review decision.</p>
      ) : entry ? (
        <>
          <p>
            Hourly waste crossed the 5% training limit. Quality and Waste share a leading defect. Check the
            physical sample before proceeding.
          </p>
          {lead && !line.decision.hold && (
            <div className="fd-sample">
              <b>
                {lead.component} · {lead.tag} · Channel {lead.channel}
              </b>
              <p>{lead.inspection}</p>
              <small>Synthetic reference A1 · sample label and channel match</small>
            </div>
          )}
          {sample === "new" && lead && !line.decision.hold && (
            <div>
              <button disabled={busy} className="fd-primary" onClick={() => setSample("confirmed")}>
                Confirm sample A1
              </button>{" "}
              <button onClick={() => setSample("hold")}>Unsure</button>
            </div>
          )}
          {sample === "hold" && (
            <p>
              Paused for a second sample check.{" "}
              <button onClick={() => setSample("new")}>Recheck sample</button>
            </p>
          )}
          {sample === "confirmed" && (
            <button disabled={busy} className="fd-primary" onClick={advance}>
              Record simulated intervention
            </button>
          )}
        </>
      ) : (
        <>
          <p>{item.step}</p>
          {frame === 5 && stage === "escalate" && (
            <p>
              Review is already needed. Advance one hour to see the second report before the simulated
              escalation.
            </p>
          )}
          <div className="fd-evidence">
            {["Baseline", "After 1h", "After 2h"].map((label, i) => {
              const row = data.hourly[i + 2]?.lines[focus];
              return (
                <div key={label}>
                  <small>{label}</small>
                  <strong>{row ? pct(row.rate) : "—"}</strong>
                  <small>{row ? row.waste + " / " + row.production : "Pending"}</small>
                  {row && <small>D-A count · {row.inspections}</small>}
                </div>
              );
            })}
          </div>
          <p>
            D-A inspection comparison ·{" "}
            {item.quality && item.quality !== "pending"
              ? item.quality.replaceAll("_", " ")
              : stage === "escalate"
                ? "refer for review"
                : "pending"}
          </p>
          {review && stage === "verify" && (
            <>
              <p>
                Both follow-ups meet the hourly target. Review the evidence before simulating the reviewer’s
                decision.
              </p>
              <button className="fd-primary" disabled={busy} onClick={advance}>
                Simulate independent approval
              </button>
            </>
          )}
          {review && stage === "escalate" && (
            <button disabled={busy} className="fd-primary" onClick={advance}>
              Escalate simulated case
            </button>
          )}
        </>
      )}
      {data.hour % 8 === 0 && (
        <div className="fd-next fd-summary">
          <small>SHIFT {Math.ceil(data.hour / 8)} · ALL FOUR LINES</small>
          <b>
            {pct(data.shift.rate)} waste · {data.shift.waste} / {data.shift.production}
          </b>
          <span>{data.shift.breaches} hourly breaches across 32 machine reports</span>
        </div>
      )}
      <div className="fd-next">
        <small>FLEET PRIORITY</small>
        <b>{names.join(" / ") || "Monitor all lines"}</b>
        <span>{team.command.reason}</span>
      </div>
    </section>
  );
}

const labels: Record<string, string> = {
  assign: "Case assigned",
  start: "Investigation started",
  begin: "Inspection opened",
  physical: "Sample checked",
  support: "Evidence linked",
  record_action: "Intervention recorded",
  submit_review: "Sent for review",
  attest: "Evidence attested",
  approve: "Closure approved",
  escalate: "Escalated to supervisor",
};
function Ledger({ data, name }: { data: Frame; name: Name }) {
  const receipt = data.receipts.at(-1)!;
  return (
    <details className="fd-ledger">
      <summary>Report sources and activity · {data.events.length} events</summary>
      {Object.entries(receipt).map(([key, v]) => (
        <small key={key}>
          {key} · {v.rows} rows · {v.source}
        </small>
      ))}
      {data.events
        .slice()
        .reverse()
        .map((e, i) => (
          <p key={i}>
            <b>{clock(data.hourly[e.hour - 1].at)} UTC</b> ·{" "}
            {e.kind === "arrival"
              ? "Reports received · " +
                (e.lines?.length
                  ? "Hourly breaches on " + e.lines.map(name).join(", ")
                  : "Within hourly limits")
              : e.role + " · " + labels[e.kind]}
          </p>
        ))}
    </details>
  );
}

function Player({ story, rows, reset }: { story: Story; rows: Row[]; reset: () => void }) {
  const control = useRef<Dialog>(null);
  const watch = story === "watch",
    limit = watch ? 24 : 10;
  const [cursor, go] = useState(1),
    [data, set] = useState<Frame>(),
    [running, play] = useState(false),
    [speed, pace] = useState(4);
  const [error, fail] = useState(false),
    [retry, again] = useState(0),
    [id, pick] = useState(focus);
  const name: Name = (k) => rows.find((r) => r.machine.id === k)?.machine.name || k;
  const busy = cursor !== data?.frame;
  const gate = guided(story, cursor);
  const end = !watch && cursor === limit;
  useEffect(() => {
    let live = true;
    fail(false);
    request<Frame>("/studio/factory?" + new URLSearchParams({ story, frame: String(cursor) }))
      .then((next) => {
        if (!live) return;
        if (
          next.frame !== cursor ||
          next.story !== story ||
          !next.team.aligned ||
          next.hour !== next.hourly.length
        )
          throw Error();
        set(next);
        if (guided(story, cursor) || (!watch && cursor === limit)) play(false);
      })
      .catch(() => {
        if (live) {
          fail(true);
          play(false);
        }
      });
    return () => {
      live = false;
    };
  }, [cursor, story, retry]);
  useEffect(() => {
    function hide() {
      if (document.hidden) play(false);
    }
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const move = () => go(cursor === limit ? 1 : cursor + 1);
  useEffect(() => {
    if (!running || busy || gate || end || error) return;
    const timer = setTimeout(() => {
      if (!document.hidden) move();
    }, speed * 1000);
    return () => clearTimeout(timer);
  }, [running, busy, cursor, speed, error, gate, end]);
  const now = data?.hourly.at(-1);
  return (
    <>
      <div className="fd-controls">
        <button
          className="fd-primary"
          disabled={gate || end || error || (!running && busy)}
          onClick={() => play(!running)}
        >
          {running ? (
            <>
              <Pause size={15} />
              Pause
            </>
          ) : (
            <>
              <Play size={15} />
              Play
            </>
          )}
        </button>
        <button disabled={gate || end || busy || running} onClick={move}>
          <SkipForward size={15} />
          Next hour
        </button>
        <select value={speed} aria-label="Demo speed" onChange={(e) => pace(Number(e.target.value))}>
          {[1, 4, 10, 30].map((s) => (
            <option value={s} key={s}>
              {s}s / hour
            </option>
          ))}
        </select>
        <button onClick={reset}>
          <RotateCcw size={15} />
          Reset demo
        </button>
        <b role="status">
          {error
            ? "Playback paused"
            : busy
              ? "Reading reports…"
              : end
                ? "Shift complete"
                : gate
                  ? "Decision needed"
                  : running
                    ? "Running"
                    : "Paused"}
        </b>
      </div>
      {error && (
        <p role="alert">
          Report unavailable. Playback stopped.{" "}
          <button onClick={() => again((n) => n + 1)}>Retry report</button>
        </p>
      )}
      {data && now && (
        <>
          <div className="fd-clock">
            <strong>{clock(now.at)} UTC</strong>
            <span>
              Hour {data.hour} of {watch ? 24 : 8} · Shift {Math.ceil(data.hour / 8)}
            </span>
            <progress aria-label="Completed hours" value={data.hour} max={watch ? 24 : 8} />
          </div>
          <div className="fd-fleet">
            {rows.map((r) => {
              const eq = r.machine.id,
                line = data.team.lines[eq],
                h = now.lines[eq];
              if (!line || line.state === "unknown") return null;
              return (
                <button
                  key={eq}
                  aria-pressed={id === eq}
                  onClick={() => {
                    play(false);
                    pick(eq);
                  }}
                  className={line.state}
                >
                  <span>
                    <b>{name(eq)}</b>
                    <em>{line.state}</em>
                  </span>
                  <strong>{pct(line.rate)}</strong>
                  <Trace l={line} />
                  <small>
                    {line.forecast !== null
                      ? "Shift end " + pct(selected(line)!)
                      : line.remaining
                        ? "Forecast pending"
                        : "Final shift rate"}
                  </small>
                  <small>
                    Last hour · {h.waste}/{h.production} · {h.stops} stops
                  </small>
                </button>
              );
            })}
          </div>
          <small>Shift waste · dashed line shows the projection. Hourly counts are waste / production.</small>
          <div className="fd-main" aria-busy={busy} onFocus={() => play(false)}>
            <CaseGuide
              data={data}
              name={name}
              advance={() => {
                pick(focus);
                move();
              }}
              busy={busy}
              key={data.frame}
            />
            <Exchange control={control} key={id + data.frame} data={data} name={name} id={id} />
          </div>
          <div onFocus={() => play(false)}>
            <Inquiry
              team={data.team}
              id={id}
              name={name}
              choose={(eq) => {
                play(false);
                pick(eq);
              }}
              control={control}
              disabled={busy || error}
            />
          </div>
          <Ledger data={data} name={name} />
        </>
      )}
    </>
  );
}

export function FactoryDemo({ rows, close }: { rows: Row[]; close: () => void }) {
  const [story, choose] = useState<Story | "open">("recovery"),
    [version, bump] = useState(0);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      className="fd-dialog"
      aria-label="Factory demonstration"
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <div>
          <Activity size={22} />
          <b>Factory demo</b>
          <small>Synthetic only · isolated from QA</small>
        </div>
        <button aria-label="Close factory demo" onClick={close}>
          <X size={18} />
        </button>
      </header>
      <div className="fd-body">
        <div className="fd-stories">
          {(Object.keys(stories) as Story[]).map((s) => (
            <button key={s} aria-pressed={story === s} onClick={() => choose(s)}>
              {stories[s]}
            </button>
          ))}
          <button aria-pressed={story === "open"} onClick={() => choose("open")}>
            Open shift
          </button>
        </div>
        {story === "open" ? (
          <OpenShift rows={rows} />
        ) : (
          <Player
            key={story + version}
            story={story}
            rows={rows}
            reset={() => {
              bump((n) => n + 1);
              ref.current?.scrollTo(0, 0);
            }}
          />
        )}
      </div>
    </dialog>
  );
}
