import { useEffect, useState } from "react";
import {
  Activity,
  ShieldCheck,
  AlertTriangle,
  CheckCircle2,
  History,
} from "lucide-react";
import {
  SignalReview,
  defaults,
  type Bands,
  type Signals,
} from "./SignalReview";
import "./intake.css";

const scenarios = {
  complete: "Complete delivery",
  missing: "Missing report",
  recovered: "Late arrival",
  invalid: "Invalid file",
  persistent: "No improvement",
  sparse: "Sparse history",
};
type Mode = keyof typeof scenarios;
type Waste = { production: number; waste: number; rate: number | null };
type Quality = {
  sample: number;
  defects: number;
  rate: number | null;
  a_rate: number | null;
  b_rate: number | null;
  a: number;
  b: number;
};
type Stop = {
  stops: number | null;
  planned_stop_seconds: number | null;
  unplanned_stop_seconds: number | null;
  running_seconds: number | null;
  mtbf_hours: number | null;
};
type Line = {
  quality: Quality | null;
  waste: Waste | null;
  stops: { overall: Stop };
  forecast: {
    estimate: number;
    days: number;
    error: number;
    holdouts: number;
  } | null;
  quarters: Line["hours"];
  decision: string;
  reason: string;
  agents: string[];
  hours: {
    start: string;
    waste: Waste | null;
    quality: Quality | null;
    stop: Stop;
  }[];
};
type Intake = {
  lines: Record<string, Line>;
  signals: Signals;
  alerts: { job: string; reason: string; start: string }[];
  feeds: {
    name: string;
    expected: number;
    received: number;
    latest: string | null;
    missing: string[];
  }[];
  audit: { job: string; attempt: number; status: string }[];
};
const pct = (n?: number | null) => (n == null ? "Pending" : n.toFixed(2) + "%");
const duration = (n: number | null) => (n == null ? "-" : n / 60 + " min");
const names = ["Waste", "Quality", "Technical"];
const stamp = (t: string) => t.slice(11, 16);
const profiles = new Map<string, Bands>();
export function IntakeReview({
  id,
  label,
  open,
  inspect,
}: {
  id: string;
  label: string;
  open?: () => void;
  inspect: () => void;
}) {
  const [minutes, interval] = useState(60);
  const [version, recompute] = useState(0);
  const bands = profiles.get(id) ?? defaults;
  const [mode, change] = useState<Mode>("complete");
  const params = new URLSearchParams({
    machine: id,
    scenario: mode,
    minutes: String(minutes),
  });
  for (const [k, v] of Object.entries(bands)) params.set(k, String(v));
  const query = params.toString();
  const [record, set] = useState<{ query: string; value?: Intake }>();
  const [count, refresh] = useState(0);
  useEffect(() => {
    const ctl = new AbortController();
    fetch("/api/v1/studio/intake?" + query, {
      signal: ctl.signal,
      cache: "no-store",
      credentials: "same-origin",
      redirect: "error",
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((value) => {
        if (!ctl.signal.aborted) set({ query, value });
      })
      .catch(() => {
        if (!ctl.signal.aborted) set({ query });
      });
    return () => ctl.abort();
  }, [query, count, version]);
  const data = record?.query === query ? record.value : undefined;
  const line = data?.lines[id];
  const stop = line?.stops.overall;
  const q = line?.quality;
  const p = line?.forecast;
  return (
    <section className="intake" aria-label="Report intake">
      <div className="in-head">
        <div>
          <span className="in-cap">
            Integration rehearsal · Synthetic files
          </span>
          <h2>{label} / Report intake</h2>
          <p>
            Separate training window · 10:00–13:00 UTC · No live connection or
            case changes
          </p>
        </div>
        <label>
          Delivery scenario
          <select
            value={mode}
            onChange={(e) => {
              set(undefined);
              change(e.target.value as Mode);
            }}
          >
            {Object.entries(scenarios).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div
        role="group"
        className="signal-clock"
        aria-label="Reporting interval"
      >
        {[60, 15].map((m) => (
          <button
            key={m}
            aria-pressed={minutes === m}
            onClick={() => {
              if (minutes !== m) {
                set(undefined);
                interval(m);
              }
            }}
          >
            {m} min
          </button>
        ))}
        <small>UTC · Generated intervals · Delivery schedule unchanged</small>
      </div>
      {!data || !line || !stop ? (
        <p role="status">
          {!record ? (
            "Checking reports…"
          ) : (
            <>
              Report review unavailable.{" "}
              <button
                onClick={() => {
                  set(undefined);
                  refresh((x) => x + 1);
                }}
              >
                Retry
              </button>
            </>
          )}
        </p>
      ) : (
        <>
          <div className="in-feeds">
            {data.feeds.map((f) => (
              <div key={f.name} data-gap={!!f.missing.length}>
                {f.missing.length ? (
                  <AlertTriangle size={16} />
                ) : (
                  <CheckCircle2 size={16} />
                )}{" "}
                <b>{f.name}</b>
                <strong>
                  {f.received} / {f.expected}
                </strong>
                <small>
                  {f.missing.length
                    ? "Missing " + f.missing.map(stamp).join(", ")
                    : f.name === "history"
                      ? p
                        ? p.days + " daily samples"
                        : "Insufficient history"
                      : "Through " + (f.latest ? stamp(f.latest) : "—")}
                </small>
              </div>
            ))}
          </div>
          {data.alerts.map((x) => (
            <p className="in-notice" role="alert" key={x.job}>
              {x.reason} · {x.job.split("_")[0]} starting {stamp(x.start)} UTC.
              Totals held for this feed.
            </p>
          ))}
          {mode === "recovered" && (
            <p className="in-ok">
              Late report recovered on the next collection. Duplicate replay
              ignored.
            </p>
          )}
          <SignalReview
            key={query}
            signals={data.signals}
            label={label}
            bands={bands}
            inspect={inspect}
            apply={(b) => {
              profiles.set(id, b);
              set(undefined);
              recompute(version + 1);
            }}
          />
          <article
            className="in-verdict"
            data-wait={line.decision !== "Independent review required"}
          >
            <div>
              <ShieldCheck size={21} />
              <h3 role="status">Hourly trend · {line.decision}</h3>
            </div>
            <p>
              Hourly waste and quality comparison · {line.reason} Specialist
              alerts are checked separately against the selected limits.
            </p>
            <div className="in-agents">
              {line.agents.map((a, i) => (
                <p key={i}>
                  <b>{names[i]}</b>
                  {a}
                </p>
              ))}
            </div>
            {open && (
              <button onClick={open}>Review checks in Action library</button>
            )}
            {open && (
              <small>
                {" "}
                Select a defect manually. Training records stay separate.
              </small>
            )}
          </article>
          <article>
            <h3>
              <Activity size={17} />
              {minutes === 15
                ? "Quarter-hour detail and shift total"
                : "Baseline and two follow-up hours"}
            </h3>
            <div className="in-table">
              <table>
                <thead>
                  <tr>
                    <th>UTC</th>
                    <th>Waste / made</th>
                    <th>Defects / sample</th>
                    <th>Stops</th>
                  </tr>
                </thead>
                <tbody>
                  {(minutes === 15 ? line.quarters : line.hours).map((h) => (
                    <tr key={h.start}>
                      <th>{stamp(h.start)}</th>
                      <td>
                        {pct(h.waste?.rate)}
                        <small>
                          {h.waste &&
                            h.waste.waste + " / " + h.waste.production}
                        </small>
                      </td>
                      <td>
                        {pct(h.quality?.rate)}
                        <small>
                          {h.quality &&
                            h.quality.defects + " / " + h.quality.sample}
                        </small>
                      </td>
                      <td>{h.stop.stops ?? "—"}</td>
                    </tr>
                  ))}
                  <tr>
                    <th>Overall</th>
                    <td>{pct(line.waste?.rate)}</td>
                    <td>{pct(q?.rate)}</td>
                    <td>{stop.stops ?? "—"}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p>
              Provisional quality rate · Mutually exclusive A and B defects
              divided by inspected units.{" "}
              {q
                ? "A " +
                  q.a +
                  " (" +
                  pct(q.a_rate) +
                  ") · B " +
                  q.b +
                  " (" +
                  pct(q.b_rate) +
                  ") · Sample " +
                  q.sample
                : "Waiting for every quarter hour."}
            </p>
            <p>
              One continuous unplanned stop counts in each affected interval and
              once overall. Running {duration(stop.running_seconds)} · Planned{" "}
              {duration(stop.planned_stop_seconds)} · Unplanned{" "}
              {duration(stop.unplanned_stop_seconds)} · MTBF{" "}
              {stop.mtbf_hours == null
                ? "—"
                : stop.mtbf_hours.toFixed(2) + " h"}
            </p>
          </article>
          <article>
            <h3>
              <History size={17} />
              Next hour · 13:00–14:00 UTC
            </h3>
            {p ? (
              <p>
                <b>{pct(p.estimate)} projected waste</b> · Last seven comparable
                hours from {p.days} simulated days. Mean absolute error{" "}
                {p.error.toFixed(2)} percentage points across {p.holdouts}{" "}
                historical checks.
              </p>
            ) : (
              <p>
                Forecast withheld. At least 14 consecutive comparable days and
                complete current waste readings are required.
              </p>
            )}
          </article>
          <details>
            <summary>Collection log · {data.audit.length} events</summary>
            {data.audit.map((a, i) => (
              <p key={i}>
                <b>{a.status}</b> · {a.job} · Attempt {a.attempt}
              </p>
            ))}
          </details>
        </>
      )}
    </section>
  );
}
