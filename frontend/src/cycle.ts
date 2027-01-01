import type { Report } from "./main";
export const agents = ["Waste", "Quality", "Technical"] as const;
export type Agent = (typeof agents)[number];
export type Counts = { production: number; waste: number };
export const hour = 3600000;
export function summon(input: string) {
  const q = input
    .toLowerCase()
    .replace(/[?.!,]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const hit = q.match(
    /^(?:please )?(?:(?:can you |could you )?(?:send(?: in)?|bring(?: up| in)?|summon|switch to|call|activate|open|connect me (?:to|with)|speak to|talk to|show me) )?(?:the )?(waste|quality|technical|vanguard|sentinel|forge)(?: agent)?(?: please)?$/,
  );
  return hit
    ? agents[
        [
          "waste",
          "quality",
          "technical",
          "vanguard",
          "sentinel",
          "forge",
        ].indexOf(hit[1]) % 3
      ]
    : undefined;
}
// A selected machine is UI state. Only an explicit line request narrows a
// general waste question. Keep comparisons, diagnoses and action turns separate.
export function wasteRequest(input: string, named: boolean, all: boolean) {
  const q = input
    .trim()
    .toLowerCase()
    .replace(/[?!.,]+$/g, "")
    .replace(/\s+/g, " ")
    .replace(/\bwastage\b/g, "waste");
  if (
    /\b(?:quality|defects?|stops?|actions?|diagnose|inspection|investigate|cause|why|repair|checklist|who|cancel)\b/.test(
      q,
    )
  )
    return;
  const graph =
    /\b(?:forecast\w*|predict\w*|outlook|impact|next 24|closing waste|end of (?:the |my )?(?:day|shift)|recovery curve)\b/.test(
      q,
    ) ||
    (/\b(?:waste|floor)\b/.test(q) &&
      /\b(?:graph|chart|trend|projection|24h|24.hour|today)\b/.test(q));
  const line =
    named || /\b(?:this|that|current|selected|my) (?:line|machine)\b/.test(q);
  if (graph) return all ? "fleet" : line ? "forecast" : "floorChart";
  if (all) return;
  if (line) {
    if (
      /\bwaste\b/.test(q) &&
      !/compare|highest|lowest|different|increase|decrease|yesterday|history|target|last|versus|change|save|reduce/.test(
        q,
      )
    )
      return "line";
    return;
  }
  const topic = q
    .replace(/^(?:please )?(?:(?:can|could) you )?/, "")
    .replace(
      /^(?:(?:show|tell|give)(?: me)?|what(?: is|['’]s| about)|how much(?: is| was)?) /,
      "",
    )
    .replace(/^(?:the |our |my )?/, "")
    .replace(/(?: please)?$/, "")
    .replace(
      / (?:now|right now|so far|this shift|for (?:the |this )?shift|(?:on|across|for) (?:the )?(?:whole )?floor)$/,
      "",
    )
    .replace(
      /^(?:(?:current|overall|total|factory|shift|present|production|shop) )+/,
      "",
    );
  if (
    /^(?:floor )?(?:current )?waste(?: (?:status|rate|percentage)| ?%)?$/.test(
      topic,
    ) ||
    topic === "floor status"
  )
    return "floor";
}
export function signalState(role: Agent, danger: boolean, recovered: boolean) {
  return role === "Waste"
    ? danger
      ? "alert"
      : recovered
        ? "resolved"
        : "calm"
    : role.toLowerCase();
}
export function priorityAlert(
  current: number | null,
  previous: number | null,
  target: number,
) {
  return (
    current != null &&
    previous != null &&
    current > target &&
    current > previous
  );
}
export function aggregate(rows: (Counts | null)[]) {
  let production = 0,
    waste = 0;
  for (const r of rows) {
    if (
      !r ||
      !Number.isSafeInteger(r.production) ||
      !Number.isSafeInteger(r.waste) ||
      r.production <= 0 ||
      r.waste < 0 ||
      r.waste > r.production
    )
      return null;
    production += r.production;
    waste += r.waste;
  }
  return production &&
    Number.isSafeInteger(production) &&
    Number.isSafeInteger(waste)
    ? { production, waste }
    : null;
}
export function series(reports: Report[], start: string, end: string) {
  const a = Date.parse(start),
    n = (Date.parse(end) - a) / hour;
  const ordered = [...reports].sort(
    (x, y) => Date.parse(x.starts_at) - Date.parse(y.starts_at),
  );
  return n === ordered.length &&
    new Set(ordered.map((r) => r.report_id)).size === n &&
    ordered.every(
      (p, i) =>
        Date.parse(p.starts_at) === a + i * hour &&
        Date.parse(p.ends_at) === a + (i + 1) * hour,
    ) &&
    aggregate(ordered)
    ? ordered
    : [];
}
// Inputs are complete UTC series reconciled against the same report window.
// Pool counts per hour before calculating cumulative rates or a projection.
export function floorCurve(
  series: Counts[][],
  hours: number,
  length: number,
  cut: number,
) {
  if (
    series.length !== 4 ||
    !Number.isInteger(hours) ||
    hours < 1 ||
    hours > length ||
    series.some((rows) => rows.length !== hours)
  )
    return curve([], length, cut);
  return curve(
    Array.from({ length: hours }, (_, i) =>
      aggregate(series.map((rows) => rows[i])),
    ),
    length,
    cut,
  );
}

// Same volume-weighted pace as the shift service. Recovery applies only to future waste.
export function curve(rows: (Counts | null)[], length: number, cut: number) {
  const actual: number[] = [],
    unfixed: number[] = [],
    fixed: number[] = [];
  const result = { actual, unfixed, fixed, length };
  if (
    rows.length > length ||
    !aggregate(rows) ||
    !Number.isFinite(cut) ||
    cut < 0 ||
    cut > 100
  )
    return result;
  let w = 0,
    p = 0;
  for (const row of rows) {
    p += row!.production;
    w += row!.waste;
    actual.push((100 * w) / p);
  }
  if (rows.length < 3) return result;
  const recent = aggregate(rows.slice(-3))!;
  for (let h = 0; h <= length - rows.length; h++) {
    const volume = 3 * p + h * recent.production;
    unfixed.push((100 * (3 * w + h * recent.waste)) / volume);
    fixed.push((100 * (3 * w + h * recent.waste * (1 - cut / 100))) / volume);
  }
  return result;
}
