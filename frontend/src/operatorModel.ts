import type { Decision, Pulse } from "./continuity";
import { useEffect, useState } from "react";
import { request } from "./auth";
import { type WindowRange, fmt } from "./presentation";
import { type Row, total, value, order } from "./factory";
import { reconciled } from "./briefing";
export type Path = {
  component: string;
  hypothesis: string;
  inspection: string;
  action: string;
  verification: string;
};
export type Mapping = { tag: string; channel: string; actions: string[]; priority: string };
export type Book = {
  actions: Record<string, Path>;
  mappings: Record<string, Mapping>;
  events: Record<string, string[]>;
  pairs: Record<string, string[]>;
  rules: Record<string, string[]>;
  parameters: Record<string, string[]>;
};
export type Scope = { tag: string; channel: string; sku: string; edition: number };
export type Session = {
  advice?: import("./advice").Recommendation;
  decision?: Decision | null;
  baseline?: string[];
  readings?: Record<string, { value: number; reference: string }>;
  scope: Scope;
  version: number;
  phase: string;
  case_id: string;
  case_version: number;
  queue: { id: string; prior: number; reasons: string[] }[];
  index: number;
  event: string;
  reason?: string;
  recurrence: boolean;
  pinned: Book | null;
  starts_at?: string;
  ends_at?: string;
  trail: {
    reading?: number | null;
    component?: string;
    comparison?: string;
    event?: string;
    actor: string;
    evidence: string;
    time: string;
    operation: string;
    action: string;
  }[];
};
type Revision = {
  id: string;
  actor: string;
  version: number;
  status: string;
  payload: {
    base: number;
    preview?: {
      reports: number;
      skipped: number;
      comparisons: number;
      changed: number;
      added: number;
      removed: number;
      unknown: string[];
      conflicts: string[];
      duplicates: string[][];
      parameter_changes: number;
      affected_sessions: number;
      examples: { at: string; tag: string; channel: string; before: string[]; after: string[] }[];
    };
    rehearsal?: { scenarios: number; removed: string[] };
    reviewer?: string;
    source: string;
    fingerprint: string;
    sections: Book;
    delta: Record<string, Record<string, string[]>>;
  };
};
export type Effect = {
  report: string;
  reports: string[];
  production: number;
  waste: number;
  before_waste: number;
  before_production: number;
  units: number;
  action: string;
  recurring: boolean;
};
type Snapshot = {
  pulse: Record<string, Pulse>;
  effects: Record<string, Effect>;
  book: Book | null;
  edition: number;
  runs: Record<string, Session>;
  revisions: Revision[];
};
export function useBook(id: string, role: string) {
  const [loaded, set] = useState<{ id: string; role: string; token: number; book: Snapshot }>(),
    [failure, fail] = useState(""),
    [token, refresh] = useState(0);
  useEffect(() => {
    let active = true;
    set(undefined);
    fail("");
    request<Snapshot>("/studio?" + new URLSearchParams({ equipment_id: id, role }))
      .then((v) => {
        if (active) set({ id, role, token, book: v });
      })
      .catch(() => {
        if (active) fail("Library unavailable. Refresh or contact a reviewer.");
      });
    return () => {
      active = false;
    };
  }, [id, role, token]);
  const result =
    loaded?.id === id && loaded.role === role && loaded.token === token ? loaded.book : undefined;
  return { result, failure, reload: () => refresh((x) => x + 1) };
}
export function opening(rows: Row[], range: WindowRange) {
  const ready = rows.filter((r) => reconciled([r], range));
  if (!ready.length)
    return { text: "No complete reports for this window. Check the reporting period.", row: rows[0] };
  const ranked = order(ready, "units", false),
    first = ranked[0],
    n = value(first, "units");
  const tie = ranked.filter((r) => value(r, "units") === n);
  const complete = reconciled(rows, range);
  const coverage = complete
    ? "Fleet waste is " + fmt(total(rows, "rate"), true) + ". "
    : ready.length + " of " + rows.length + " lines have usable reports. Factory ranking withheld. ";
  return {
    row: first,
    text:
      coverage +
      (n === 0
        ? "No waste recorded in the available reports."
        : (complete ? (tie.length === 1 ? "Review " : "Equal waste counts on ") : "Available example · ") +
          tie.map((r) => r.machine.name).join(" and ") +
          " · " +
          fmt(n) +
          " waste units" +
          (tie.length > 1 ? " each" : " at " + fmt(value(first, "rate"), true)) +
          ".") +
      " Choose a line to inspect the evidence.",
  };
}
// Hourly, expanding-origin test against persistence. Never turn a scenario into a prediction of effect.
export function horizon(rows: Row[], range: WindowRange, cut: number) {
  if (
    !reconciled(rows, range) ||
    !Number.isFinite(cut) ||
    cut < 0 ||
    cut > 100 ||
    Date.parse(range.start) % 3600000
  )
    return;
  const reports = rows.map((r) =>
    [...r.k!.reports].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
  );
  if (
    reports[0].length < 14 ||
    reports.some((rr) =>
      rr.some((r) => !r.production || Date.parse(r.ends_at) - Date.parse(r.starts_at) !== 3600000),
    )
  )
    return;
  const rates = reports[0].map(
    (_, i) =>
      (100 * reports.reduce((n, r) => n + r[i].waste, 0)) / reports.reduce((n, r) => n + r[i].production, 0),
  );
  const predict = (i: number, h: number) => {
    const mean = (j: number) => (rates[j] + rates[j - 1] + rates[j - 2]) / 3;
    const delta = (mean(i) - mean(i - 3)) / 3;
    return Math.min(100, Math.max(0, mean(i) + delta * (h + 1)));
  };
  const forecasts = Array.from({ length: 8 }, (_, index) => {
    const h = index + 1;
    let model = 0,
      base = 0,
      n = 0;
    for (let i = 5; i + h < rates.length; i++) {
      model += Math.abs(rates[i + h] - predict(i, h));
      base += Math.abs(rates[i + h] - rates[i]);
      n++;
    }
    const useTrend = n >= 5 && model < base,
      rate = useTrend ? predict(rates.length - 1, h) : rates.at(-1)!;
    return { rate, scenario: rate * (1 - cut / 100), n, model: model / n, base: base / n, useTrend, h };
  });
  return { observed: rates.slice(-4), forecasts };
}

export function routeCommand(text: string) {
  const s = text
    .trim()
    .toLowerCase()
    .replace(/[?.!]+$/, "");
  if (
    /\b(approve|apply|start case|delete|close|override|repair|shut|confirm|ignore|cancel|never|don't|do not|assign|escalate|resolved|fix|submit|record|reset)\b/.test(
      s,
    )
  )
    return "hold";
  if (
    /^(?:(?:please |can you )?(?:show(?: me)? |open |give me |what(?:'s| is| are) (?:my |the )?)?)?(?:current |fleet |machine )?(?:status|overview|summary|top losses|waste status)$/.test(
      s,
    )
  )
    return "Status";
  if (
    /^(?:bring in |start |show |open |ask |call |inspect with )?(?:technical agent|diagnostics|schematic|investigate|technical review)$/.test(
      s,
    )
  )
    return "Diagnose";
  if (/^(?:show(?: me)? |open |what are my )?(?:categories|waste categories|loss categories)$/.test(s))
    return "Categories";
  if (/^(?:show(?: me)? |open )?(?:log|history|resolution log|action history)$/.test(s)) return "Log";
  if (/^(?:show(?: me)? |open )?(?:(?:eight|8)[ -]hour )?(?:forecast|projection)$/.test(s)) return "Forecast";
  if (/^(?:standby|return to standby|home|briefing)$/.test(s)) return "Briefing";
}
