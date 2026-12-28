import { useEffect, useState } from "react";
import { ArrowLeft, Pause, Play, Shuffle } from "lucide-react";
import { request } from "./auth";
import "./strategy-lab.css";

const strategies = {
  observe: ["Observe", "Track corroborated signals throughout the shift. Never respond."],
  immediate: ["Immediate", "Respond to the largest eligible defect count each hour."],
  sustained: ["Sustained", "Require two consecutive signals and allow two reports for follow-up."],
  coordinated: [
    "Coordinated",
    "Prioritize shared and returning signals. Confirm intermittent spikes and allow two follow-up reports.",
  ],
};
type Policy = keyof typeof strategies;
const policies = Object.keys(strategies) as Policy[];
type Pair = [string, string];
type Name = (id: string) => string;
type Frame = {
  hour: number;
  end: string;
  late: boolean;
  recovered: boolean;
  recoveredQuality: Record<string, Record<string, number>> | null;
  reason: string;
  action: Pair | null;
  outcome?: string;
  marginal?: number;
  lines: Record<
    string,
    { id: string; p: number; w: number; tags: Record<string, number>; quality: Record<string, number> | null }
  >;
  diagnoses: Pair[];
  eligible: Pair[];
  shared: string[];
  multiple: string[];
  returning: Pair[];
  intermittent: Pair[];
};
type Score = {
  production: number;
  waste: number;
  rate: number;
  diagnosed: number;
  missed: number;
  latency: number | null;
  false_signals: number;
  responses: number;
  unnecessary: number;
  ineffective: number;
  avoided: number;
  cost: number;
};
type Audit = { line: string; tag: string; start: number; end: number; found: number | null };
type Shift = {
  version: string;
  seed: number;
  runs: Record<Policy, { frames: Frame[]; audit: Audit[]; score: Score }>;
};
type Suite = {
  version: string;
  count: number;
  first: number;
  scores: Record<Policy, Score>;
  examples: Record<string, { seed: number; value: number }>;
};

function Replay({ shift, policy, name }: { shift: Shift; policy: Policy; name: Name }) {
  const [at, seek] = useState(0),
    [playing, play] = useState(false);
  const { frames, audit } = shift.runs[policy];
  const f = frames[at];
  const show = (n: number) => {
    play(false);
    seek(n);
  };
  useEffect(() => {
    if (!playing) return;
    if (at === 7) {
      play(false);
      return;
    }
    const next = window.setTimeout(() => seek(at + 1), 2500);
    return () => window.clearTimeout(next);
  }, [at, playing]);
  const label = ([eq, tag]: Pair) => name(eq) + " · " + tag;
  const list = (p: Pair[]) => p.map(label).join(", ") || "None";
  const lines = Object.keys(f.lines);
  return (
    <>
      <article className="sr-replay">
        <div className="sr-head">
          <div>
            <small>DECISION REPLAY · SEED {shift.seed}</small>
            <h3>
              Hour {f.hour} of 8 · {f.end.slice(11, 16)} UTC
            </h3>
          </div>
          <button
            onClick={() => {
              if (!playing && at === 7) seek(0);
              play(!playing);
            }}
          >
            {playing ? <Pause size={14} /> : <Play size={14} />}
            {playing ? "Pause replay" : "Play shift"}
          </button>
        </div>
        <div className="sr-grid" role="group" aria-label="Hourly signals by machine">
          <span>Machine</span>
          {frames.map((x, i) => (
            <button
              key={i}
              aria-pressed={at === i}
              aria-label={"Review hour " + x.hour}
              onClick={() => show(i)}
            >
              {x.hour}
            </button>
          ))}
          {lines.map((eq) => (
            <div key={eq} className="sr-row">
              <span>{name(eq)}</span>
              {frames.map((x, i) => {
                const signals = x.diagnoses
                  .filter(([line]) => line === eq)
                  .map(([, tag]) => tag.slice(-1))
                  .join("");
                const acted = x.action?.[0] === eq;
                return (
                  <button
                    key={i}
                    aria-label={
                      name(eq) +
                      " hour " +
                      x.hour +
                      " · " +
                      (x.late ? "Pending" : signals || "No diagnosis") +
                      (acted ? " · Simulated response" : "")
                    }
                    data-response={acted}
                    data-signal={!!signals}
                    data-current={at === i}
                    onClick={() => show(i)}
                  >
                    {x.late ? "?" : signals || "–"}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
        <small>
          A / B · defect signals　 AB · both　 ? · inspection delayed　 <strong>Teal · response</strong>
        </small>
        <div className="sr-call" role="status">
          <b>{f.action ? "Simulated response · " + label(f.action) : "Observe only"}</b>
          <p>
            {f.recovered && "Prior quality report recovered. "}
            {f.reason}
          </p>
          {!!f.shared.length && (
            <p>Shared across machines · {f.shared.join(", ")}. Check each machine separately.</p>
          )}
          {!!f.multiple.length && <p>Multiple defects · {f.multiple.map(name).join(", ")}</p>}
          {!!f.returning.length && <p>Returning · {list(f.returning)}</p>}
          {!!f.intermittent.length && <p>Intermittent · {list(f.intermittent)}</p>}
        </div>
        <details
          onToggle={(e) => {
            if (e.currentTarget.open) play(false);
          }}
        >
          <summary>Hour {f.hour} evidence and response review</summary>
          <p>Supported routes · {list(f.eligible)}</p>
          {lines.map((eq) => {
            const row = f.lines[eq];
            return (
              <div className="sr-evidence" key={eq}>
                <b>
                  {name(eq)} · {row.w} waste / {row.p} produced
                </b>
                <p>
                  D-A / D-B waste · {row.tags["D-A"]} / {row.tags["D-B"]}　 Inspections ·{" "}
                  {row.quality ? row.quality["D-A"] + " / " + row.quality["D-B"] : "Pending"}
                </p>
                {f.recoveredQuality && (
                  <p>
                    Delayed H{at} inspections · {f.recoveredQuality[eq]["D-A"]} /{" "}
                    {f.recoveredQuality[eq]["D-B"]}
                  </p>
                )}
                <small>{row.id}</small>
              </div>
            );
          })}
          {f.action && (
            <p>
              After-shift assessment · {f.outcome}. Removing only this response changes waste by {f.marginal}{" "}
              units over the next two reports or until shift end. Effects can overlap.
            </p>
          )}
        </details>
      </article>
      <details
        className="sr-audit"
        onToggle={(e) => {
          if (e.currentTarget.open) play(false);
        }}
      >
        <summary>After-shift audit · {audit.length} simulated incidents</summary>
        <p>Hidden fault labels are available for scoring only. Open a report to investigate a miss.</p>
        {audit.map((a, i) => (
          <button key={i} onClick={() => show((a.found ?? a.start) - 1)}>
            <span>
              {name(a.line)} · {a.tag} · H{a.start}–{a.end}
            </span>
            <b data-miss={!a.found}>{a.found ? "Detected H" + a.found : "Missed"}</b>
          </button>
        ))}
      </details>
    </>
  );
}

function Comparison({ seed, name, load }: { seed: number | null; name: Name; load: (n: number) => void }) {
  const [result, set] = useState<Shift | Suite>(),
    [error, fail] = useState(false),
    [attempt, retry] = useState(0);
  const [policy, select] = useState<Policy>("coordinated");
  useEffect(() => {
    let active = true;
    request<Shift | Suite>(seed === null ? "/studio/strategy-benchmark" : "/studio/strategy-lab?seed=" + seed)
      .then((r) => {
        if (
          r.version !== "paired-v1" ||
          (seed === null
            ? !("scores" in r) || !policies.every((k) => r.scores[k])
            : !("runs" in r) ||
              r.seed !== seed ||
              !policies.every((k) => r.runs[k]?.frames.length === 8 && r.runs[k]?.score))
        )
          throw Error();
        if (active) set(r);
      })
      .catch(() => {
        if (active) fail(true);
      });
    return () => {
      active = false;
    };
  }, [seed, attempt]);
  if (error)
    return (
      <p role="alert">
        Comparison unavailable.{" "}
        <button
          onClick={() => {
            fail(false);
            retry((n) => n + 1);
          }}
        >
          Retry comparison
        </button>
      </p>
    );
  if (!result)
    return (
      <p role="status">
        {seed ? "Running four simulated shifts…" : "Comparing strategies on reserved shifts…"}
      </p>
    );
  const score = (p: Policy) => ("runs" in result ? result.runs[p].score : result.scores[p]);
  const s = score(policy);
  return (
    <>
      <small>
        {"runs" in result
          ? "COMPLETED SHIFT · SEED " + result.seed
          : result.count +
            " RESERVED SHIFTS · SEEDS " +
            result.first +
            "–" +
            (result.first + result.count - 1)}{" "}
        · {s.diagnosed + s.missed} INCIDENTS
      </small>
      <div className="sr-cards" role="group" aria-label="Strategy comparison">
        {policies.map((p) => {
          const v = score(p);
          return (
            <button
              key={p}
              aria-pressed={p === policy}
              aria-label={strategies[p][0]}
              aria-describedby={"sr-" + p}
              onClick={() => select(p)}
            >
              <b>{strategies[p][0]}</b>
              <div className="sr-score" id={"sr-" + p}>
                <strong>{v.rate.toFixed(2)}%</strong>
                <small>Waste rate</small>
                <span>{v.avoided} waste units avoided</span>
                <span>{v.missed} missed incidents</span>
                <span>{v.unnecessary} unnecessary responses</span>
              </div>
            </button>
          );
        })}
      </div>
      <div className="sr-description">
        <b>{strategies[policy][0]}</b> · {strategies[policy][1]}
      </div>
      <div className="sr-facts">
        <span>
          Mean diagnosis<b>{s.latency === null ? "Unavailable" : s.latency.toFixed(2) + " h"}</b>
        </span>
        <span>
          Detected
          <b>
            {s.diagnosed} / {s.diagnosed + s.missed}
          </b>
        </span>
        <span>
          Responses<b>{s.responses}</b>
        </span>
        <span>
          Production lost<b>{s.cost} units</b>
        </span>
      </div>
      <details className="sr-def">
        <summary>How the scores are calculated</summary>
        <p>
          {s.waste} waste units / {s.production} produced. Waste avoided and production lost compare the same
          shifts against observation alone. These are simulated differences.
        </p>
        <p>
          Each incident counts once. Diagnosis time runs from onset to the first matching report, including
          the first hour. Misses are excluded. {s.false_signals} line and defect signals had no matching
          incident.
        </p>
        <p>
          {s.ineffective} responses had no added waste reduction, including {s.unnecessary} unnecessary
          responses with no matching fault continuing into the next hour.
        </p>
      </details>
      {"runs" in result ? (
        <Replay key={policy} shift={result} policy={policy} name={name} />
      ) : (
        <>
          <h3>Explore coordinated strategy examples</h3>
          <div className="sr-examples">
            {Object.entries(result.examples).map(([kind, e]) => (
              <button key={kind} onClick={() => load(e.seed)}>
                {e.value} {kind} · Replay seed {e.seed}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function StrategyLab({ initial, name, close }: { initial: number; name: Name; close: () => void }) {
  const [seed, set] = useState(initial),
    [input, edit] = useState(String(initial)),
    [suite, toggle] = useState(false);
  const valid = /^[1-9]\d{0,5}$/.test(input);
  const load = (n: number) => {
    toggle(false);
    set(n);
    edit(String(n));
  };
  return (
    <section className="sr" aria-label="Strategy lab">
      <div className="sr-head">
        <h2>Strategy lab</h2>
        <button onClick={close}>
          <ArrowLeft size={15} />
          Back to open shift
        </button>
      </div>
      <p>
        Four autonomous strategies run on identical simulated faults. This separate exercise cannot change a
        case or control equipment.
      </p>
      <div className="os-controls">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) load(Number(input));
          }}
        >
          <label>
            Seed{" "}
            <input
              aria-label="Strategy seed"
              inputMode="numeric"
              maxLength={6}
              value={input}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
          <button disabled={!valid}>Run comparison</button>
        </form>
        <button onClick={() => load(((seed + Math.floor(Math.random() * 999998)) % 999999) + 1)}>
          <Shuffle size={14} />
          New scenario
        </button>
        <button aria-pressed={suite} onClick={() => toggle(!suite)}>
          {suite ? "Single scenario" : "Reserved shifts"}
        </button>
      </div>
      {!valid && <p>Enter a seed from 1 to 999999.</p>}
      <Comparison key={suite ? "suite" : seed} seed={suite ? null : seed} name={name} load={load} />
    </section>
  );
}
