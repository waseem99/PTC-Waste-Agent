import { useEffect, useState } from "react";
import { readRows, type Row } from "./factory";
import { date, type WindowRange } from "./presentation";
import type { Line } from "./Team";
import { horizon } from "./operatorModel";
import { recovery } from "./reasoning";
import {
  csvText,
  gate,
  indicators,
  pct119,
  routesFor,
  trendText,
  followSummary,
  type Tracked,
  type Signals,
  type Limits,
  type InquiryState,
  candidate,
  training,
} from "./coordination";
import { stations, type Reading } from "./Equipment";
import type { Equipment } from "./main";
import type { Plan } from "./inquiry";
import "./coordinator.css";
import { stationStatus, Timeline } from "./ReviewFlow";
import { measured, type Notes } from "./partnership";

export function useShiftReview(line: Line | undefined, machine: Equipment, limits: Limits) {
  const [detail, set] = useState<Row>();
  const start = line?.start,
    end = line?.end;
  useEffect(() => {
    if (!start || !end) return;
    let active = true;
    readRows([machine], { start, end }, ["rate", "stops"], undefined, true)
      .then((rows) => {
        if (active) set(rows[0]);
      })
      .catch(() => {
        if (active) set(undefined);
      });
    return () => {
      active = false;
    };
  }, [machine.id, start, end, line]);
  const matched =
    detail?.machine.id === machine.id &&
    line &&
    detail.k?.complete &&
    detail.k.production === line.production &&
    detail.k.waste === line.waste &&
    line.reports.length === detail.k.reports.length &&
    line.reports.every((p) =>
      detail.k?.reports.some((r) => r.report_id === p.id && r.source_id === p.source),
    );
  const scope = matched ? detail : undefined;
  return { scope, signals: indicators(line, scope, limits) };
}
export function Targets({
  line,
  s,
  l,
  adjust,
}: {
  line: Line;
  s: Signals;
  l: Limits;
  adjust: (v: Limits) => void;
}) {
  return (
    <>
      <div className="co-targets" role="group" aria-label="Shift targets">
        {[
          ["Shift waste", pct119(line.rate), pct119(l.waste), s.highWaste],
          ["Quality defect rate", pct119(s.quality), pct119(l.quality), s.highQuality],
          ["Unplanned stops", s.stops ?? "Unavailable", l.stops, s.highStops],
        ].map(([name, value, target, warn]) => (
          <div key={String(name)} className={warn ? "co-high" : ""}>
            <span>{name}</span>
            <b>{value}</b>
            <small>
              Target {target} · {value === "Unavailable" ? "Check data" : warn ? "Attention" : "In range"}
            </small>
          </div>
        ))}
      </div>
      <details className="co-settings">
        <summary>Training targets · Assumes {l.sample} units inspected per 15 min</summary>
        <p>
          Illustrative defect count per 100 assumed inspections. This is not a measured reject rate. Changes
          apply to this preview only. Alert bands remain independent.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const d = new FormData(e.currentTarget);
            adjust({
              waste: Number(d.get("waste")),
              quality: Number(d.get("quality")),
              stops: Number(d.get("stops")),
              sample: Number(d.get("sample")),
            });
          }}
        >
          {(Object.keys(training) as (keyof Limits)[]).map((k) => (
            <label key={k}>
              {{ waste: "Waste %", quality: "Quality %", stops: "Stops", sample: "Units / 15 min" }[k]}
              <input
                required
                type="number"
                name={k}
                defaultValue={l[k]}
                min={k === "sample" ? 1 : 0}
                max={k === "sample" ? 100000 : k === "stops" ? 1000 : 100}
                step={k === "quality" || k === "waste" ? 0.01 : 1}
              />
            </label>
          ))}
          <button>Apply training targets</button>
        </form>
      </details>
    </>
  );
}
export function forecastFor(
  row: Row,
  range: WindowRange,
  target: number,
  cut: number,
  end?: string,
  reports: Line["reports"] = [],
) {
  if (
    !end ||
    Date.parse(end) !== Date.parse(range.end) ||
    !reports.length ||
    !reports.every((p) => row?.k?.reports.some((r) => r.report_id === p.id && r.source_id === p.source))
  )
    return;
  const data = horizon([row], range, cut);
  const estimate = recovery([row], range, cut);
  if (!data || !estimate) return;
  const last = data.forecasts[7],
    delta = last.rate - target;
  const gap = delta > 0 ? "above" : delta < 0 ? "below" : "at";
  const extra = data.forecasts.reduce((n, x) => n + ((x.rate - target) * estimate.output) / 100, 0);
  return {
    data,
    estimate,
    extra,
    last,
    summary:
      "At +8 h, unresolved waste is projected at " +
      pct119(last.rate) +
      ", " +
      (delta ? Math.abs(delta).toFixed(2) + " pp " : "") +
      gap +
      " the " +
      pct119(target) +
      " training target. The illustrative response projects " +
      pct119(last.scenario) +
      ".",
  };
}
export function Scenario({
  outlook,
  target,
  cut,
  setCut,
  end,
}: {
  outlook: ReturnType<typeof forecastFor>;
  target: number;
  cut: number;
  setCut: (n: number) => void;
  end?: string;
}) {
  if (!outlook || !end)
    return (
      <p>
        Forecast withheld. Align the report filter with the shift cutoff and provide at least 14 complete
        hours.
      </p>
    );
  const { data, estimate, last, extra } = outlook;
  const cap = Math.max(1, target, ...data.observed, ...data.forecasts.map((x) => x.rate)) * 1.15;
  const y = (n: number) => 160 - (140 * n) / cap;
  return (
    <section className="co-box" aria-label="Eight-hour scenario">
      <div className="co-pair">
        <h2>Eight-hour forecast</h2>
        <label>
          Illustrative reduction{" "}
          <select value={cut} onChange={(e) => setCut(Number(e.target.value))}>
            {[...new Set([0, 10, 20, 30, 40, cut])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n}%
                </option>
              ))}
          </select>
        </label>
      </div>
      <p>{outlook.summary}</p>
      <div className="co-key">
        <b>Unresolved</b>
        <b>With response</b>
        <b>Target {pct119(target)}</b>
      </div>
      <svg viewBox="0 0 800 184" role="img" aria-label="Hourly projections against training target">
        {[0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1="56" y1={y(v * cap)} x2="780" y2={y(v * cap)} stroke="#253e51" />
            <text x="0" y={y(v * cap) + 4} fill="#adbed1" fontSize="13">
              {(v * cap).toFixed(1)}%
            </text>
          </g>
        ))}
        <path d={"M56 " + y(target) + "H780"} stroke="#c5adff" strokeDasharray="8 5" strokeWidth="2" />
        {(["rate", "scenario"] as const).map((k, i) => (
          <g key={k} stroke={i ? "#6be4cf" : "#ffbd64"} strokeWidth="3" fill="none">
            <polyline
              points={[data.observed.at(-1)!, ...data.forecasts.map((f) => f[k])]
                .map((v, j) => [56 + j * 90, y(v)].join(","))
                .join(" ")}
            />
            {data.forecasts.map((f) => (
              <circle key={f.h} cx={56 + 90 * f.h} cy={y(f[k])} r="4" fill="#0a1b2a" />
            ))}
          </g>
        ))}
      </svg>
      <div className="co-hours">
        {data.forecasts.map((f) => (
          <div key={f.h} className="co-hour">
            <small>+{f.h} h</small>
            <b>{pct119(f.rate)}</b>
            <span>{pct119(f.scenario)}</span>
          </div>
        ))}
      </div>
      <p>
        Next eight hours · {estimate.projected.toFixed(1)} units projected, {Math.max(0, extra).toFixed(1)}{" "}
        above the target allowance. Scenario difference {estimate.difference.toFixed(1)} units at{" "}
        {estimate.output.toFixed(1)} units produced per hour.
      </p>
      <small>
        From {date(end)} · {last.n < 5 ? "Limited evidence" : "Historical comparison"} · {last.n} eight-hour
        comparisons · {last.useTrend ? "Trend" : "Last rate"} mean absolute error{" "}
        {(last.useTrend ? last.model : last.base).toFixed(2)} percentage points. Scenario only, no guaranteed
        savings.
      </small>
    </section>
  );
}
export function Investigation({
  plan,
  blocked,
  memory,
  update,
}: {
  plan?: Plan;
  blocked: boolean;
  memory: InquiryState;
  update: (v: InquiryState) => void;
}) {
  const routes = routesFor(plan),
    { index, paused, excluded } = memory;
  const { route, step: current } = candidate(plan, memory);
  if (!route)
    return (
      <div className="co-box">
        Guidance held · {plan?.question || "Reconcile the latest sample and mapping."}
      </div>
    );
  return (
    <section className="co-box" aria-label="Defect investigation">
      <div className="co-pair">
        <h3>Possible causes</h3>
        <select
          aria-label="Defect family and sample"
          value={index}
          onChange={(e) => {
            update({ index: +e.target.value, excluded: [], paused: false });
          }}
        >
          {routes.map((r, i) => (
            <option key={i} value={i}>
              {r.tag} · Channel {r.channel} · {r.sku}
            </option>
          ))}
        </select>
      </div>
      <small>Preview · Confirm the defect, channel and sample before using a check.</small>
      {blocked ? (
        <p>Guidance held. Reconcile the latest sample, channel and mapping.</p>
      ) : paused ? (
        <p>Paused · Request an independent sample check.</p>
      ) : current ? (
        <>
          <h3>
            {current.component} · {current.hypothesis}
          </h3>
          <p>{current.inspection}</p>
          <small>
            {current.earlier?.count ? current.earlier.count + " comparable verified result(s) · " : ""}
            {current.reasons.join(" · ") || "Training library order"} · {current.reports.length} supporting
            reports
          </small>
          <div className="ah-controls">
            <button onClick={() => update({ ...memory, excluded: [...excluded, current.action] })}>
              Rule out this cause
            </button>
            <button onClick={() => update({ ...memory, paused: true })}>Unsure</button>
          </div>
        </>
      ) : (
        <p>No supported check remains. Escalate for review.</p>
      )}
      <details>
        <summary>See all {route.steps.length} potential causes</summary>
        {route.steps.map((s) => (
          <p key={s.action}>
            {s.component} · {s.hypothesis} ·{" "}
            {blocked
              ? "Held for review"
              : excluded.includes(s.action)
                ? "Ruled out"
                : paused || s.referred || s.repeated
                  ? "Supervisor review"
                  : s.inspection}
          </p>
        ))}
      </details>
      {(paused || !!excluded.length) && (
        <div className="co-pair">
          <span>Ruled out · {excluded.length}</span>
          <button
            onClick={() => {
              update({ index, excluded: [], paused: false });
            }}
          >
            Restart checks
          </button>
        </div>
      )}
    </section>
  );
}

export function ConsolidatedReport({
  chosen,
  basis,
  notes,
  team,
  items,
  line,
  name,
  s,
  l,
  plan,
  tasks,
  memory,
  history,
  outlook,
}: {
  team: import("./Team").Team;
  chosen?: string;
  basis: string;
  notes: Notes;
  items: Equipment[];
  line: Line;
  name: string;
  s: Signals;
  l: Limits;
  plan?: Plan;
  tasks: Tracked[];
  memory: InquiryState;
  history: Reading[];
  outlook: ReturnType<typeof forecastFor>;
}) {
  const fleet = items.map((m) => {
    const x = team.lines[m.id];
    return { name: m.name, row: x && x.state !== "unknown" ? x : undefined };
  });
  const routes = routesFor(plan),
    held = line.decision.hold || !line.paths.length || s.quality == null;
  function proposed(r: (typeof routes)[number], v: (typeof r.steps)[number]) {
    if (r === routes[memory.index] && memory.excluded.includes(v.action))
      return "Ruled out in this rehearsal";
    if (
      held ||
      memory.paused ||
      v.referred ||
      v.repeated ||
      !line.paths.some((p) => p.channel === r.channel && p.tag === r.tag) ||
      !line.quality.matches.some((m) => m.tag === r.tag)
    )
      return "Held for review";
    return v.inspection;
  }
  const selected = routes[memory.index];
  const active = candidate(plan, memory).step;
  const next = memory.paused
    ? "Paused for an independent sample check."
    : held
      ? "Reconcile the latest evidence."
      : active && selected
        ? selected.tag +
          " · Confirm channel " +
          selected.channel +
          " and sample. " +
          proposed(selected, active)
        : "Escalate for review.";

  function match(t: Tracked) {
    if (!t.tag || !t.channel || !t.sku || !t.action || t.edition !== line.edition) return;
    return routes
      .find((r) => r.tag === t.tag && r.channel === t.channel && r.sku === t.sku)
      ?.steps.find((v) => v.action === t.action);
  }
  const selectedTask = tasks.find((t) => t.id === chosen);
  function download() {
    const rows: (string | number | null | undefined)[][] = [
      ["Synthetic shift review", name, line.start, line.end, "UTC"],
      ["Training targets", "Waste %", "Quality %", "Stops", "Assumed inspections per quarter"],
      ["Preview", l.waste, l.quality, l.stops, l.sample],
      ["Line", "Start", "End", "Production", "Waste", "Waste %", "State", "Source IDs"],
      ...fleet.map(({ name, row: r }) => [
        name,
        r?.start,
        r?.end,
        r?.production,
        r?.waste,
        r?.rate,
        r?.state,
        r?.sources.join(" "),
      ]),
      [
        "Selected line",
        name,
        "Defects",
        s.count,
        "Assumed sample",
        s.sample,
        "Training quality %",
        s.quality,
      ],
      ["Defect family", "Inspection count"],
      ...Object.entries(line.quality.counts || {}),
      ["Current case", chosen, "Quality trend", trendText(s)],
      ["Suggested next step", next],
      [
        "Family",
        "Channel",
        "SKU",
        "Component",
        "Possible cause",
        "Proposed check",
        "Prior verified",
        "Source reports",
      ],
      ...routes.flatMap((r) =>
        r.steps.map((v) => [
          r.tag,
          r.channel,
          r.sku,
          v.component,
          v.hypothesis,
          proposed(r, v),
          v.earlier?.count ?? 0,
          v.reports.join(" "),
        ]),
      ),
      ["Stop history", "Distinct shift stops", s.stops, "Hourly overlaps are not additive"],
      ["State", "Start UTC", "End UTC", "Seconds", "Sources"],
      ...(s.timeline || []).map((x) => [x.state, x.start, x.end, x.seconds, x.sources.join(" ")]),
      ["Start", "End", "Stops", "Unplanned seconds"],
      ...(s.hours || []).map((h) => [h.start, h.end, h.stops, h.unplanned_stop_seconds]),
      [
        "Cases · all dates",
        "Updated",
        "Family",
        "Component",
        "Action",
        "Outcome",
        "Next step",
        "Linked reports",
        "Waste percentages",
        "Defect counts",
        "Channel",
        "Sample",
        "Possible cause",
        "Recommended check",
        "Observed change pp",
        "Case status",
        "Edition",
      ],
      ...tasks.map((t) => [
        t.id,
        t.saved || t.start,
        t.tag,
        t.component,
        t.action,
        gate(t),
        t.step,
        t.followup?.reports.join(" "),
        t.followup?.rates.join(" "),
        t.followup?.quality.map((v) => v ?? "Missing").join(" "),
        t.channel,
        t.sku,
        match(t)?.hypothesis,
        match(t)?.inspection,
        measured(t)?.difference.toFixed(2),
        t.case_status,
        t.edition,
      ]),
      ["Training only", "Station", "Reading", "Unit", "State"],
      ...history.map((r) => [r.at, stations[r.index].name, r.value, stations[r.index].unit, r.state]),
      ["Practice answers", "Station", "Steps"],
      ...stations.map((x, i) => [stationStatus(notes, i), x.name, notes.answers[i]?.join(" → ")]),
      ["Projection basis", basis],
      ["Forecast hours", "Unresolved %", "Response scenario %", "Target %"],
      ...(outlook?.data.forecasts || []).map((f) => [f.h, f.rate, f.scenario, l.waste]),
    ];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csvText(rows)], { type: "text/csv;charset=utf-8" }));
    a.download = "shift-review-" + name + ".csv";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return (
    <section aria-label="Consolidated shift review">
      <div className="co-pair">
        <h2>Shift review · {name}</h2>
        <button className="ah-primary" onClick={download}>
          Export shift CSV
        </button>
      </div>
      <div className="co-box">
        <h3>Waste by line · Shift to date</h3>
        {fleet.map(({ name, row: r }) => (
          <div className="co-pair co-rule" key={name}>
            <b>{name}</b>
            <small>{r ? date(r.start) + " – " + date(r.end) + " UTC" : "Coverage missing"}</small>
            <span>{r ? r.waste + " / " + r.production + " produced" : "—"}</span>
            <b>{pct119(r?.rate ?? null)}</b>
          </div>
        ))}
        <p>{outlook?.summary || "Eight-hour projection unavailable."}</p>
      </div>
      <div className="co-split">
        <div className="co-box">
          <h3>Inspection evidence</h3>
          <small>{trendText(s)}</small>
          <p>
            {s.count ?? "Missing"} defects · {s.sample} assumed inspections · {pct119(s.quality)} training
            rate
          </p>
          {Object.entries(line.quality.counts || {}).map(([k, n]) => (
            <div className="co-pair co-rule" key={k}>
              <b>{k}</b>
              {n}
            </div>
          ))}
          <p>{next}</p>
          {routes.map((r, i) => (
            <details key={i}>
              <summary>
                {r.tag} · Channel {r.channel} · {r.sku}
              </summary>
              {r.steps.map((v) => (
                <p key={v.action}>
                  Possible cause · {v.hypothesis}. {proposed(r, v)}
                </p>
              ))}
            </details>
          ))}
        </div>
        <div className="co-box">
          <Timeline signals={s} />
          <h3>Stop history</h3>
          <p>
            {s.stops ?? "Unavailable"} distinct unplanned {s.stops === 1 ? "stop" : "stops"}. A crossing
            counts once per affected hour and once overall.
          </p>
          {s.hours?.map((h) => (
            <div key={h.start} className="co-pair co-rule">
              <span>{date(h.start).slice(11, 16)} UTC</span>
              <b>
                {h.stops} {h.stops === 1 ? "stop" : "stops"}
              </b>
              <span>
                {h.unplanned_stop_seconds == null
                  ? "Unknown"
                  : (h.unplanned_stop_seconds / 60).toFixed(1) + " min"}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="co-box">
        <h3>Actions and escalations · All dates</h3>
        {selectedTask && <p>{followSummary(selectedTask)}</p>}
        {!tasks.length && <p>No recorded cases for this line.</p>}
        {tasks.map((t) => (
          <details key={t.id}>
            <summary data-result={gate(t)}>
              {gate(t)} · {t.component || "Intake"} · {t.action || t.id.slice(-7)}
            </summary>
            <p>
              {t.saved || t.start} · {t.tag || "Family pending"} · {t.sku || "Sample pending"} ·{" "}
              {t.case_status} · {t.followup?.windows ?? 0} follow-up reports
              <br />
              {match(t)
                ? "Possible cause · " + match(t)?.hypothesis + " · " + match(t)?.inspection
                : "No exact procedure match"}
              <br />
              {followSummary(t)}
            </p>
          </details>
        ))}
        <h3>Practice checks · Session only</h3>
        {stations.map((x, i) => (
          <span className="co-chip" key={i} data-result={stationStatus(notes, i)}>
            {x.name} · {stationStatus(notes, i)}
          </span>
        ))}
      </div>
    </section>
  );
}
