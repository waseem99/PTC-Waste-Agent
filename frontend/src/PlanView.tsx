import { useState } from "react";
import { reviewPlan, spikes, spikeRule } from "./briefing";
import { total, type Row } from "./factory";
import { fmt, type WindowRange } from "./presentation";

export function PlanView({
  rows,
  range,
  initial,
  floor,
}: {
  floor: number;
  rows: Row[];
  range: WindowRange;
  initial?: number;
}) {
  const [cut, setCut] = useState(initial ?? 10);
  const result = reviewPlan(rows, range, cut);
  const maximum = total(rows, "units") || 1;
  return (
    <div className="review-plan">
      <div className="heading">
        <h2>Action plan</h2>
        <small>Equal weights · selected machines only</small>
      </div>
      <div className="plan-columns">
        <div>
          <h3>Review order</h3>
          {result.lines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
        {result.options.length > 0 && (
          <div>
            <h3>Compare alternatives</h3>
            <label>
              Waste reduction per scenario · {fmt(cut, true)}
              <input
                type="range"
                min="0"
                max="100"
                step="0.01"
                value={cut}
                onChange={(e) => setCut(Number(e.target.value))}
              />
            </label>
            <small>
              Independent illustrations at fixed output. Actual improvement requires verification.
            </small>
            <h4>Potential reduction as a share of group waste</h4>
            {result.options.map(({ label, saved, machine }, i) => (
              <div key={i} className="impact-row">
                <strong>{fmt((100 * saved) / maximum, true)}</strong>
                <meter
                  aria-label={machine + " share of group waste avoided"}
                  min={0}
                  max={maximum}
                  value={saved}
                />
                <span>{label}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      <h3>Hourly exception review</h3>
      <p>{spikeRule.replace("1 percentage point", floor + " percentage point" + (floor === 1 ? "" : "s"))}</p>
      {rows.map((row) => {
        const scan = spikes(row, range, floor);
        return (
          <details key={row.machine.id}>
            <summary>
              {row.machine.name} ·{" "}
              {scan.available ? scan.items.length + " flagged" : "Insufficient hourly evidence"}
            </summary>
            {scan.items.length ? (
              scan.items.map((s) => <p key={s}>{s}</p>)
            ) : (
              <p>
                {scan.available
                  ? "No upward spikes detected."
                  : "Check for seven consecutive complete hourly reports with positive production."}
              </p>
            )}
          </details>
        );
      })}
    </div>
  );
}
