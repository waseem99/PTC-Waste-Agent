import { transfer, type Packet } from "./continuity";
import { useEffect, useState, useImperativeHandle, type Ref } from "react";
import { date, fmt } from "./presentation";
import {
  type Language,
  type Tool,
  type Focus,
  type Replay,
  type Story,
  type Shift,
  brief,
  labels,
  readShift,
  stamp,
  explanation,
  alternatives,
} from "./shift";
import { focusHints } from "./observations";
import "./shift.css";

type Scope = { eq: string; role: string; end: string };
export function ShiftPrompt({
  eq,
  role,
  end,
  busy,
  ask,
}: Scope & { busy: boolean; ask: (q: string) => void }) {
  const [notice, set] = useState("");
  useEffect(() => {
    let live = true;
    set("");
    readShift(eq, end, role)
      .then((p) => {
        if (!live) return;
        const { open, recurrence } = p.memory;
        if (open || recurrence) set(open + " open · " + recurrence + " linked recurrences across all dates");
        else if (p.gaps.length || p.signals.rising)
          set(p.gaps.length ? "Incomplete shift evidence" : "Waste rate rose in the latest eight hours");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [eq, end, role]);
  return notice ? (
    <button
      className="sp-prompt"
      disabled={busy}
      onClick={() => ask(notice.includes("open") ? "shift handover" : "shift briefing")}
    >
      {notice} · Review shift →
    </button>
  ) : null;
}
export type InvestigationChat = { answer: (choice: string) => void };
type Props = Scope & {
  chat: Ref<InvestigationChat>;
  enabled: boolean;
  query: { question: string; focus: Focus; language: Language };
  onPractice: (v: boolean) => void;
  onOpen: (id: string) => void;
  onDiagnose: (packet: Packet) => void;
  onSummary: (text: string, source: string, q?: string) => void;
};
export function Supervisor({
  eq,
  end,
  role,
  enabled,
  query,
  onSummary,
  onPractice,
  onOpen,
  onDiagnose,
  chat,
}: Props) {
  const [replay, set] = useState<Replay>(),
    [playing, play] = useState(false),
    [model, route] = useState(0);
  const [data, show] = useState<Shift>(),
    [error, fail] = useState("");
  const [reload, refresh] = useState(0);
  function simulate(next?: Replay) {
    play(false);
    route(0);
    if (!next) refresh((n) => n + 1);
    set(next);
    onPractice(!!next);
  }
  useEffect(() => {
    let live = true;
    show(undefined);
    fail("");
    const usingModel = !!model && !replay;
    readShift(
      eq,
      end,
      role,
      usingModel || replay ? "auto" : query.focus,
      replay,
      usingModel,
      usingModel ? focusHints(query.question) : [],
    )
      .then((p) => {
        if (!live) return;
        show(p);
        const text =
          (p.simulated ? "Practice only · " : "") +
          brief(p, p.simulated ? "en" : query.language, usingModel || replay ? "auto" : query.focus);
        onSummary(
          text,
          stamp(p, 16) + " – " + stamp(p, 0) + " · " + p.engine,
          query.question && !reload && !replay && !model ? query.question : undefined,
        );
      })
      .catch(() => {
        if (live) {
          play(false);
          fail("Evidence could not be verified. Check the window and retry.");
          onSummary("Shift review withheld.", "");
        }
      });
    return () => {
      live = false;
    };
  }, [eq, end, role, query, replay, model, reload]);
  useEffect(() => {
    const pause = () => {
      if (document.hidden) play(false);
    };
    document.addEventListener("visibilitychange", pause);
    return () => document.removeEventListener("visibilitychange", pause);
  }, []);
  useEffect(() => {
    if (!playing || !replay || !data) return;
    if (replay.tick >= 96) {
      play(false);
      return;
    }
    const id = setTimeout(() => {
      if (!document.hidden) set({ ...replay, tick: replay.tick + 1 });
    }, 3000);
    return () => clearTimeout(id);
  }, [playing, replay, data]);
  return (
    <section className="sp" aria-label="Shift planner">
      <div className="sp-top">
        <b>{replay ? "PRACTICE ONLY · +" + replay.tick + "h" : "SHIFT PLANNER"}</b>
        {replay ? (
          <>
            <select
              aria-label="Replay scenario"
              value={replay.story}
              onChange={(e) => simulate({ story: e.target.value as Story, tick: 0 })}
            >
              <option value="rise">Rising waste</option>
              <option value="repeat">Recurring peaks</option>
              <option value="gap">Missing hour</option>
              <option value="recover">Recovery</option>
            </select>
            <button disabled={!playing && (!data || replay.tick >= 96)} onClick={() => play(!playing)}>
              {playing ? "Pause" : "Play"}
            </button>
            <button
              disabled={!data || replay.tick >= 96}
              onClick={() => simulate({ ...replay, tick: replay.tick + 1 })}
            >
              Next hour
            </button>
            <button onClick={() => simulate({ ...replay, tick: 0 })}>Reset replay</button>
            <button onClick={() => simulate()}>Exit replay</button>
          </>
        ) : (
          <>
            <small>Rolling 8h · ends {date(end)}</small>
            {enabled && data?.model_available && (
              <button onClick={() => route((n) => n + 1)}>
                Ask {data.provider === "azure" ? "Azure OpenAI" : "local model"} to rank checks
              </button>
            )}
            <button onClick={() => simulate({ tick: 0, story: "rise" })}>Practice replay</button>
          </>
        )}
      </div>
      {error ? (
        <p role="alert">
          {error}{" "}
          <button
            onClick={() => {
              route(0);
              refresh((n) => n + 1);
            }}
          >
            Retry
          </button>
        </p>
      ) : data ? (
        <>
          {model > 0 && !replay && (
            <section className="fp" aria-label="Ranking comparison">
              <small>{data.engine} · Evidence checks only</small>
              <p>
                Rules first · {data.baseline && labels[data.baseline]} → Selected · {labels[data.order[0]]}
              </p>
              <small>
                Focus · {focusHints(query.question).join(", ") || "Automatic"} · All figures come from the
                reports.
              </small>
            </section>
          )}
          <Report chat={chat} p={data} open={onOpen} diagnose={onDiagnose} />
        </>
      ) : (
        <p role="status">Checking hourly evidence…</p>
      )}
    </section>
  );
}

function counts(values: Record<string, number> | null) {
  return values
    ? Object.entries(values)
        .map(([k, n]) => k + " × " + n)
        .join(", ") || "None"
    : "Unknown";
}

function Report({
  p,
  open,
  diagnose,
  chat,
}: {
  chat: Props["chat"];
  p: Shift;
  open: Props["onOpen"];
  diagnose: Props["onDiagnose"];
}) {
  const [idx, inspect] = useState(15),
    [cut, reduce] = useState(10);
  const h = p.hours[idx],
    max = Math.max(1, ...p.hours.map((r) => (r ? (r.waste / r.production) * 100 : 0)));
  const { checks: c, library: l, memory: m } = p;
  const what = alternatives(p, cut);
  return (
    <>
      <div className="sp-grid">
        <section>
          <div className="sp-pair">
            {[p.previous, p.current].map((b, i) => (
              <div key={i}>
                <small>
                  {i ? "Current" : "Previous"} · {stamp(p, 16 - i * 8).slice(11, 16)} UTC
                </small>
                <strong>{fmt(b?.rate, true)}</strong>
                <small>
                  {b ? fmt(b.waste) + " waste / " + fmt(b.production) + " produced" : "Incomplete window"}
                </small>
              </div>
            ))}
          </div>
          <div className="sp-hours">
            {p.hours.map((r, i) => {
              const rate = r ? (100 * r.waste) / r.production : 0;
              return (
                <button
                  key={i}
                  aria-pressed={idx === i}
                  aria-label={stamp(p, 16 - i) + " · " + (r ? fmt(rate, true) : "missing")}
                  onClick={() => inspect(i)}
                  className={!r ? "missing" : r.above ? "hot" : ""}
                >
                  <span>{r?.stops ? "●" : ""}</span>
                  <i style={{ height: Math.max(2, (rate / max) * 78) }} />
                  <small>{stamp(p, 16 - i).slice(11, 13)}</small>
                </button>
              );
            })}
          </div>
          <small>
            Waste rate · <em>Amber above previous rate</em> · ● stop
          </small>
          <p>
            {stamp(p, 16 - idx)} ·{" "}
            {h
              ? fmt(h.waste) +
                " / " +
                fmt(h.production) +
                " · " +
                fmt((100 * h.waste) / h.production, true) +
                " · " +
                fmt(h.stops) +
                " stops · " +
                (h.quality ? "inspected" : "inspection unknown")
              : "Report missing"}
          </p>
          <details>
            <summary>Tag counts and source references</summary>
            {h && (
              <p>
                Waste tags · {counts(h.tags)}
                <br />
                Inspection tags · {counts(h.observations)}
              </p>
            )}
            {h && (
              <p>
                Report {h.report} · {h.source}
              </p>
            )}
            <small>{p.sources.join(" · ")}</small>
          </details>
        </section>
        <section>
          <small>
            {p.engine} ·{" "}
            {p.gaps.length
              ? "Incomplete evidence"
              : p.signals.coincident && p.signals.quality_signal
                ? "Two overlapping signals"
                : "Descriptive evidence"}{" "}
            · cause unconfirmed
          </small>
          <h3>{labels[p.order[0]]}</h3>
          <p>{explanation(p, p.order[0])}</p>
          <Investigation chat={chat} p={p} diagnose={diagnose} />
        </section>
      </div>
      <div className="sp-grid">
        <section>
          <h3>Evidence in priority order</h3>
          {p.order.map((k, i) => (
            <details key={k}>
              <summary>
                {i + 1} · {labels[k]}
              </summary>
              <p>{explanation(p, k)}</p>
            </details>
          ))}
          <p>
            {fmt(c.stops)} distinct stops · {c.quality}/8 hours inspected
          </p>
          <small>A stop may appear in multiple hours. Each stop counts once here.</small>
        </section>
        <section>
          <h3>Next eight hours</h3>
          {what ? (
            <>
              <small>What-if only · same output of {fmt(p.current?.production)} units</small>
              <label>
                Assumed relative waste reduction · {cut}%
                <input
                  aria-label="Assumed reduction"
                  type="range"
                  min="0"
                  max="100"
                  value={cut}
                  onChange={(e) => reduce(+e.target.value)}
                />
              </label>
              {(
                [
                  ["Flat", what.steady],
                  ["Repeat any rise", what.continued],
                  ["With reduction", what.scenario],
                ] as const
              ).map(([s, n]) => (
                <div className="sp-scale" key={s}>
                  <span>{s}</span>
                  <meter min={0} max={Math.max(1, what.continued)} value={n} />
                  <b>{fmt(n)}</b>
                </div>
              ))}
              <p>{fmt(what.difference)} waste units between the last two scenarios.</p>
              <small>Repeats any rate increase once, capped at 100%. No savings guaranteed.</small>
            </>
          ) : (
            <p>Scenario withheld until evidence is complete.</p>
          )}
        </section>
      </div>
      {!p.simulated && (
        <section>
          <h3>
            Handover · {m.open} open · {m.recurrence} linked recurrences
          </h3>
          <small>
            Current case records across all dates · latest 20 open cases · library revision {m.edition}
          </small>
          {m.pending.map((r, i) => (
            <div className="sp-case" key={i}>
              <span>
                {date(r.at)} · {r.recurring ? "Repeat · " : ""}
                {r.status} · {r.owner || "No visible owner"}
              </span>
              {r.phase && (
                <span>
                  {r.tag} · rev {r.edition} · {r.phase} · {r.excluded} excluded
                </span>
              )}
              {r.case_id && <button onClick={() => open(r.case_id!)}>Review case</button>}
            </div>
          ))}
          <h3>Reviewed outcomes</h3>
          <small>
            Share of reviewed improvements without a linked recurrence. At least three in the same context are
            needed. No causal claim.
          </small>
          {m.scores.length ? (
            m.scores.map((s, i) => (
              <p key={i}>
                {s.action} · {s.channel} / {s.tag} / {s.sku} · rev {s.edition} · {s.retained}/{s.reviewed}{" "}
                retained · {s.score === null ? "Small sample" : fmt(s.score, true)}
              </p>
            ))
          ) : (
            <p>No comparable reviewed improvements.</p>
          )}
        </section>
      )}
      <section>
        <h3>Library review · {l.available ? l.checks + " checks" : "Unavailable"}</h3>
        {c.paths.map((r, i) => (
          <p key={i}>
            {r.tag} · {r.channel} · {r.count} candidate checks
          </p>
        ))}
        <small>
          Unmapped tags · {[...new Set([...c.unknown, ...l.unmapped])].join(", ") || "—"} / Duplicate actions
          · {l.duplicates.map((x) => x.join(" + ")).join(", ") || "—"} / Conflicts ·{" "}
          {l.conflicts.join(", ") || "—"}
        </small>
      </section>
    </>
  );
}
const questions: Record<Tool, string> = {
  history: "Is the open or recurring case about this same issue?",
  quality: "Does an inspection sample confirm the same tag?",
  stops: "Do the event records show a stop before the loss?",
  trend: "Are product and operating conditions comparable?",
  tags: "Does the physical sample match the leading tag?",
  coverage: "Can you recover the missing records?",
};
function Investigation({
  p,
  diagnose,
  chat,
}: {
  chat: Props["chat"];
  p: Shift;
  diagnose: Props["onDiagnose"];
}) {
  const [answers, record] = useState<string[]>([]);
  const k = p.order[answers.length],
    last = answers.at(-1);
  const done = !k || last === "Unknown" || last === "Yes" || !!(answers.length && p.gaps.length);
  function send(values: string[]) {
    const packet = transfer(
      p,
      values.map((a, i) => questions[p.order[i]] + " " + a),
    );
    if (packet) diagnose(packet);
  }
  function answer(choice: string) {
    if (choice === "handoff") {
      send(answers);
      return;
    }
    if (done) return;
    const next = [...answers, choice];
    record(next);
    if (choice === "Yes" && !p.simulated && !p.gaps.length) send(next);
  }
  useImperativeHandle(chat, () => ({ answer }));
  return (
    <div className="sp-question">
      {answers.map((a, i) => (
        <p key={i}>
          {questions[p.order[i]]} <b>{a}</b>
        </p>
      ))}
      {done ? (
        <p>
          {p.gaps.length
            ? "Reconcile the missing data and run the review again."
            : last === "Unknown"
              ? "Obtain independent evidence before continuing."
              : last === "Yes"
                ? "Take this observation to the technical reviewer. A cause still needs verification."
                : "No check confirmed. Refer for a wider review."}
        </p>
      ) : (
        <>
          <p>{questions[k]}</p>
          <div className="st-actions">
            {["Yes", "No", "Unknown"].map((a) => (
              <button key={a} onClick={() => answer(a)}>
                {a}
              </button>
            ))}
          </div>
        </>
      )}
      <small>
        Exploratory answers only · unsaved
        {!p.simulated && !p.gaps.length ? " · Yes opens technical review" : ""}
      </small>
      <div className="st-actions">
        {!!answers.length && <button onClick={() => record([])}>Start again</button>}
        {!p.simulated && !p.gaps.length && (
          <button onClick={() => send(answers)}>Open technical review</button>
        )}
      </div>
    </div>
  );
}
