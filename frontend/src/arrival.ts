import type { Equipment } from "./main";
import { fmt, date } from "./presentation";
import type { Pulse } from "./continuity";
type Block = { production: number; waste: number };
type Latest = {
  previous: Block;
  current: Block;
  reports: { id: string; source: string }[];
  end: string;
  direction: "rising" | "falling" | "steady";
};
export type Group = {
  machine: Equipment;
  records?: Record<string, Pulse>;
  pending?: { count: number; recurring: number; oldest: string | null };
  latest?: Latest | null;
};
const valid = (s: Block) =>
  s &&
  Number.isSafeInteger(s.production) &&
  Number.isSafeInteger(s.waste) &&
  s.production > 0 &&
  s.waste >= 0 &&
  s.waste <= s.production;
const rate = (s: Block) => fmt((100 * s.waste) / s.production, true);
export function inspect(g: Group) {
  const l = g.latest;
  if (
    !l ||
    !g.records ||
    !valid(l.current) ||
    !valid(l.previous) ||
    !Array.isArray(l.reports) ||
    l.reports.length !== 16 ||
    !l.reports.every((r) => r?.id && r.source) ||
    new Set(l.reports.map((r) => r.id)).size !== 16 ||
    Date.parse(l.end) % 3600000 !== 0
  )
    return;
  const delta = l.current.waste * l.previous.production - l.previous.waste * l.current.production;
  if (
    !Number.isSafeInteger(delta) ||
    (delta > 0 ? "rising" : delta < 0 ? "falling" : "steady") !== l.direction
  )
    return;
  const cases = Object.values(g.records);
  const holds = cases.filter(
    (p) =>
      ["reassess", "deviation", "withdrawn", "changed", "refer", "recurrence", "restart"].includes(
        p.status,
      ) || p.recurring,
  );
  const open = g.pending?.count ?? cases.filter((p) => p.case_status !== "closed").length;
  const reason = holds.length
    ? "Review exceptions or recurrence"
    : delta > 0
      ? "Investigate rising waste"
      : open
        ? "Follow up open work"
        : "Monitor";
  return {
    reason,
    tier: holds.length ? 3 : delta > 0 ? 2 : open ? 1 : 0,
    excess: Math.max(0, delta / l.previous.production),
    end: l.end,
    group: g,
    open: open,
    holds: holds.length,
    rates: rate(l.previous) + " → " + rate(l.current),
  };
}
export function triage(groups: Group[], expected: number) {
  const checks = groups.flatMap((g) => {
    const c = inspect(g);
    return c ? [c] : [];
  });
  const ready =
    expected === 4 &&
    groups.length === expected &&
    checks.length === expected &&
    new Set(checks.map((c) => c.group.machine.id)).size === expected &&
    new Set(checks.map((c) => c.end)).size === 1;
  const ranked = checks.sort((a, b) => b.tier - a.tier || b.excess - a.excess || b.open - a.open);
  const leaders = ready
    ? ranked.filter(
        (c) =>
          c.tier && c.tier === ranked[0].tier && c.open === ranked[0].open && c.excess === ranked[0].excess,
      )
    : [];
  const scope = ready ? "Two 8h windows ending " + date(ranked[0].end) + ". " : "";
  const text = !ready
    ? "Fleet priority withheld. Check missing or misaligned hourly reports."
    : scope +
      (leaders.length
        ? leaders.map((c) => c.group.machine.name + " · " + c.reason + " · " + c.rates).join(" / ")
        : "No rising rates or visible open work.");
  return { ready, leaders, text, ranked };
}
