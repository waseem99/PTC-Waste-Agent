import type { Comparison } from "./analysis";
import type { Equipment } from "./main";
import type { Context, Reply } from "./tools";
import { type Metric, metrics } from "./metrics";
import { type Row, type Rule, readRows, matches, order, format, value, total } from "./factory";
import { thresholds } from "./factoryQuestions";
import {
  type Decision,
  type Objective,
  simulate,
  summary,
  trend,
  trendUnavailable,
  streak,
  health,
  names,
  focus,
  uncertain,
  bounds,
} from "./decision";
import { fmt } from "./presentation";

type Input = {
  q: string;
  ctx: Context;
  machine: Equipment;
  named: Equipment[];
  excluded: Equipment[];
  prior?: Comparison;
  detect: (s: string) => Metric | undefined;
};
const ids = (rows: Row[]) => rows.map((r) => r.machine.id);
const group = /\b(factory|plant|fleet|all four|all machines|across all|site)\b/;
const reference = /\b(them|their|those|these|same group|that group|those machines)\b/;
const label = (r: Rule) => metrics[r.metric][0] + " " + r.op + " " + format(r.value, r.metric);
const numeric = /\d+(?:\.\d+)?/g;
function clause(text: string, detect: Input["detect"]) {
  const metric = detect(text);
  if (
    !metric ||
    ![
      "units",
      "production",
      "stops",
      "mtbf",
      "downtime",
      "uptime",
      "rate",
      "compliance",
      "observations",
      "reports",
    ].includes(metric)
  )
    return;
  if (
    (/%|percent/.test(text) && !["rate", "compliance"].includes(metric)) ||
    (/\bhours?\b/.test(text) && metric !== "mtbf") ||
    (/\bminutes?\b/.test(text) && !["uptime", "downtime"].includes(metric))
  )
    return;
  return metric;
}
export async function decisionQuestion({
  q,
  ctx,
  machine,
  named,
  excluded,
  prior,
  detect,
}: Input): Promise<Reply | undefined> {
  const { items, range } = ctx;
  const clarify = (text: string): Reply => ({ text, machine, engine: "Scope check" });
  const available = items.filter((m) => !excluded.includes(m));
  const priorGroup = prior?.axis === "fleet" ? available.filter((m) => prior.ids.includes(m.id)) : undefined;
  const explicit = group.test(q);
  const ref = reference.test(q) && !explicit && !named.length;
  const choose = (all: boolean) =>
    named.length
      ? named
      : ref
        ? (priorGroup ?? [])
        : all || explicit || excluded.length
          ? available
          : [machine];
  function reply(
    rows: Row[],
    text: string,
    decision: Decision,
    extra: Partial<Comparison> = {},
    lead?: Row,
  ): Reply {
    return {
      machine: lead?.machine ?? rows[0]?.machine ?? machine,
      text,
      engine: "Decision review",
      page: "factory",
      source:
        "Applied UTC window · " + [...new Set(rows.map((r) => r.definition).filter(Boolean))].join(", "),
      comparison: { axis: "fleet", ids: ids(rows), metric: "rate", low: false, decision, ...extra },
    };
  }
  const raw = q.replace(/(\d),(\d{3})\b/g, "$1$2").replace(/\bexceed(?:ed|s)?(?=\s*\d)/g, "above");
  const amounts = raw.match(numeric) ?? [];
  const newGoal =
    prior?.decision?.objective &&
    !explicit &&
    !named.length &&
    /^(?:and|how about|what about|instead|now) (?:for )?(?:unplanned )?(?:downtime|stops|mtbf|reliability|waste(?: rate| units)?)[ ?]*$/.test(
      q,
    );
  const priorityAsk =
    newGoal ||
    /\b(priorit\w*|investigate first|focus on|review first|most attention|start with|tackle first|look at first|address first)\b/.test(
      q,
    );
  const brief =
    /\b(management|manager|factory|executive|plant|fleet)\b/.test(q) &&
    /\b(briefing|brief|summary|overview|recap)\b/.test(q);
  const data =
    /\b(data health|report health|data quality|missing (?:reports?|intervals?|data)|report coverage|delayed (?:reports?|updates?)|freshness|revisions?|incomplete reports?|late reports?)\b/.test(
      q,
    );
  const run = /\b(consecutive|in a row|streak|back.to.back|straight hours)\b/.test(q);
  const compare = /\bfirst\b.*\blast\b/.test(q);
  const movement =
    compare ||
    /\b(getting better|getting worse|improv(?:ing|ed)|worsen(?:ing|ed)|deteriorat(?:ing|ed)|better or worse|trend(?:ing|s)?)\b/.test(
      q,
    );
  const per = /\bper\s*(?:1000|thousand|1k)\b/.test(raw);
  const priorSim = prior?.decision?.panel === "What-if simulator" ? prior.decision : undefined;
  const again =
    priorSim &&
    /^(?:and|instead|what about|how about|what if)\s+\d+(?:\.\d+)?\s*(?:%|percent)\s*\??$/.test(q);
  const goal =
    /\b(reach|hit|achieve|goal|bring .* down to|reduc\w* .* to|cut\w* .* to|meet|target (?:of )?\d+|get .* to)\b/.test(
      q,
    ) && !run;
  const scenario =
    again ||
    (/\b(what if|simulate|simulation|scenario|if .*waste|if waste|reduc\w*|cut|trim|eliminate|lower .* by)\b/.test(
      q,
    ) &&
      !priorityAsk) ||
    (goal && /\b(waste|units|target|goal)\b/.test(q));
  const between = raw.match(/\bbetween\s+(\d+(?:\.\d+)?)\s*%?\s+(?:and|to)\s+(\d+(?:\.\d+)?)\s*%?/);
  const rules = thresholds(raw, "rate");
  const pair = between || rules.length > 1;
  if (
    !scenario &&
    !run &&
    !per &&
    !movement &&
    !data &&
    !brief &&
    !priorityAsk &&
    !pair &&
    /\bbetween\s+[-.\d]/.test(raw)
  )
    return clarify("Specify an inclusive range with two nonnegative bounds.");
  if (!(data || brief || run || movement || per || scenario || pair || priorityAsk)) return;
  if (
    /\b(?:past|previous|next)\s+\d+|last night|tomorrow|month|previous day|this week|\blast\s+\d+/.test(q) &&
    !compare
  )
    return clarify("Set the historical UTC window first.");
  if (/\b(forecast\w*|predict\w*|d-[a-z]|defects?|tags?|root cause|guarantee\w*)\b/.test(q))
    return clarify("Choose a recorded measure without predictions, causes or defect filters.");
  if (
    /(?:^|\s)(?:[a-z]+[- ]?)?\d{1,2}:\d{2}\b|\b(last|prior|previous|next|past|coming) (?:week|year|month|day|quarter|shift)\b/.test(
      q,
    )
  )
    return clarify("Set the historical UTC window first.");
  if ((ref || newGoal) && !priorGroup?.length)
    return clarify("No machines in scope. Name the machines to review.");
  if (scenario) {
    const error =
      "Specify one waste reduction by 0–100% or a waste rate goal to reach (up to two decimals). Production stays fixed.";
    const percentage = raw.match(/(?:^|\s)(\d+(?:\.\d{1,2})?)\s*(?:%|percent\b)/);
    if (
      !percentage ||
      amounts.length !== 1 ||
      Number(percentage[1]) > 100 ||
      /\b(points?|downtime|stops?|increas\w*|doub\w*|grow\w*|below|under|less than|per|hours?|days?|cut production|reduce production)\b/.test(
        q,
      ) ||
      (!again && !/\b(waste|rejection\w*|rejects?)\b/.test(q))
    )
      return clarify(error);
    const amount = Number(percentage[1]);
    const target = again ? priorSim.goal != null : goal;
    if (
      !target &&
      !again &&
      !/\b(reduc\w*|cuts?|trim|fewer|less|drop\w*|lower|eliminate|decreas\w*)\b/.test(q)
    )
      return clarify(error);
    if (!again && !target && /\b(?:to|at)\s+\d/.test(q)) return clarify(error);
    const plant = explicit || (/\bcombined\b/.test(q) && named.length <= 1);
    const scope =
      again && !named.length ? (priorGroup ?? []) : plant && !ref ? available : choose(!named.length && !ref);
    const affected =
      again && !named.length ? priorSim.affected : named.length ? named.map((m) => m.id) : undefined;
    const rows = await readRows(scope, range, ["rate"]);
    const spec: Decision = {
      panel: "What-if simulator",
      affected,
      ...(target ? { goal: amount } : { reduction: amount }),
    };
    const result = simulate(rows, range, affected, spec.reduction, spec.goal);
    return result ? reply(rows, result.lines.join("\n"), spec) : clarify(uncertain);
  }
  if (pair) {
    const help = "Use two supported measures with compatible units and AND or OR, or an inclusive range.";
    if (
      amounts.length !== 2 ||
      /-\s*\d/.test(raw) ||
      /\b(not|except when|average|combined|exclusive|top|bottom)\b/.test(raw)
    )
      return clarify(help);
    let a: Rule, b: Rule;
    const either = !between && /\bor\b/.test(raw);
    if (between) {
      const m = clause(raw, detect);
      if (!m || Number(between[1]) > Number(between[2])) return clarify(help);
      a = { metric: m, value: Number(between[1]), op: ">=" };
      b = { metric: m, value: Number(between[2]), op: "<=" };
    } else {
      const parts = raw.split(/\s+(?:and|or|&|plus)\s+/);
      if (parts.length !== 2) return clarify(help);
      const first = clause(parts[0], detect),
        second =
          clause(parts[1], detect) ??
          (!detect(parts[1]) && /^(?:above|under|below|over|at least|at most|[<>])/.test(parts[1])
            ? first
            : undefined);
      if (
        !first ||
        !second ||
        thresholds(parts[0], first).length !== 1 ||
        thresholds(parts[1], second).length !== 1
      )
        return clarify(help);
      a = { ...rules[0], metric: first };
      b = { ...rules[1], metric: second };
    }
    const fields = [...new Set([a.metric, b.metric])];
    const rows = await readRows(choose(true), range, fields);
    const known = rows.filter((r) => fields.every((m) => value(r, m) != null));
    const shown = order(
      known.filter((r) => {
        const x = matches(value(r, a.metric), a),
          y = matches(value(r, b.metric), b);
        return either ? x || y : x && y;
      }),
      a.metric,
      false,
    );
    return reply(
      shown,
      [
        label(a) + (either ? " OR " : " AND ") + label(b),
        shown.length + " of " + rows.length + " match · " + (rows.length - known.length) + " unmeasured",
        ...shown.map((r) => r.machine.name + " · " + fields.map((m) => format(value(r, m), m)).join(" · ")),
      ].join("\n"),
      { panel: "Summary" },
      { scope: ids(rows), fields, metric: a.metric, rule: a, second: b, either },
    );
  }
  if (data) {
    const rows = await readRows(choose(true), range, ["rate"]);
    return reply(
      rows,
      [
        "Report health · historical window",
        ...(await Promise.all(rows.map(async (r) => r.machine.name + " · " + (await health(r, range))))),
      ].join("\n"),
      { panel: "Data health" },
    );
  }
  if (run) {
    if (
      amounts.length ||
      /\b(below|within|under|downtime|stops?|days?)\b/.test(q) ||
      !/\b(target|breach\w*|limit)\b/.test(q)
    )
      return clarify("Ask for consecutive hours above the recorded waste target.");
    const rows = await readRows(choose(/\b(machines|lines|makers)\b/.test(q)), range, ["rate"]);
    return reply(
      rows,
      (
        await Promise.all(
          rows.map(
            async (r) =>
              r.machine.name +
              " · " +
              ((await streak(r, range)) ?? "Unavailable. Complete hourly evaluations required."),
          ),
        )
      ).join("\n"),
      { panel: "Trends" },
    );
  }
  if (per) {
    if (!/\b(wast\w*|reject\w*)\b/.test(q) || amounts.length > 1 || /\b(downtime|stops?|hours?)\b/.test(q))
      return clarify("Ask for waste per 1,000 units produced.");
    const low = /\b(best|lowest|least|fewest)\b/.test(q);
    const rows = order(
      await readRows(choose(/\b(which|rank|compare|machines)\b/.test(q)), range, ["rate"]),
      "rate",
      low,
    );
    if (!bounds(rows, range)) return clarify(uncertain);
    const line = (rs: Row[]) =>
      fmt(total(rs, "rate")! * 10) +
      " waste per 1,000 produced (" +
      fmt(total(rs, "units")) +
      " / " +
      fmt(total(rs, "production")) +
      ")";
    return reply(
      rows,
      explicit && !/\b(which|rank|each|compare)\b/.test(q)
        ? "Combined · " + line(rows)
        : rows.map((r) => r.machine.name + " · " + line([r])).join("\n"),
      { panel: "Summary" },
      { low },
    );
  }
  if (movement) {
    if (!compare && !/\b(waste|wastage|rejection|rejects)\b/.test(q))
      return clarify("Specify a waste rate trend and the machines to compare.");
    const size = raw.match(/\bfirst (\d+) hours?\b.*\blast (\d+) hours?\b/);
    if (
      (amounts.length && (!size || amounts.length !== 2 || size[1] !== size[2] || Number(size[1]) < 1)) ||
      /\b(downtime|stops?|cases?|compliance|units|days?|weeks?|mtbf|production|output)\b/.test(q)
    )
      return clarify(
        "Compare weighted waste rates for two equal windows, for example first 2 hours vs last 2 hours.",
      );
    const span = size ? Number(size[1]) : undefined;
    const rows = await readRows(choose(/\b(machines|lines|makers)\b/.test(q)), range, ["rate"]);
    const show = (rs: Row[]) => names(rs) + " · " + (trend(rs, range, span)?.text ?? trendUnavailable);
    const lines = rows.length > 1 && !/\b(each|which|by machine)\b/.test(q) ? [show(rows)] : [];
    return reply(rows, [...lines, ...rows.map((r) => show([r]))].join("\n"), { panel: "Trends", span });
  }
  if (brief || priorityAsk) {
    if (amounts.length || /\b(caused|cause|why|impossible|best fix|solution)\b/.test(q))
      return clarify(
        "Choose one objective and filter the machines before prioritizing. The records do not prove a cause.",
      );
    const options: Objective[] = [];
    if (/\b(downtime|time lost|time down)\b/.test(q)) options.push("downtime");
    if (/\b(stops?|stoppages?|interruptions?)\b/.test(q)) options.push("stops");
    if (/\b(mtbf|reliability)\b/.test(q)) options.push("mtbf");
    if (/\b(waste|rejections?)\b/.test(q))
      options.push(/\b(rate|percentage|percent)\b/.test(q) ? "rate" : "units");
    if (
      options.length > 1 ||
      (/\b(compliance|planned|quality|production|throughput|uptime|output|cases?)\b/.test(q) && !brief)
    )
      return clarify(
        "Choose one objective · waste units, waste rate, unplanned downtime, stop count or MTBF.",
      );
    const objective = options[0] ?? "units";
    const rows = order(
      await readRows(newGoal ? priorGroup! : choose(true), range, ["rate", "downtime", "stops", objective]),
      objective,
      objective === "mtbf",
    );
    const { leaders } = focus(rows, objective, range);
    return reply(
      rows,
      ["Objective · " + metrics[objective][0] + " · " + names(rows), ...summary(rows, range, objective)].join(
        "\n",
      ),
      { panel: "Summary", objective },
      { metric: objective, low: objective === "mtbf", tie: leaders.length > 1 },
      leaders[0],
    );
  }
}
