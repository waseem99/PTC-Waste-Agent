import type { Floor, Profile } from "./floor";
import { hour } from "./cycle";
import { training } from "./coordination";
import type { State } from "./ReferenceReview";

export type Phase = "high" | "checking" | "recovered" | "normal";
export type Track = {
  end: number;
  start: string;
  limit: number;
  phase: Phase;
  serial: number;
  defect: string;
  critical: boolean;
};

// A refresh is not another observation. Never confirm recovery from a
// correction to the same cutoff, a gap, a target edit or a new shift alone.
export function advance(
  previous: Track | undefined,
  next: Omit<Track, "phase" | "serial">,
  high: boolean,
): Track {
  if (previous && previous.end > next.end) return previous;
  const same =
    previous && previous.start === next.start && previous.limit === next.limit;
  const pending = previous?.phase === "checking" || previous?.phase === "high";
  const consecutive = same && next.end - previous.end === hour;
  let phase: Phase = "normal";
  if (high) phase = "high";
  else if (same && previous.phase === "recovered") phase = "recovered";
  else if (pending)
    phase =
      consecutive && previous.phase === "checking" ? "recovered" : "checking";
  const fresh =
    high &&
    (!same ||
      previous.phase !== "high" ||
      previous.defect !== next.defect ||
      (!previous.critical && next.critical));
  return { ...next, phase, serial: (previous?.serial || 0) + Number(fresh) };
}

export type Incident = {
  id: string;
  profile: Profile;
  quality: boolean;
  label: string;
  critical: boolean;
};
export type History = Record<string, Track>;
export function observe(
  history: History,
  floor: Floor,
  warning: number,
  critical: number,
) {
  const next = { ...history },
    alerts: Incident[] = [],
    checking: string[] = [],
    resolved: string[] = [];
  let complete = floor.aligned && floor.ready;
  const valid = new Set<string>();
  for (const p of floor.profiles) {
    const l = p.line;
    if (!l || !floor.ready || !p.shift.actual.length) {
      complete = false;
      continue;
    }
    for (const quality of [false, true]) {
      const id = p.machine.id + (quality ? "/quality" : "/waste");
      const limit = quality ? training.quality : warning;
      const value = quality
        ? p.spike
          ? p.current
          : p.signals.quality
        : (100 * l.waste) / l.production;
      const end = Date.parse(l.end);
      if (
        value == null ||
        !Number.isFinite(value) ||
        !Number.isFinite(end) ||
        history[id]?.end > end
      ) {
        complete = false;
        continue;
      }
      valid.add(id);
      const high = value > limit;
      const track = (next[id] = advance(
        history[id],
        {
          end,
          start: l.start,
          limit,
          critical: quality ? p.spike : value >= critical,
          defect: quality && high ? p.defect || "" : "",
        },
        high,
      ));
      const label = p.machine.name + " · " + (quality ? "Quality" : "Waste");
      if (high)
        alerts.push({
          id: id + "/" + track.serial,
          profile: p,
          quality,
          critical: track.critical,
          label:
            label +
            " " +
            value.toFixed(2) +
            "%" +
            (track.defect ? " · " + track.defect : ""),
        });
      if (track.phase === "checking") checking.push(label);
      if (track.phase === "recovered") resolved.push(label);
    }
  }
  // Missing data keeps an outstanding warning open. A gap never counts as
  // a second clean report. Avoid losing an incident during an async refresh.
  const held = Object.keys(history).filter(
    (k) => !valid.has(k) && ["high", "checking"].includes(history[k].phase),
  );
  alerts.sort(
    (a, b) =>
      Number(b.critical) - Number(a.critical) ||
      Number(a.quality) - Number(b.quality) ||
      (a.quality
        ? (b.profile.signals.quality || 0) - (a.profile.signals.quality || 0)
        : (b.profile.line?.rate || 0) - (a.profile.line?.rate || 0)),
  );
  return {
    next,
    alerts,
    checking,
    resolved,
    held,
    complete,
    recovered:
      complete && !alerts.length && !checking.length && !!resolved.length,
  };
}

const key = (name: string) =>
  name
    .toLowerCase()
    .replace(/[-_\s]+/g, " ")
    .trim();
export type Route = { channel: number; family: string };
// A matching label may suggest a route. No inferred aliases, nearest
// neighbours or model output. Multiple components on one route are valid.
export function suggest(
  rows: State["book"]["rows"],
  machine: string,
  signal: string,
  paths: { tag: string; channel: string }[],
  hold: boolean,
): Route | undefined {
  if (!signal.trim() || hold) return;
  const direct = signal
    .trim()
    .match(/^(?:channel|ch)\s*#?(\d+)\s*[-: ]\s*(.+)$/i);
  const family = key(direct?.[2] || signal);
  const matches = rows.filter(
    (r) => r.machines.includes(machine) && key(r.family) === family,
  );
  if (new Set(matches.map((r) => r.family)).size !== 1) return;
  const channels = new Set<number>();
  if (direct) channels.add(Number(direct[1]));
  for (const path of paths.filter((p) => key(p.tag) === key(signal))) {
    const n = path.channel.match(/^(?:(?:ch|channel)\s*#?)?(\d+)$/i);
    if (!n) return;
    channels.add(Number(n[1]));
  }
  if (channels.size > 1) return;
  const allowed = matches.filter(
    (r) => !channels.size || channels.has(r.channel),
  );
  if (
    !allowed.length ||
    allowed.some((r) => r.flags.some((f) => /channel difference/i.test(f)))
  )
    return;
  return {
    family: allowed[0].family,
    channel:
      new Set(allowed.map((r) => r.channel)).size === 1
        ? allowed[0].channel
        : 0,
  };
}
