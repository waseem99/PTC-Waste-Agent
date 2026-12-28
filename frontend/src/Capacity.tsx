import { useState } from "react";
import { capacity, shortlist, withoutMachines } from "./constraints";
import type { WindowRange } from "./presentation";
import type { Row } from "./factory";
import type { Decision } from "./decision";

export function Capacity({ rows, range, initial }: { rows: Row[]; range: WindowRange; initial?: Decision }) {
  const [goal, target] = useState(String(initial?.goal ?? 3));
  const [strict, below] = useState(initial?.strict ?? true);
  const [cap, maximum] = useState(String(initial?.cap ?? 20));
  const [slots, limit] = useState(initial?.slots ?? rows.length);
  const [omit, exclude] = useState<string[]>(initial?.excluded ?? []);
  const valid = [goal, cap].every((s) => /^\d+(?:\.\d{1,2})?$/.test(s) && Number(s) <= 100);
  return (
    <section aria-label="Planning constraints">
      <h2>Capacity and trade-offs</h2>
      <p>Test a limit at fixed production or model lost output separately. No equipment commands.</p>
      <div className="decision-inputs">
        <label>
          Review slots
          <select value={slots} onChange={(e) => limit(Number(e.target.value))}>
            {rows.map((_, i) => (
              <option key={i}>{i + 1}</option>
            ))}
          </select>
        </label>
        <label>
          Waste target
          <select
            value={strict ? "strict" : "inclusive"}
            onChange={(e) => below(e.target.value === "strict")}
          >
            <option value="strict">Below</option>
            <option value="inclusive">At most</option>
          </select>
        </label>
        <label>
          Target waste (%)
          <input inputMode="decimal" value={goal} onChange={(e) => target(e.target.value)} />
        </label>
        <label>
          Maximum reduction per machine (%)
          <input inputMode="decimal" value={cap} onChange={(e) => maximum(e.target.value)} />
        </label>
      </div>
      <div className="plan-columns">
        <div>
          <h3>Target feasibility</h3>
          <p className="decision-copy" aria-live="polite">
            {valid
              ? capacity(rows, range, +goal, strict, +cap, slots)
              : "Use percentages from 0 to 100 with at most two decimal places."}
          </p>
        </div>
        <div>
          <h3>Investigation priority</h3>
          <p className="decision-copy">{shortlist(rows, range, slots)}</p>
        </div>
      </div>
      <h3>Model a machine going offline</h3>
      <div className="decision-tabs">
        {rows.map(({ machine: m }) => (
          <button
            key={m.id}
            aria-pressed={omit.includes(m.id)}
            onClick={() => exclude(omit.includes(m.id) ? omit.filter((x) => x !== m.id) : [...omit, m.id])}
          >
            Exclude {m.name}
          </button>
        ))}
      </div>
      <p className="decision-copy" aria-live="polite">
        {omit.length
          ? withoutMachines(rows, range, omit)
          : "Select equipment to remove both its production and waste from the calculation."}
      </p>
    </section>
  );
}
