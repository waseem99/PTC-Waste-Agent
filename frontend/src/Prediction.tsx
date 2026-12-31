import type { Line } from "./Team";
import type { Plan, Memory, Step } from "./inquiry";
import "./prediction.css";

type Model = "pace" | "flat" | "peers";
export type Estimate = {
  method: Model;
  value: number;
  interval: [number, number] | null;
  basis: "within_shift" | "simulation";
  samples: number;
  errors: Partial<Record<Model, number | null>>;
  calibration: number;
  peers: number | null;
  guard?: number;
  signal?: "review" | "watch" | "below";
};
export type Review = {
  active: boolean;
  status: string;
  reason: string;
  question: string;
  challenge: string;
  conclusion: string;
  gaps: string[];
  hypotheses: { tag: string; basis: string; matched: number; latest: boolean; lead: boolean }[];
  options: {
    tag: string;
    now: number;
    wait: number;
    samples: number;
    hours: number;
    cost: number | null;
    paired?: { trials: number; improved: number; saved: number } | null;
  }[];
};
const names = { pace: "Recent pace", flat: "Flat rate", peers: "Similar shifts" };
const percent = (x: number) => x.toFixed(2) + "%";
export const selected = (l: Line) => l.decision.estimate?.value ?? l.forecast;
export function projectionText(l: Line) {
  const e = l.decision.estimate;
  if (!e) return l.remaining ? "Need three complete hours." : "Shift complete.";
  return (
    "Shift end " +
    percent(e.value) +
    " · " +
    names[e.method] +
    ". " +
    (e.interval
      ? "90% target range " +
        e.interval.map(percent).join(" to ") +
        ". " +
        e.calibration +
        " calibration shifts. " +
        (e.signal === "watch"
          ? "Watch and verify the next sample."
          : e.signal === "review"
            ? "Review shift-end risk now."
            : "")
      : "Limited evidence. No calibrated range for this line.")
  );
}

export function responseText(p: Plan, m: Memory, step: Step | undefined, current: string) {
  const r = p.review;
  if (!r || m.referral || m.paused || m.finding || !p.routes.length || m.tag)
    return (
      current +
      (step && !m.paused && !m.referral && !m.finding
        ? " " + step.prior + " verified improvements in this scope."
        : "")
    );
  const o = r.options[0];
  return (
    r.conclusion +
    (o?.paired
      ? " " +
        o.paired.improved +
        " of " +
        o.paired.trials +
        " paired trials improved. The mean saving was " +
        o.paired.saved +
        " units in the next hour."
      : "") +
    (o
      ? " At a hypothetical 20% reduction over " +
        o.hours +
        "h, " +
        o.tag +
        " saves " +
        o.now +
        " waste units now or " +
        o.wait +
        " if delayed an hour. " +
        (o.cost === null ? "Production cost unknown." : "A response costs " + o.cost + " output units.")
      : "")
  );
}

export function Prediction({
  line,
  plan,
  memory,
  steps,
  current,
}: {
  line: Line;
  plan: Plan;
  memory: Memory;
  steps: Step[];
  current: string;
}) {
  const r = plan.review,
    e = line.decision.estimate;
  if (!r) return null;
  const restricted = memory.paused || memory.referral || memory.finding || !!memory.tag;
  const check = restricted ? current : r.conclusion;
  const choices = restricted ? [] : r.options;
  return (
    <section className="pr-review" aria-label="Automatic evidence review">
      <div className="pr-summary">
        <div>
          <small>{r.active ? "AGENTS REVIEWED" : "ON WATCH"}</small>
          <b>{r.reason}</b>
        </div>
        {e && (
          <div>
            <small>SHIFT END · {names[e.method]}</small>
            <b>
              {percent(e.value)}{" "}
              <span>
                {e.interval ? e.interval.map(percent).join(" – ") + " · 90% target" : "Limited evidence"}
              </span>
            </b>
          </div>
        )}
      </div>
      <details>
        <summary>Why this decision?</summary>
        <div className="pr-columns">
          <div>
            <b>Waste · shift outlook</b>
            <p>{projectionText(line)}</p>
            {e && (
              <>
                <p>
                  {e.basis === "simulation"
                    ? e.samples + " validation shifts · " + e.peers + " similar training shifts"
                    : e.samples + " earlier one-hour checks on this shift"}
                </p>
                {e.samples > 0 && (
                  <p>
                    Average error in percentage points ·{" "}
                    {Object.entries(e.errors)
                      .map(([k, v]) => names[k as Model] + " " + v?.toFixed(2))
                      .join(" / ")}
                  </p>
                )}
                {e.guard !== undefined && (
                  <p>
                    Review threshold check · {percent(e.guard)} after allowing for half the error margin.
                    Actual breaches take priority.
                  </p>
                )}
              </>
            )}
          </div>
          <div>
            <b>Quality · evidence check</b>
            <p>{r.challenge}</p>
            {r.hypotheses.map((h) => (
              <div className="pr-fact" key={h.tag}>
                <strong>{h.tag}</strong>
                <span>
                  {h.basis} · {h.matched} matching {h.matched === 1 ? "hour" : "hours"}
                </span>
              </div>
            ))}
            {!restricted && r.gaps.map((g) => <p key={g}>{g}</p>)}
          </div>
          <div>
            <b>Technical · next check</b>
            <p>{check}</p>
            {steps.length > 0 &&
              !memory.paused &&
              !memory.referral &&
              steps.map((s) => (
                <div className="pr-fact" key={s.action}>
                  <strong>{s.component}</strong>
                  <span>
                    {s.referred
                      ? "Referred"
                      : memory.excluded.includes(s.action)
                        ? "Excluded by observation"
                        : s.prior + " verified improvements"}
                  </span>
                </div>
              ))}
            {choices.map((o) => (
              <div key={o.tag}>
                {o.paired ? (
                  <p>
                    <strong>
                      {o.paired.improved} of {o.paired.trials} paired trials improved.
                    </strong>{" "}
                    Average next-hour saving · {o.paired.saved} waste units including unchanged runs.
                  </p>
                ) : (
                  <p>Comparable response history unavailable.</p>
                )}
                <p>
                  {o.tag} · If waste from this defect drops 20% over {o.hours}h at the pace of the last{" "}
                  {o.samples}h
                </p>
                <div className="pr-fact">
                  <span>Saved now / after 1h</span>
                  <strong>
                    {o.now} / {o.wait} units
                  </strong>
                </div>
                <p>
                  {o.cost === null
                    ? "Production cost unknown."
                    : "Response cost · " + o.cost + " output units next hour."}{" "}
                  Observing costs zero and assumes no improvement.
                </p>
              </div>
            ))}
          </div>
        </div>
      </details>
    </section>
  );
}
