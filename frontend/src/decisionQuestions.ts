import { scenarioQuestion } from "./scenarios";
import {
  priorityScore,
  rankingNote,
  agedCases,
  track,
  historyNote,
  investigate,
  watches,
  type Weights,
} from "./analyst";
import type { Comparison } from "./analysis";
import type { Equipment } from "./main";
import type { Context, Reply } from "./tools";
import { type Metric, metrics } from "./metrics";
import { type Row, type Rule, readRows, matches, order, format, value, total } from "./factory";
import { thresholds } from "./factoryQuestions";
import {
  type Decision,
  type Objective,
  summary,
  trend,
  trendUnavailable,
  runEvidence,
  health,
  names,
  focus,
  uncertain,
  bounds,
} from "./decision";
import { fmt, date } from "./presentation";

type Input = {
  marked: string;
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
  marked,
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
  const aging =
    /\b(overdue|past due|missed deadlines?|older than|open (?:longer than|over|for more than))\b/.test(q);
  const investigateAsk =
    /\b(root cause|correlat\w*|associated with|linked to|what drove|driving waste|investigate waste|possible causes?)\b/.test(
      q,
    );
  const outcomes =
    /\b(action outcomes?|impact of (?:the )?actions?|action effectiveness|track recommendations?|previous (?:actions?|recommendations?)|corrective actions?|actions? (?:help|work|improve)\w*|recommendations? (?:help|work|improve)\w*)\b/.test(
      q,
    );
  const alert =
    /\b(emerging issues?|early warnings?|watch list|watchlist|recurring problems?|proactive (?:signals?|alerts?)|what should (?:we|i) watch)\b/.test(
      q,
    );
  const analyst = aging || investigateAsk || outcomes || alert;
  if (analyst && ref && !priorGroup?.length) return clarify("No machines in scope. Choose a group first.");
  if (analyst && /\b(yesterday|tomorrow|next|last|past \d|weeks?|months?|prediction|forecast)\b/.test(q))
    return clarify("Use the applied historical window. Action history covers all dates.");
  if (aging) {
    if (!/\b(investigations?|cases?|tickets?|overdue|past due|deadlines?)\b/.test(q))
      return clarify("Specify unresolved cases and a time cutoff.");
    const cutoff = q.match(
      /\b(?:older than|longer than|more than|over|after|limit of)\s+(\d+)\s+(hours?|days?)\b/,
    );
    if (
      !cutoff ||
      Number(cutoff[1]) < 1 ||
      (q.match(/\d+/g) ?? []).length !== 1 ||
      Number(cutoff[1]) > 36500 ||
      /\b(closed|resolved|assigned|escalated|verification)\b/.test(q)
    )
      return clarify(
        "No approved due dates are recorded. Ask for unresolved investigations older than a specific number of hours or days.",
      );
    const onlyOpen = /\bopen\b/.test(q);
    const now = Date.now(),
      threshold = now - Number(cutoff[1]) * (cutoff[2].startsWith("day") ? 24 : 1) * 3600000;
    const list = await Promise.all(
      choose(true).map(async (m) => ({ m, count: await agedCases(m, threshold, onlyOpen) })),
    );
    if (!list.length || list.some((x) => x.count == null))
      return clarify("Cannot rank unresolved cases with incomplete history.");
    list.sort((a, b) => b.count! - a.count!);
    return {
      machine: list[0].m,
      engine: "Case age",
      source: "All dates · " + date(new Date(now).toISOString()),
      text: [
        (onlyOpen ? "Open" : "Unresolved") +
          " cases created before " +
          date(new Date(threshold).toISOString()) +
          " · age cutoff only. No approved due dates.",
        ...list.map((x) => x.m.name + " · " + x.count),
      ].join("\n"),
      comparison: {
        axis: "fleet",
        metric: "cases",
        ids: list.map((x) => x.m.id),
        low: false,
        tie: list.length > 1 && list[0].count === list[1].count,
      },
    };
  }
  if (analyst) {
    if (
      (/\b(d-[a-z])\b/.test(q) && !investigateAsk) ||
      /\d+%|\b(guarantee|predict|prove|exact cause)\b/.test(q)
    )
      return clarify(
        "Request recorded signals or reviewed action comparisons. A cause cannot be established.",
      );
    const fleet = alert || outcomes || /\b(machines|all|compare|which machine)\b/.test(q);
    const rows = await readRows(choose(fleet), range, ["rate", "downtime", "stops"]);
    const tag = q.match(/\bd-[a-z]\b/)?.[0]?.toUpperCase();
    const lines = await Promise.all(
      rows.map(
        async (r) =>
          r.machine.name +
          " · " +
          (investigateAsk ? await investigate(r, range, tag) : await track(r.machine)),
      ),
    );
    return reply(
      rows,
      [
        ...(alert ? watches(rows, range) : []),
        investigateAsk ? "Hourly associations · applied UTC window" : historyNote,
        ...lines,
      ].join("\n"),
      { panel: "Investigation signals" },
    );
  }
  const raw = q.replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/\bexceed(?:ed|s)?(?=\s*\d)/g, "above");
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
  const per = raw.match(/\bper\s*(\d+(?:\.\d+)?|thousand|1k)\b/);
  const scenario =
    !run &&
    !compare &&
    !priorityAsk &&
    ((/\b(what if|simulate|scenario|simulation|if .*waste|if waste|reduc\w*|cuts?|trim|eliminate|lower .* by|reach|achieve|hit|goal|meet|minimum percentage|needed for|target (?:of )?\d+|get .* to|bring .* down to)\b/.test(
      q,
    ) &&
      /\b(waste|rejections?|rejects?|target|units|goal|simulate|scenario|what if)\b/.test(q)) ||
      (/\b(can we|possible|minimum|needed|improving|alone)\b/.test(q) &&
        /\b(below|under|at most|less than)\b/.test(q)) ||
      (prior?.decision?.panel === "What-if simulator" &&
        /^(and|instead|now|how about|what about|remaining|how far|how many more|can we still|would that|does that|what.s (?:left|the gap))\b/.test(
          q,
        ) &&
        /%|\b(percent|gap|remaining|left|how far|how many more)\b/.test(q)));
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
  if (scenario) return scenarioQuestion({ q, marked, ctx, prior, named, available, ref, explicit, machine });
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
    const ranked = /\b(which|longest|most|rank|compare|highest)\b/.test(q);
    const rows = await readRows(choose(ranked || /\b(machines|lines|makers)\b/.test(q)), range, ["rate"]);
    const records = await Promise.all(rows.map(async (r) => ({ r, e: await runEvidence(r, range) })));
    if (ranked && (!bounds(rows, range) || records.some((x) => !x.e)))
      return clarify("Unavailable. Complete hourly evaluations required for every selected machine.");
    records.sort((a, b) => (b.e?.best ?? -1) - (a.e?.best ?? -1));
    const tie = records.length > 1 && records[0].e?.best === records[1].e?.best;
    return reply(
      records.map((x) => x.r),
      [
        ...records.map(
          (x) =>
            x.r.machine.name + " · " + (x.e?.text ?? "Unavailable. Complete hourly evaluations required."),
        ),
        ...(tie ? ["Tie at the longest run."] : []),
      ].join("\n"),
      { panel: "Trends" },
      { tie },
    );
  }
  if (per) {
    if (!/\b(wast\w*|reject\w*)\b/.test(q) || amounts.length > 1 || /\b(downtime|stops?|hours?)\b/.test(q))
      return clarify("Ask for waste per 1,000 units produced.");
    const base = per[1] === "thousand" || per[1] === "1k" ? 1000 : Number(per[1]);
    if (!Number.isSafeInteger(base) || base < 1 || base > 1000000)
      return clarify("Use a positive whole number up to 1,000,000.");
    const low = /\b(best|lowest|least|fewest)\b/.test(q);
    const rows = order(
      await readRows(choose(/\b(which|rank|compare|machines)\b/.test(q)), range, ["rate"]),
      "rate",
      low,
    );
    if (!bounds(rows, range)) return clarify(uncertain);
    const line = (rs: Row[]) =>
      fmt((total(rs, "units")! * base) / total(rs, "production")!) +
      " waste per " +
      fmt(base) +
      " produced (" +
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
    const rows = await readRows(choose(/\b(which machine|machines|lines|makers)\b/.test(q)), range, ["rate"]);
    if (/\b(most|least|largest|biggest|contribut\w*)\b/.test(q) && rows.length > 1) {
      const overall = trend(rows, range, span);
      if (!overall || rows.some((r) => !trend([r], range, span))) return clarify(trendUnavailable);
      const contribution = /\b(contribut\w*|drove)\b/.test(q);
      const change = rows.map((r) => {
        const t = trend([r], range, span)!;
        const diff = contribution ? 100 * (t.last.w / overall.last.p - t.first.w / overall.first.p) : t.delta;
        return { r, diff };
      });
      const direction =
        (/\b(worse|worsened|increase|rose)\b/.test(q) ? -1 : 1) * (/\bleast\b/.test(q) ? -1 : 1);
      change.sort((a, b) => direction * (a.diff - b.diff));
      return reply(
        change.map((x) => x.r),
        [
          contribution
            ? "Contribution to factory rate change · last minus first, using each period’s total output"
            : "Machine rate change · last minus first",
          ...change.map(
            (x) =>
              x.r.machine.name +
              " · " +
              (x.diff > 0 ? "+" : "") +
              x.diff.toLocaleString("en-US", { maximumFractionDigits: 4 }) +
              " pp",
          ),
          "Negative means a decrease. Positive means an increase.",
        ].join("\n"),
        { panel: "Trends", span },
        { tie: Math.abs(change[0].diff - change[1].diff) < 1e-9 },
      );
    }
    const show = (rs: Row[]) => names(rs) + " · " + (trend(rs, range, span)?.text ?? trendUnavailable);
    const lines = rows.length > 1 && !/\b(each|which|by machine)\b/.test(q) ? [show(rows)] : [];
    return reply(rows, [...lines, ...rows.map((r) => show([r]))].join("\n"), { panel: "Trends", span });
  }
  if (brief || priorityAsk) {
    if (/\b(caused|cause|why|impossible|best fix|solution)\b/.test(q))
      return clarify(
        "Choose one objective and filter the machines before prioritizing. The records do not prove a cause.",
      );
    const options: Objective[] = [];
    if (/\b(downtime|time lost|time down)\b/.test(q)) options.push("downtime");
    if (/\b(stops?|stoppages?|interruptions?)\b/.test(q)) options.push("stops");
    if (/\b(mtbf|reliability)\b/.test(q)) options.push("mtbf");
    if (/\b(waste|rejections?)\b/.test(q))
      options.push(/\b(rate|percentage|percent)\b/.test(q) ? "rate" : "units");
    if (/\b(compliance|planned|quality|production|throughput|uptime|output|cases?)\b/.test(q) && !brief)
      return clarify(
        "Choose one objective · waste units, waste rate, unplanned downtime, stop count or MTBF.",
      );
    if (options.length > 1 && /\b(or|instead of|exclude|excluding|without|not)\b/.test(q) && !excluded.length)
      return clarify("Name the objectives to combine using AND, or choose a single objective.");
    if (options.length > 1) {
      const weights: Weights = {};
      if (amounts.length) {
        if (/[-+]\s*\d/.test(q)) return clarify("Specify positive weights totaling 100%.");
        const matches = [
          ...q.matchAll(
            /(\d+(?:\.\d+)?)\s*%\s*(?:on |for )?(waste rate|waste units|waste|downtime|unplanned downtime|stops|mtbf|reliability)\b/g,
          ),
        ];
        for (const m of matches) {
          const metric: Objective =
            m[2] === "waste" || m[2] === "waste units"
              ? "units"
              : m[2] === "waste rate"
                ? "rate"
                : m[2].includes("downtime")
                  ? "downtime"
                  : m[2] === "stops"
                    ? "stops"
                    : "mtbf";
          weights[metric] = Number(m[1]);
        }
        if (
          matches.length !== amounts.length ||
          amounts.length !== options.length ||
          options.some((k) => !(weights[k]! > 0)) ||
          Math.abs(Object.values(weights).reduce((a, b) => a + b, 0) - 100) > 1e-8
        )
          return clarify(
            "Specify one positive weight per objective totaling 100%, for example 60% waste and 40% downtime.",
          );
      } else for (const m of options) weights[m] = 1;
      const rows = await readRows(choose(true), range, ["rate", "downtime", "stops", ...options]);
      const result = priorityScore(rows, range, weights);
      if (!result.ranked.length) return clarify(result.text);
      return reply(
        result.ranked.map((x) => x.row),
        [
          amounts.length ? "Weighted objectives" : "Equal weights",
          result.description,
          result.text,
          ...result.ranked.map((r) => r.label),
          rankingNote,
        ].join("\n"),
        { panel: "Summary", weights },
        { fields: options, tie: result.leaders.length > 1 },
      );
    }
    if (amounts.length) return clarify("Choose an objective or supply weights for at least two measures.");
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
