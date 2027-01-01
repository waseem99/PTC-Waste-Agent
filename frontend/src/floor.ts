import { useState, useEffect } from "react";
import type { Equipment } from "./main";
import type { Team, Line } from "./Team";
import { readRows, type Row } from "./factory";
import { indicators, training } from "./coordination";
import {
  hour,
  series,
  aggregate,
  curve,
  floorCurve,
  priorityAlert,
} from "./cycle";

type Feed = Pick<Team, "lines" | "aligned" | "warning">;
export function known(team: Feed, m: Equipment) {
  const line = team.lines[m.id];
  return line && line.state !== "unknown" && aggregate([line])
    ? line
    : undefined;
}
export function highest(team: Feed, items: Equipment[]) {
  return [...items]
    .filter((m) => !!known(team, m))
    .sort((a, b) => known(team, b)!.rate - known(team, a)!.rate)[0];
}
function assess(
  machine: Equipment,
  line: Line | undefined,
  row: Row | undefined,
  day: Row | undefined,
  dayStart: string,
  cut: number,
) {
  const reports =
    line && row?.k?.complete ? series(row.k.reports, line.start, line.end) : [];
  const valid =
    line &&
    reports.length === line.reports.length &&
    line.reports.every((x) =>
      reports.some((v) => x.id === v.report_id && x.source === v.source_id),
    ) &&
    aggregate(reports)?.waste === line.waste &&
    aggregate(reports)?.production === line.production;
  const latest =
    line && day?.k?.complete ? series(day.k.reports, dayStart, line.end) : [];
  const synced =
    valid &&
    reports
      .filter((r) => Date.parse(r.starts_at) >= Date.parse(dayStart))
      .every((x) =>
        latest.some(
          (v) =>
            v.report_id === x.report_id &&
            v.source_id === x.source_id &&
            v.production === x.production &&
            v.waste === x.waste,
        ),
      );
  const signals = indicators(line, valid ? row : undefined, training);
  const periods = row?.quality?.quality.intervals || [];
  const current = signals.trend?.current ?? null,
    previous = signals.trend?.previous ?? null;
  const spike = priorityAlert(current, previous, training.quality);
  const entries = Object.entries(line?.quality.counts || {});
  const recent = entries
    .map(([tag]) => {
      const count = (offset: number) =>
        periods
          .slice(-offset)
          .slice(0, 4)
          .reduce((a, v) => a + (v.defects?.[tag] || 0), 0);
      return { tag, count: count(4), delta: count(4) - count(8) };
    })
    .sort((a, b) => b.delta - a.delta || b.count - a.count);
  const lead = entries.sort((a, b) => b[1] - a[1])[0];
  const leaders =
    signals.quality == null
      ? []
      : spike
        ? recent
            .filter((x) => x.delta > 0 && x.delta === recent[0].delta)
            .map((x) => x.tag)
        : entries
            .filter(([, n]) => n > 0 && n === lead?.[1])
            .map(([tag]) => tag);
  const defect = leaders.length ? leaders.join(" / ") : undefined;
  const shift = curve(
    valid ? reports : [],
    line ? line.remaining + reports.length : 8,
    cut,
  );
  const daily = curve(synced ? latest : [], 24, cut);
  return {
    machine,
    line,
    signals,
    spike,
    defect,
    uniqueTag: leaders.length === 1 ? leaders[0] : undefined,
    current,
    previous,
    shift,
    daily,
    shiftRows: valid ? reports : [],
    dayRows: synced ? latest : [],
  };
}
export type Profile = ReturnType<typeof assess>;
export function useFloor(team: Feed, items: Equipment[], cut: number) {
  const lead = highest(team, items);
  const l = lead && known(team, lead);
  const end = l?.end,
    start = l?.start;
  const stamp = Date.parse(end || "");
  const dayStart = end
    ? new Date(Math.floor((stamp - 1) / (24 * hour)) * 24 * hour).toISOString()
    : "";
  const aligned =
    team.aligned &&
    items.length === 4 &&
    items.every((x) => {
      const y = known(team, x);
      return !!y && y.start === start && y.end === end;
    });
  const key = JSON.stringify(
    items.map((m) => {
      const v = known(team, m);
      return [
        m.id,
        v?.edition,
        v?.start,
        v?.end,
        v?.reports,
        v?.waste,
        v?.production,
        v?.quality.counts,
      ];
    }),
  );
  const [snapshot, save] = useState<{
    key: string;
    shifts: Row[];
    days: Row[];
  }>();
  useEffect(() => {
    if (!items.length) return;
    let live = true;
    async function collect() {
      const shifts = await Promise.all(
        items.map(async (m) => {
          const line = known(team, m);
          return line
            ? (
                await readRows(
                  [m],
                  { start: line.start, end: line.end },
                  ["rate", "stops"],
                  undefined,
                  true,
                )
              )[0]
            : { machine: m, values: {}, sources: [] };
        }),
      );
      const days = end
        ? await readRows(items, { start: dayStart, end }, ["rate"])
        : [];
      if (live) save({ key, shifts, days });
    }
    collect().catch(() => {
      if (live) save(undefined);
    });
    return () => {
      live = false;
    };
  }, [key, team]);
  const source = snapshot?.key === key ? snapshot : undefined;
  const profiles = items.map((m, i) =>
    assess(
      m,
      known(team, m),
      source?.shifts[i],
      source?.days[i],
      dayStart,
      cut,
    ),
  );
  const total = aligned ? aggregate(profiles.map((p) => p.line || null)) : null;
  const waste = total ? (100 * total.waste) / total.production : null;
  const stops =
    aligned && profiles.every((p) => p.signals.stops != null)
      ? profiles.reduce((v, p) => v + p.signals.stops!, 0)
      : null;
  const count = aligned && end ? (stamp - Date.parse(dayStart)) / hour : 0;
  const shiftHours = aligned && start ? (stamp - Date.parse(start)) / hour : 0;
  const sameFinish = profiles.every((p) => p.line?.finish === l?.finish);
  const shift = floorCurve(
    profiles.map((p) => p.shiftRows),
    sameFinish ? shiftHours : 0,
    shiftHours + (l?.remaining ?? 0),
    cut,
  );
  const daily = floorCurve(
    profiles.map((p) => p.dayRows),
    count,
    24,
    cut,
  );
  const closing = daily.unfixed.at(-1) ?? null;
  const losses = profiles
    .filter(
      (x) => x.line && x.line.waste * 100 > team.warning * x.line.production,
    )
    .sort((a, b) => b.line!.rate - a.line!.rate);
  const issues = profiles
    .filter((x) => x.spike || x.signals.highQuality)
    .sort(
      (a, b) =>
        Number(b.spike) - Number(a.spike) ||
        (b.signals.quality || 0) - (a.signals.quality || 0),
    );
  return {
    aligned,
    profiles,
    cycle: {
      machine: { name: "Floor" },
      line: aligned ? l : undefined,
      shift,
      daily,
    },
    losses,
    issues,
    waste,
    closing,
    stops,
    lead: profiles.find((p) => p.machine.id === lead?.id),
    dayStart,
    ready: !!source,
  };
}
export type Floor = ReturnType<typeof useFloor>;
