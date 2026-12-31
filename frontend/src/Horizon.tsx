import { useEffect, useState } from "react";
import { readRows, type Row } from "./factory";
import { training, pct119 as pct } from "./coordination";
import type { Equipment } from "./main";
import type { Team } from "./Team";
import { date } from "./presentation";

const H = 3600000;
export function hours(r: Row, end: string) {
  const start = Date.parse(end) - 24 * H;
  const reports = r.k?.reports || [],
    intervals = r.quality?.quality.intervals || [];
  return Array.from({ length: 24 }, (_, i) => {
    const a = start + i * H;
    const matches = reports.filter(
      (p) => Date.parse(p.starts_at) < a + H && Date.parse(p.ends_at) > a,
    );
    const p = matches[0];
    const waste =
      matches.length === 1 &&
      Date.parse(p.starts_at) === a &&
      Date.parse(p.ends_at) === a + H &&
      p.production > 0 &&
      p.waste >= 0 &&
      p.waste <= p.production &&
      reports.filter((v) => v.report_id === p.report_id).length === 1
        ? p
        : null;
    const qs = intervals.filter(
      (q) => Date.parse(q.start) >= a && Date.parse(q.start) < a + H,
    );
    const counts = qs.map((q) =>
      q.defects &&
      Object.values(q.defects).every((v) => Number.isSafeInteger(v) && v >= 0)
        ? Object.values(q.defects).reduce((x, y) => x + y, 0)
        : NaN,
    );
    const quality =
      qs.length === 4 &&
      qs.every(
        (q, n) =>
          Date.parse(q.start) === a + (n * H) / 4 &&
          counts[n] <= training.sample,
      )
        ? (100 * counts.reduce((x, y) => x + y, 0)) / (4 * training.sample)
        : null;
    return { waste, quality };
  });
}
export function project(data: ReturnType<typeof hours>) {
  const reports = data.slice(-8).map((x) => x.waste);
  if (reports.length !== 8 || reports.some((x) => !x)) return [];
  function rate(a: typeof reports) {
    return (
      (100 * a.reduce((s, p) => s + p!.waste, 0)) /
      a.reduce((s, p) => s + p!.production, 0)
    );
  }
  const base = rate(reports),
    recent = rate(reports.slice(-3));
  // Hold the recent level initially and decay its difference from the weighted window.
  return Array.from(
    { length: 24 },
    (_, i) => base + (recent - base) * Math.exp(-i / 6),
  );
}
function Chart({ values, alt }: { values: (number | null)[]; alt?: number[] }) {
  const max = Math.max(1, ...values.map((x) => x || 0));
  return (
    <svg
      className="uc-chart"
      viewBox="0 0 480 105"
      aria-label={
        alt
          ? "Next 24 hourly waste estimates"
          : "Previous 24 hourly defect rates"
      }
      role="img"
    >
      {values.map((v, i) => (
        <g key={i}>
          <title>
            {(alt ? "+" : "") +
              (alt ? i + 1 : i - 24) +
              "h · " +
              pct(v) +
              (alt ? " / " + pct(alt[i]) : "")}
          </title>
          <rect
            x={20 * i + 2}
            width="15"
            y={v == null ? 96 : 96 - (90 * v) / max}
            height={v == null ? 3 : Math.max(1, (90 * v) / max)}
            fill={v == null ? "#455167" : alt ? "#ae99fb" : "#78deff"}
            rx="2"
          />
          {alt && (
            <path
              d={"M" + (20 * i + 2) + " " + (96 - (90 * alt[i]) / max) + "h15"}
              stroke="#61ffe5"
              strokeWidth="3"
            />
          )}
        </g>
      ))}
    </svg>
  );
}
function History({
  m,
  end,
  trend,
  reduction,
}: {
  m: Equipment;
  end: string;
  trend: boolean;
  reduction: number;
}) {
  const [data, set] = useState<ReturnType<typeof hours>>();
  useEffect(() => {
    let live = true;
    async function fetchWindow() {
      for (const length of [24, 16, 8]) {
        const [row] = await readRows(
          [m],
          { start: new Date(Date.parse(end) - length * H).toISOString(), end },
          ["rate", "stops"],
          undefined,
          true,
        );
        const info = hours(row, end);
        if (
          length === 8 ||
          info.some((x) => (trend ? x.quality != null : x.waste))
        ) {
          if (live) set(info);
          return;
        }
      }
    }
    fetchWindow().catch(() => {
      if (live) set([]);
    });
    return () => {
      live = false;
    };
  }, [m.id, end, trend]);
  if (!data) return <p>Reading {m.name}…</p>;
  const values = data.map((x) => x.quality),
    forecast = project(data);
  const avg = (arr: number[]) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const alt = forecast.map((v) => v * (1 - reduction / 100));
  const n = values.filter((v) => v != null).length;
  return (
    <article>
      <small>
        {m.name} · {date(end)} ·{" "}
        {trend ? n + " of 24 hours observed" : "Next 24 hours"}
      </small>
      {trend ? (
        <>
          <h3>{pct(values.at(-1) ?? null)} · latest hour</h3>
          <Chart values={values} />
          <small>
            −24h to now · Grey marks show missing hours · {training.sample}{" "}
            assumed checks per 15 min
          </small>
        </>
      ) : forecast.length ? (
        <>
          <h3>
            {pct(avg(forecast))} unresolved → {pct(avg(alt))} if improved
          </h3>
          <Chart values={forecast} alt={alt} />
          <small>
            +1h {pct(forecast[0])} · +12h {pct(forecast[11])} · +24h{" "}
            {pct(forecast[23])} · Difference{" "}
            {(avg(forecast) - avg(alt)).toFixed(2)} pp
          </small>
        </>
      ) : (
        <p>
          Estimate withheld. Eight complete consecutive hourly reports are
          required.
        </p>
      )}
    </article>
  );
}
export function Horizon({
  machines,
  team,
  trend = false,
}: {
  machines: Equipment[];
  team: Team;
  trend?: boolean;
}) {
  const [cut, set] = useState(20);
  return (
    <>
      <h2>
        {trend
          ? "Quality defects · last 24 hours"
          : "Waste outlook · next 24 hours"}
      </h2>
      {!trend && (
        <>
          <label>
            Illustrative relative reduction · {cut}%{" "}
            <input
              aria-label="Relative reduction"
              type="range"
              min="0"
              max="50"
              step="5"
              value={cut}
              onChange={(e) => set(+e.target.value)}
            />
          </label>
          <p>
            Purple shows the recent three-hour waste rate returning toward the
            eight-hour rate. Mint shows the selected improvement. Both assume
            steady production. These are training estimates.
          </p>
        </>
      )}
      <div className="uc-grid">
        {machines.map((m) => {
          const end = team.lines[m.id]?.end;
          return end && team.lines[m.id].state !== "unknown" ? (
            <History
              key={m.id + end + trend}
              m={m}
              end={end}
              trend={trend}
              reduction={cut}
            />
          ) : (
            <p key={m.id}>{m.name} · Reports unavailable</p>
          );
        })}
      </div>
    </>
  );
}
