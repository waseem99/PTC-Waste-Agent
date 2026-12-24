import { readRows } from "./factory";
import { type Decision, simulate, uncertain } from "./decision";
import type { Context, Reply } from "./tools";
import type { Comparison } from "./analysis";
import type { Equipment } from "./main";

const percent = /(?<![\d.])(\d+(?:\.\d{1,2})?)\s*(?:%|percent\b)/g;
const goalWords =
  /\b(reach|hit|achieve|goal|target|meet|below|under|less than|at most|down to|reduce\w* .* to|get .* to|plant waste rate of|factory waste rate of)\b/;
const boundary = /\b(below|under|less than|strictly below)\b/;
type Args = {
  q: string;
  marked: string;
  ctx: Context;
  prior?: Comparison;
  named: Equipment[];
  available: Equipment[];
  ref: boolean;
  explicit: boolean;
  machine: Equipment;
};
export async function scenarioQuestion({
  q,
  marked,
  ctx,
  prior,
  named,
  available,
  ref,
  explicit,
  machine,
}: Args): Promise<Reply | undefined> {
  const old = prior?.decision?.panel === "What-if simulator" ? prior.decision : undefined;
  const follow =
    old &&
    /^(?:and|instead|now|how about|what about|what if|remaining|how far|how many more|can we still|would that|does that|what.s (?:left|the gap))\b/.test(
      q,
    );
  const target =
    goalWords.test(q) ||
    (/\b(minimum|needed|required|necessary|gap)\b/.test(q) && /\b(rate|target|factory|plant)\b/.test(q));
  const values = [...q.matchAll(percent)].map((v) => Number(v[1]));
  const change = /\b(reduc\w*|cut\w*|trim|drop\w*|eliminate|decreas\w*|less|lower|fewer|save)\b/.test(q);
  const ambiguous =
    "Specify one waste reduction by 0–100% per machine or a waste rate goal. Use up to two decimals.";
  const refuse = (text = ambiguous): Reply => ({ machine, text, engine: "Scope check" });
  const wantsGoal = target && !/\b(?:cut|reduce|lower) .* by \d+(?:\.\d+)?%/.test(q);
  const multi = values.length > 1 && named.length > 1 && change;
  if (/\d+\.\d{3,}/.test(q) || (!values.length && !follow)) return refuse();
  if (!follow && !/\b(waste|rejects?|rejections?)\b/.test(q)) return refuse();
  if (!wantsGoal && !change && !follow) return refuse();
  if (!wantsGoal && !follow && /\b(?:to|at)\s+\d/.test(q)) return refuse();
  if (
    /\b(downtime|stops?|mtbf|defects?|tags?|d-[a-z]|increase\w*|points?|days?|weeks?|hours?|tomorrow|yesterday|next|forecast|per|change production|reduce production|cut production|rather than|or)\b|[-+]\s*\d/.test(
      q,
    ) ||
    (q.match(/\d+(?:\.\d+)?/g) ?? []).length !== values.length ||
    values.some((n) => n > 100) ||
    /(?:^|\s)\.\d/.test(q)
  )
    return refuse();
  const editSplit = !!follow && !!old?.cuts && named.length === 1 && values.length === 1 && !wantsGoal;
  const carry = !!follow && (!named.length || editSplit) && !explicit;
  const priorRows = available.filter((m) => prior?.ids.includes(m.id));
  const fleet = explicit || (/\b(combined|overall)\b/.test(q) && named.length === 1);
  const rowsToRead = carry || ref ? priorRows : fleet && !ref ? available : named.length ? named : available;
  if (!rowsToRead.length) return refuse("No machines in scope. Choose a group first.");
  const existing =
    !!follow &&
    old &&
    rowsToRead.length === priorRows.length &&
    rowsToRead.every((m) => priorRows.includes(m))
      ? old
      : undefined;
  if (
    follow &&
    !existing &&
    !named.length &&
    old &&
    wantsGoal &&
    old.affected &&
    explicit &&
    old.affected.some((id) => !rowsToRead.some((m) => m.id === id))
  )
    return refuse("Confirm the machines in the new scenario.");
  let spec: Decision = {
    panel: "What-if simulator",
    affected: named.length ? named.map((m) => m.id) : existing?.affected,
  };
  if (multi) {
    if (values.length !== named.length || target || available.length !== ctx.items.length) return refuse();
    const clauses = marked.split(/\s*(?:,|\band\b|\bplus\b|&|;)\s*/).filter(Boolean);
    const cuts: Record<string, number> = {};
    for (const clause of clauses) {
      const tokens = [...clause.matchAll(/\{(\d+)\}/g)];
      const input = [...clause.matchAll(percent)];
      if (!tokens.length && !input.length) continue;
      if (tokens.length !== 1 || input.length !== 1) return refuse();
      const item = ctx.items[Number(tokens[0][1])];
      if (!named.includes(item) || Object.hasOwn(cuts, item.id)) return refuse();
      cuts[item.id] = Number(input[0][1]);
    }
    if (Object.keys(cuts).length !== named.length) return refuse();
    spec.cuts = cuts;
  } else if (wantsGoal) {
    if (values.length > 1 || (!values.length && existing?.goal == null)) return refuse();
    if (follow && !named.length && old) spec = { ...old };
    spec.goal = values[0] ?? existing?.goal;
    spec.strict = values.length ? boundary.test(q) : existing?.strict;
    if (spec.strict && spec.goal === 0) return refuse("A negative waste rate is impossible.");
  } else if (existing && !values.length) {
    if (existing.goal == null) return refuse("Specify the target waste rate for this scenario.");
    spec = { ...existing };
  } else if (values.length === 1) {
    if (existing?.cuts) {
      if (!editSplit || !Object.hasOwn(existing.cuts, named[0].id))
        return refuse("Name one machine in the existing scenario.");
      spec = { ...existing, cuts: { ...existing.cuts, [named[0].id]: values[0] } };
    } else if (existing?.goal != null && existing.reduction == null && !change)
      spec = { ...existing, goal: values[0] };
    else spec = { ...spec, reduction: values[0], goal: existing?.goal, strict: existing?.strict };
  } else return refuse();
  const rows = await readRows(rowsToRead, ctx.range, ["rate"]);
  const result = simulate(rows, ctx.range, spec.affected, spec.reduction, spec.goal, spec.cuts, spec.strict);
  if (!result) return refuse(uncertain);
  return {
    machine: named[0] ?? rows[0].machine,
    engine: "Scenario calculation",
    page: "factory",
    source: "Applied UTC window · " + rows[0].definition,
    text: result.lines.join("\n"),
    comparison: {
      axis: "fleet",
      ids: rows.map((r) => r.machine.id),
      metric: "rate",
      low: false,
      decision: spec,
    },
  };
}
