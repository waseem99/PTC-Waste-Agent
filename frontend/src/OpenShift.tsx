import { useEffect, useRef, useState } from "react";
import { ArrowRight, RotateCcw, Shuffle, Gauge } from "lucide-react";
import { request } from "./auth";
import { type Team, Trace } from "./Team";
import { Inquiry, type Dialog } from "./Inquiry";
import type { Row } from "./factory";
import { selected } from "./Prediction";
import "./open-shift.css";
import { StrategyLab } from "./StrategyLab";

type Total = { production: number; waste: number; rate: number };
type Hour = { hour: number; decision: string | null; observed: Total; baseline: Total; late: boolean };
type Receipt = { status: string; source?: string; polls: number; rows?: number };
type Shift = {
  seed: number;
  choices: string;
  hour: number;
  team: Team;
  hours: Hour[];
  allowed: string[];
  current: Record<
    string,
    {
      w: number;
      p: number;
      stops: number;
      tags: Record<string, number>;
      quality: Record<string, number> | null;
    }
  >;
  receipts: Record<string, Receipt>[];
  observed: Total;
  baseline: Total;
};
type Example = { seed: number; hour: number; line: string; forecast: number; actual: number };
type Scores = {
  first: number;
  count: number;
  metrics: Record<string, { total: number; errors: number }>;
  failures: { seed: number; hour: number; line: string | null; metric: string }[];
  diagnosis: { active: number; attempts: number; matches: number };
  selected: {
    n: number;
    mae: number;
    covered: number;
    point_missed: number;
    point_false: number;
    review_missed: number;
    review_false: number;
    misses: Example[];
  };
  forecast: {
    n: number;
    mae: number;
    flat: number;
    misses: Example[];
    true_positive: number;
    false_positive: number;
    true_negative: number;
    false_negative: number;
  };
};
type Name = (id: string) => string;
const pct = (n: number) => n.toFixed(2) + "%";
const labels: Record<string, string> = {
  classification: "Waste band",
  evidence: "Agreement checks",
  withheld: "Required holds",
  investigation: "Eligible investigations",
  priority: "Priority and ties",
};
const key = (n: number) => "DEMO-0" + n;
const decode = (code: string, name: Name) =>
  code === "0"
    ? "Observe"
    : name(key(((Number(code) - 1) % 4) + 1)) + " · " + (Number(code) > 4 ? "D-B" : "D-A");
const signed = (n: number) => (n > 0 ? "+" : "") + n;

function Benchmark({ name, load }: { name: Name; load: (e: Example) => void }) {
  const [scores, set] = useState<Scores>(),
    [error, fail] = useState(false),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    fail(false);
    request<Scores>("/studio/benchmark")
      .then((s) => {
        if (live) set(s);
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);
  if (error)
    return (
      <p role="alert">
        Benchmark unavailable. <button onClick={() => retry((x) => x + 1)}>Retry benchmark</button>
      </p>
    );
  if (!scores) return <p role="status">Checking simulated shifts against the reference rules…</p>;
  const f = scores.forecast,
    a = scores.selected,
    d = scores.diagnosis;
  return (
    <section aria-label="Agent benchmark results" className="os-score">
      <small>
        OFFLINE BENCHMARK · SEEDS {scores.first}–{scores.first + scores.count - 1}
      </small>
      <h2>{scores.count} synthetic shifts · four lines</h2>
      <p>
        Eight hourly decisions per machine with no interventions. The agents see only reports available at
        each hour. Forecasts use hours three through seven and are scored against the final report.
      </p>
      <div className="os-columns">
        <article>
          <h3>Decision rules</h3>
          {Object.entries(scores.metrics).map(([k, m]) => (
            <div className="os-metric" key={k}>
              <span>{labels[k]}</span>
              <b>
                {m.total - m.errors} / {m.total}
              </b>
            </div>
          ))}
          <p>Matches against independently calculated expectations. Each check has its own denominator.</p>
          {scores.failures.map((e, i) => (
            <p role="alert" key={i}>
              {e.metric} failed · seed {e.seed} · hour {e.hour} {e.line && name(e.line)}
            </p>
          ))}
        </article>
        <article>
          <h3>Defect identification</h3>
          <strong>{d.attempts ? pct((100 * d.matches) / d.attempts) : "—"}</strong>
          <p>
            First suggested tag matched the simulated defect in {d.matches} of {d.attempts} attempts.
          </p>
          <div className="os-metric">
            <span>Active defect hours</span>
            <b>{d.active}</b>
          </div>
          <div className="os-metric">
            <span>No recommendation</span>
            <b>{d.active - d.attempts}</b>
          </div>
          <div className="os-metric">
            <span>Coverage</span>
            <b>{d.active ? pct((100 * d.attempts) / d.active) : "—"}</b>
          </div>
          <p>Shared label errors can mislead both agents. The cause still requires verification.</p>
        </article>
        <article>
          <h3>Shift-end error</h3>
          <strong>{a.mae.toFixed(2)} pp</strong>
          <p>
            Mean absolute error in percentage points across {a.n} forecasts. Flat rate {f.flat.toFixed(2)} pp
            · recent pace {f.mae.toFixed(2)} pp.
          </p>
          <div className="os-metric">
            <span>Inside 90% target range</span>
            <b>{pct((100 * a.covered) / a.n)}</b>
          </div>
          <div className="os-metric">
            <span>Missed / false alerts</span>
            <b>Critical ≥ 5%</b>
          </div>
          <div className="os-metric">
            <span>Recent pace</span>
            <b>
              {f.false_negative} / {f.false_positive}
            </b>
          </div>
          <div className="os-metric">
            <span>Selected estimate</span>
            <b>
              {a.point_missed} / {a.point_false}
            </b>
          </div>
          <div className="os-metric">
            <span>Review threshold</span>
            <b>
              {a.review_missed} / {a.review_false}
            </b>
          </div>
          <p>
            Review allows half the error margin before flagging a projected breach. Lower-confidence crossings
            stay on watch.
          </p>
        </article>
      </div>
      <h3>Replay a forecast miss</h3>
      <p>
        Open the example at its original cutoff. This replaces the current run. Training critical band ≥ 5%.
      </p>
      <div className="os-examples">
        {a.misses.map((e) => (
          <button key={e.seed} onClick={() => load(e)}>
            <b>
              Seed {e.seed} · Hour {e.hour} <ArrowRight size={14} />
            </b>
            <span>
              {name(e.line)} · {pct(e.forecast)} predicted
            </span>
            <small>{pct(e.actual)} actual at shift end</small>
          </button>
        ))}
      </div>
    </section>
  );
}

function Comparison({ data }: { data: Shift }) {
  const a = data.observed,
    b = data.baseline,
    max = Math.max(1, ...data.hours.flatMap((h) => [h.observed.rate, h.baseline.rate]));
  return (
    <article className="os-impact">
      <small>FLEET · SHIFT TO DATE</small>
      <h3>
        {pct(a.rate)} waste <small>vs {pct(b.rate)} with no response</small>
      </h3>
      <div className="os-bars" aria-label="Hourly fleet waste comparison">
        {Array.from({ length: 8 }, (_, i) => {
          const h = data.hours[i];
          return (
            <div
              key={i}
              title={
                h
                  ? "Hour " + (i + 1) + " · " + pct(h.observed.rate) + " vs " + pct(h.baseline.rate)
                  : "Pending"
              }
            >
              <div>
                {h && (
                  <>
                    <i style={{ height: (100 * h.observed.rate) / max + "%" }} />
                    <i style={{ height: (100 * h.baseline.rate) / max + "%" }} />
                  </>
                )}
              </div>
              <small>{i + 1}</small>
            </div>
          );
        })}
      </div>
      <small>
        <b>■ Your run</b>　■ No response · hourly waste %
      </small>
      <div className="os-metric">
        <span>Waste units · difference</span>
        <b>
          {a.waste} · {signed(a.waste - b.waste)}
        </b>
      </div>
      <div className="os-metric">
        <span>Units produced · difference</span>
        <b>
          {a.production} · {signed(a.production - b.production)}
        </b>
      </div>
    </article>
  );
}

function Records({ data, name, back }: { data: Shift; name: Name; back: (h: number) => void }) {
  return (
    <details className="fd-ledger os-log">
      <summary>Decisions and report downloads · {data.hour} / 8 hours</summary>
      {data.hours.map((h, i) => (
        <article key={i}>
          <div className="os-metric">
            <b>
              Hour {h.hour} · {h.decision ? decode(h.decision, name) : "Current"}
            </b>
            {h.decision && <button onClick={() => back(i)}>Return to hour {h.hour}</button>}
          </div>
          <p>
            {h.observed.waste} / {h.observed.production} · {pct(h.observed.rate)} vs {pct(h.baseline.rate)}{" "}
            without responses
          </p>
          {h.late && (
            <p>
              {h.hour < data.hour
                ? "Delayed quality file received at hour " + (h.hour + 1)
                : "Waiting for quality export"}
            </p>
          )}
          {Object.entries(data.receipts[i]).map(([kind, r]) => (
            <small key={kind}>
              {kind} · {r.status} · {r.polls} polls{" "}
              {r.source && " · " + r.rows + " rows · SHA-256 " + r.source}
            </small>
          ))}
        </article>
      ))}
    </details>
  );
}

export function OpenShift({ rows }: { rows: Row[] }) {
  const [run, go] = useState({ seed: 109, choices: "" }),
    [entered, edit] = useState("109"),
    [focus, pick] = useState(""),
    [data, set] = useState<Shift>(),
    [failed, fail] = useState(false),
    [scores, review] = useState(false),
    [lab, showLab] = useState(false);
  const ref = useRef<Dialog>(null);
  const label: Name = (id) => rows.find((r) => r.machine.id === id)?.machine.name || id;
  const start = (seed: number, choices = "", id = "") => {
    edit(String(seed));
    pick(id);
    review(false);
    set(undefined);
    fail(false);
    go({ seed, choices });
  };
  useEffect(() => {
    let live = true;
    request<Shift>(
      "/studio/open-shift?" + new URLSearchParams({ seed: String(run.seed), choices: run.choices }),
    )
      .then((s) => {
        if (!live) return;
        if (
          s.seed !== run.seed ||
          s.choices !== run.choices ||
          s.hour !== run.choices.length + 1 ||
          s.hours.length !== s.hour ||
          !s.team.aligned
        )
          throw Error();
        set(s);
        pick((old) => old || s.team.command.leaders[0] || key(1));
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [run]);
  const id = focus || data?.team.command.leaders[0] || key(1);
  const loading = data?.choices !== run.choices || run.seed !== data?.seed;
  const current = data?.current[id];
  const next = (digit: string) => {
    if (!loading && data?.allowed.includes(digit)) {
      fail(false);
      go({ ...run, choices: run.choices + digit });
    }
  };
  const valid = /^[1-9]\d{0,5}$/.test(entered);
  const shift = (
    <div hidden={lab} className="os" role="region" aria-label="Unscripted shift">
      <div className="os-controls">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) start(Number(entered));
          }}
        >
          <label>
            Seed{" "}
            <input
              aria-label="Shift seed"
              value={entered}
              inputMode="numeric"
              maxLength={6}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <button disabled={!valid}>Load seed</button>
        </form>
        <button onClick={() => start(((run.seed + Math.floor(Math.random() * 999998)) % 999999) + 1)}>
          <Shuffle size={15} /> New shift
        </button>
        <button onClick={() => start(run.seed)}>
          <RotateCcw size={15} /> Restart shift
        </button>
        <button onClick={() => showLab(true)}>Strategy lab</button>
        <button aria-expanded={scores} onClick={() => review(!scores)}>
          <Gauge size={15} />
          {scores ? "Back to shift" : "Agent benchmark"}
        </button>
      </div>
      {!valid && <small>Enter a whole seed from 1 to 999999.</small>}
      {scores ? (
        <Benchmark name={label} load={(e) => start(e.seed, "0".repeat(e.hour - 1), e.line)} />
      ) : (
        <>
          {failed ? (
            <p role="alert">
              Unable to read this hour.{" "}
              <button
                onClick={() => {
                  fail(false);
                  go({ ...run });
                }}
              >
                Retry hour
              </button>{" "}
              {data && (
                <button
                  onClick={() => {
                    fail(false);
                    go({ seed: data.seed, choices: data.choices });
                  }}
                >
                  Keep prior hour
                </button>
              )}
            </p>
          ) : (
            loading && <p role="status">Collecting simulated reports…</p>
          )}
          {data && current && (
            <>
              <div className="fd-clock">
                <strong>Hour {data.hour} of 8</strong>
                <span>
                  Seed {data.seed} · {10 + data.hour}:00 UTC
                </span>
                <progress value={data.hour} max={8} aria-label="Hours received" />
              </div>
              <div className="fd-fleet">
                {rows.map((r) => {
                  const eq = r.machine.id,
                    l = data.team.lines[eq];
                  if (l.state === "unknown") return null;
                  return (
                    <button
                      key={eq}
                      disabled={loading}
                      aria-pressed={eq === id}
                      className={l.state}
                      onClick={() => pick(eq)}
                    >
                      <span>
                        <b>{label(eq)}</b>
                        <em>{l.state}</em>
                      </span>
                      <strong>{pct(l.rate)}</strong>
                      <Trace l={l} />
                      <small>
                        {l.forecast === null
                          ? l.remaining
                            ? "Forecast pending"
                            : "Shift complete"
                          : "Shift end " + pct(selected(l)!)}
                      </small>
                      {l.decision.estimate?.signal === "review" && l.state !== "critical" && (
                        <small>Review shift-end risk</small>
                      )}
                      {l.decision.estimate?.signal === "watch" && l.state !== "critical" && (
                        <small>Watch shift-end risk</small>
                      )}
                      <small>
                        Last hour · {data.current[eq].w} / {data.current[eq].p}
                      </small>
                    </button>
                  );
                })}
              </div>
              <div className="os-panels">
                <article className="os-actions">
                  <small>
                    {label(id)} · {data.hour === 8 ? "SHIFT COMPLETE" : "YOUR DECISION"}
                  </small>
                  <h3>
                    {data.hour === 8
                      ? "Review the outcome"
                      : !current.quality
                        ? "Quality report delayed"
                        : "Choose a response"}
                  </h3>
                  <p role="status">
                    {data.hours.at(-1)?.late
                      ? "Checks are on hold. Advance to retry the delayed export."
                      : data.hours.at(-2)?.late
                        ? "Delayed inspections recovered. The agents have rechecked all four lines."
                        : data.hour === 8
                          ? "Compare the shift totals or return to an earlier decision."
                          : data.allowed.some((v) => v !== "0" && key(((Number(v) - 1) % 4) + 1) === id)
                            ? "Reports agree. Try a response or keep observing."
                            : "No supported response for this machine. Review the investigation or keep observing."}
                  </p>
                  <div className="os-metric">
                    <span>Hourly waste · D-A / D-B</span>
                    <b>
                      {current.tags["D-A"]} / {current.tags["D-B"]}
                    </b>
                  </div>
                  <div className="os-metric">
                    <span>Inspection counts · D-A / D-B</span>
                    <b>
                      {current.quality ? current.quality["D-A"] + " / " + current.quality["D-B"] : "Pending"}
                    </b>
                  </div>
                  <div className="os-options">
                    {data.allowed
                      .filter((v) => v !== "0" && key(((Number(v) - 1) % 4) + 1) === id)
                      .map((v) => (
                        <button key={v} className="fd-primary" disabled={loading} onClick={() => next(v)}>
                          Simulate {Number(v) > 4 ? "D-B" : "D-A"} response
                        </button>
                      ))}
                    {data.hour < 8 && (
                      <button disabled={loading} onClick={() => next("0")}>
                        Observe next hour <ArrowRight size={15} />
                      </button>
                    )}
                    {data.hour > 1 && (
                      <button
                        disabled={loading}
                        onClick={() => start(data.seed, data.choices.slice(0, -1), id)}
                      >
                        Undo hour
                      </button>
                    )}
                  </div>
                  <small>
                    Only matching reports unlock responses. Each decision advances an hour. A response costs
                    four production units next hour and may reduce waste for two hours. No case is changed.
                  </small>
                </article>
                <Comparison data={data} />
              </div>
              <Inquiry team={data.team} id={id} name={label} choose={pick} control={ref} disabled={loading} />
              <Records
                data={data}
                name={label}
                back={(n) => start(data.seed, data.choices.slice(0, n), id)}
              />
            </>
          )}
        </>
      )}
    </div>
  );
  return (
    <>
      {shift}
      {lab && (
        <div className="os" role="region" aria-label="Unscripted shift">
          <StrategyLab initial={run.seed} name={label} close={() => showLab(false)} />
        </div>
      )}
    </>
  );
}
