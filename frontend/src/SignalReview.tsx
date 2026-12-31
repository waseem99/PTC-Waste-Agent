import { useState } from "react";
import { BellRing, Check, SlidersHorizontal } from "lucide-react";
export type Bands = {
  quality_warning: number;
  quality_critical: number;
  stop_warning: number;
  stop_critical: number;
};
export const defaults: Bands = {
  quality_warning: 4,
  quality_critical: 6,
  stop_warning: 0,
  stop_critical: 1,
};
type CheckResult = {
  metric: "stop_count" | "quality_defect_percent";
  severity: "warning" | "critical" | null;
  value: number | null;
  status: string;
  warning: number;
  critical: number;
};
type Alert = CheckResult & {
  key: string;
  start: string;
  end: string;
  agent: string;
  hypothesis: string;
  action: string;
  followup: string;
  after: (number | null)[];
};
export type Signals = {
  notifications: Alert[];
  windows: { checks: CheckResult[] }[];
};
const stamp = (iso: string) => iso.slice(11, 16);
const metric = (n: CheckResult) =>
  n.metric === "stop_count" ? "Unplanned stops" : "Quality defects";
const value = (n: CheckResult, v: number | null) =>
  v == null
    ? "Pending"
    : n.metric === "stop_count"
      ? String(Number(v))
      : Number(v).toFixed(2) + "%";
const fields: [keyof Bands, string][] = [
  ["quality_warning", "Quality warning (%)"],
  ["quality_critical", "Quality critical (%)"],
  ["stop_warning", "Stop warning"],
  ["stop_critical", "Stop critical"],
];
export function SignalReview({
  signals,
  label,
  bands,
  apply,
  inspect,
}: {
  signals: Signals;
  label: string;
  bands: Bands;
  apply: (b: Bands) => void;
  inspect: () => void;
}) {
  const [selected, select] = useState("");
  const [error, setError] = useState("");
  const [seen, mark] = useState<string[]>([]);
  const [simulated, simulate] = useState<string[]>([]);
  const list = signals.notifications;
  const held = signals.windows
    .flatMap((w) => w.checks)
    .filter((t) => t.status === "suppressed").length;
  const active = list.find((n) => n.key === selected) ?? list[0];
  return (
    <article className="signal" aria-label="Specialist alerts">
      <h3>
        <BellRing size={17} /> {label} · Specialist alerts{" "}
        <small aria-live="polite">
          {list.filter((n) => !seen.includes(n.key)).length} unread
        </small>
      </h3>
      <p>
        Training inbox · {list.filter((n) => n.severity === "critical").length}{" "}
        critical · {list.filter((n) => n.severity === "warning").length} warning
        · {held} checks held
      </p>
      <details>
        <summary>
          <SlidersHorizontal size={15} /> Adjust training limits
        </summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const b = Object.fromEntries(
              fields.map(([k]) => [k, Number(form.get(k))]),
            ) as Bands;
            if (
              b.stop_warning >= b.stop_critical ||
              b.quality_warning >= b.quality_critical
            ) {
              setError("Critical must be higher than warning.");
              return;
            }
            setError("");
            apply(b);
          }}
        >
          <p>
            Triggers strictly above each limit. These examples apply only to{" "}
            {label} in this rehearsal. Administration manages shared demo
            targets.
          </p>
          <div className="signal-fields">
            {fields.map(([key, text]) => (
              <label key={key}>
                {text}
                <input
                  type="number"
                  name={key}
                  min={0}
                  max={100}
                  step={key.startsWith("stop") ? 1 : 0.01}
                  required
                  defaultValue={bands[key]}
                />
              </label>
            ))}
          </div>
          {error && <p role="alert">{error}</p>}
          <button>Apply to {label}</button>
        </form>
      </details>
      {active ? (
        <div className="signal-grid">
          <div className="signal-list">
            {list.map((n) => (
              <button
                type="button"
                key={n.key}
                data-level={n.severity}
                aria-pressed={active.key === n.key}
                onClick={() => select(n.key)}
              >
                <span>
                  {stamp(n.start)} · {n.severity}{" "}
                  {seen.includes(n.key) && (
                    <Check aria-label="Acknowledged" size={14} />
                  )}
                </span>
                <b>
                  {metric(n)} · {value(n, n.value)}
                </b>
              </button>
            ))}
          </div>
          <div className="signal-info" aria-live="polite">
            <b>
              Vanguard → {active.agent} · {stamp(active.start)}–
              {stamp(active.end)} UTC
            </b>
            <p>
              {value(active, active.value)} observed · Warning above{" "}
              {value(active, active.warning)} · Critical above{" "}
              {value(active, active.critical)}
            </p>
            <p>
              <b>Possible explanation</b> · {active.hypothesis}
            </p>
            <p>
              <b>Recommended check</b> · {active.action}
            </p>
            <button
              type="button"
              disabled={seen.includes(active.key)}
              onClick={() => mark([...seen, active.key])}
            >
              {seen.includes(active.key) ? "Acknowledged" : "Acknowledge alert"}
            </button>
            <button type="button" onClick={inspect}>
              Inspect layout
            </button>
            {!simulated.includes(active.key) ? (
              <button
                type="button"
                onClick={() => simulate([...simulated, active.key])}
              >
                Simulate follow-up
              </button>
            ) : (
              <>
                <h4>{active.followup}</h4>
                <p>
                  Next two windows ·{" "}
                  {[0, 1]
                    .map((i) => value(active, active.after[i] ?? null))
                    .join(" / ")}
                  . Both must return within the warning limit. No automatic
                  closure.
                </p>
              </>
            )}
          </div>
        </div>
      ) : (
        <p>
          {held
            ? "Incomplete checks are held."
            : "All monitored windows are within the example limits."}
        </p>
      )}
      <small>
        Each alert represents one metric in one window. Acknowledgements reset
        when you leave this rehearsal.
      </small>
    </article>
  );
}
