import { simulate, names, uncertain } from "./decision";
import { value, total, type Row } from "./factory";
import { reconciled, ledger, reviewWeights } from "./briefing";
import { priorityScore } from "./analyst";
import { type WindowRange, fmt } from "./presentation";

export function withoutMachines(rows: Row[], range: WindowRange, ids: string[]) {
  const kept = rows.filter((r) => !ids.includes(r.machine.id));
  const dropped = rows.filter((r) => ids.includes(r.machine.id));
  if (!kept.length) return "No production remains. A waste rate is undefined.";
  if (!ids.length || dropped.length !== ids.length || !reconciled(rows, range)) return uncertain;
  const lost = total(dropped, "production")!;
  return [
    "Illustrative exclusion · " + names(dropped) + ". No output transferred. No equipment action.",
    "Original group · " + ledger(rows),
    "Remaining · " + names(kept) + " · " + ledger(kept),
    fmt(lost) +
      " fewer units produced (" +
      fmt((100 * lost) / total(rows, "production")!, true) +
      "). This removes recorded output, not an efficiency gain.",
  ].join("\n");
}
export function capacity(
  rows: Row[],
  range: WindowRange,
  goal: number,
  strict: boolean,
  cap: number,
  limit = rows.length,
) {
  if (!reconciled(rows, range)) return uncertain;
  const result = simulate(rows, range, undefined, undefined, goal, undefined, strict);
  if (
    result?.needed == null ||
    !Number.isFinite(cap) ||
    cap < 0 ||
    cap > 100 ||
    Math.round(cap * 100) / 100 !== cap ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > rows.length
  )
    return "Choose a valid goal, a 0–100% cap and an available number of machines.";
  // Round down independently before adding. One machine cannot borrow another's fraction.
  const capacities = rows
    .map((r) => ({
      name: r.machine.name,
      n: Number((BigInt(value(r, "units")!) * BigInt(Math.round(cap * 100))) / 10000n),
    }))
    .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  const available = capacities.slice(0, limit).reduce((a, b) => a + b.n, 0);
  let gap = result.needed;
  const steps: string[] = [];
  for (const c of capacities.slice(0, limit)) {
    const n = Math.min(c.n, gap);
    if (n) steps.push(c.name + " −" + fmt(n));
    gap -= n;
  }
  return [
    result.lines[0],
    result.lines[1],
    "Cap per machine · " +
      fmt(cap, true) +
      ". Across up to " +
      limit +
      " machines, at most " +
      fmt(available) +
      " whole units can be removed.",
    gap
      ? "Unreachable · short by " + fmt(gap) + " unit(s)."
      : !result.needed
        ? "Goal already met."
        : "Minimum machines · " + steps.length + ". One possible allocation · " + steps.join(", ") + ".",
    "Theoretical at fixed production. Confirm preventable waste before acting.",
  ].join("\n");
}
export function shortlist(rows: Row[], range: WindowRange, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > rows.length)
    return "Choose a review count between 1 and " + rows.length + ".";
  if (!reconciled(rows, range)) return uncertain;
  const { ranked } = priorityScore(rows, range, reviewWeights);
  if (
    !ranked.length ||
    rows.some((r) =>
      (["downtime", "stops"] as const).some((m) => !Number.isFinite(r.values[m]) || r.values[m]! < 0),
    )
  )
    return "Priority unavailable. Check machine history.";
  if (!total(rows, "units") && !total(rows, "downtime") && !total(rows, "stops"))
    return "No measured burden to prioritize.";
  const edge = ranked[count - 1].score;
  const clear = ranked.filter((r) => r.score > edge + 1e-8);
  const tied = ranked.filter((r) => Math.abs(r.score - edge) < 1e-8);
  const split = clear.length + tied.length > count;
  return [
    "Review slots · " + count + ". Equal rank weights for waste units, unplanned minutes and stops.",
    ...clear.map((x) => x.label),
    ...(split ? ["Choose " + (count - clear.length) + " of these tied machines. No unique order."] : []),
    ...tied.map((x) => x.label),
    "Verify the stop timeline and waste reports first. Technician availability and repair durations are unknown.",
  ].join("\n");
}
