import type { Row } from "./factory";
import { reconciled, spikes } from "./briefing";
import { date, fmt, type WindowRange } from "./presentation";

export const defaults = { floor: 1, stops: 2, repeat: 1 };
export type Settings = typeof defaults;

// Only whole reports can enter a daily total. Never prorate a crossing interval.
export function digest(rows: Row[], range: WindowRange) {
  if (!reconciled(rows, range))
    return "Daily summary unavailable. Check that every selected machine has complete reports.";
  const b = Date.parse(range.end),
    a = Math.max(Date.parse(range.start), Math.floor((b - 1) / 86400000) * 86400000);
  const summaries = rows.map((r) => {
    const data = r.k!.reports.filter((h) => Date.parse(h.starts_at) >= a && Date.parse(h.ends_at) <= b);
    return {
      name: r.machine.name,
      w: data.reduce((n, h) => n + h.waste, 0),
      p: data.reduce((n, h) => n + h.production, 0),
      covered: data.reduce((n, h) => n + Date.parse(h.ends_at) - Date.parse(h.starts_at), 0),
    };
  });
  if (summaries.some((s) => !s.p || s.covered !== b - a))
    return "Daily summary unavailable. Check production and UTC boundaries.";
  const waste = summaries.reduce((n, s) => n + s.w, 0),
    production = summaries.reduce((n, s) => n + s.p, 0);
  const max = Math.max(...summaries.map((s) => s.w));
  return (
    date(new Date(a).toISOString()) +
    " – " +
    date(range.end) +
    (b - a < 86400000 ? " · partial day" : "") +
    "\n" +
    fmt(waste) +
    " waste / " +
    fmt(production) +
    " produced · " +
    fmt((waste * 100) / production, true) +
    (max
      ? "\nLargest waste count · " +
        summaries
          .filter((s) => s.w === max)
          .map((s) => s.name)
          .join(", ") +
        " (" +
        fmt(max) +
        ")"
      : "")
  );
}

type Props = {
  rows: Row[];
  range: WindowRange;
  settings: Settings;
  set: (s: Settings) => void;
  history: Record<string, number | null>;
  inspect: () => void;
};
export function Monitor({ rows, range, settings, set, history, inspect }: Props) {
  const alerts = rows.map((row) => {
    const signal = spikes(row, range, settings.floor);
    const stops = row.values.stops,
      repeats = history[row.machine.id];
    const active = [
      signal.items.length
        ? signal.items.length + (signal.items.length === 1 ? " upward waste spike" : " upward waste spikes")
        : "",
      stops != null && stops >= settings.stops ? stops + (stops === 1 ? " stop" : " stops") : "",
      repeats != null && repeats >= settings.repeat
        ? repeats + (repeats === 1 ? " linked recurrence" : " linked recurrences")
        : "",
    ].filter(Boolean);
    const unavailable = [
      !signal.available ? "hourly spike history" : "",
      stops == null ? "stop coverage" : "",
      repeats == null ? "recurrence history" : "",
    ].filter(Boolean);
    return { name: row.machine.name, active, unavailable, latest: signal.items.at(-1) };
  });
  const affected = alerts.filter((x) => x.active.length);
  return (
    <section className="daily-review" aria-label="Automatic management summary">
      <div>
        <h3>Latest UTC day</h3>
        <p>{digest(rows, range)}</p>
      </div>
      <div>
        <h3>
          Review alerts · {affected.length} of {rows.length} machines flagged
        </h3>
        <small>Applied period for stops and hourly spikes. Recurrences cover all dates.</small>
        <div aria-live="polite">
          {alerts.map((a) =>
            a.active.length || a.unavailable.length ? (
              <p key={a.name}>
                <b>{a.name}</b>
                {a.active.map((line) => " · " + line)}
                {a.latest && " · Latest " + a.latest}
                {a.unavailable.length ? " · Unavailable or pending — " + a.unavailable.join(", ") : ""}
              </p>
            ) : null,
          )}
        </div>
        {affected.length > 0 && (
          <button className="link" onClick={inspect}>
            Review evidence
          </button>
        )}
        <details>
          <summary>Configure review alerts</summary>
          <p>
            Local to this selection. No production thresholds change. Spikes must also exceed three median
            absolute deviations over six prior hours.
          </p>
          <div className="decision-inputs">
            {(
              [
                ["floor", "Minimum spike (pp)", [0.25, 0.5, 1, 2, 3, 5]],
                ["stops", "Stops at least", [1, 2, 3, 4, 5, 10]],
                ["repeat", "Recurrences at least", [1, 2, 3, 4, 5, 10]],
              ] as const
            ).map(([key, label, options]) => (
              <label key={key}>
                {label}
                <select
                  value={settings[key]}
                  onChange={(e) => set({ ...settings, [key]: Number(e.target.value) })}
                >
                  {options.map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            ))}
            <button className="secondary" onClick={() => set(defaults)}>
              Reset review alerts
            </button>
          </div>
        </details>
      </div>
    </section>
  );
}
