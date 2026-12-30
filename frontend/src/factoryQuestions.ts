import type { Comparison } from "./analysis";
import type { Equipment } from "./main";
import type { Context, Reply } from "./tools";
import { fmt } from "./presentation";
import { metrics, type Metric, higherIsBetter, scopeLabel } from "./metrics";
import {
  readRows,
  total,
  priority,
  order,
  value,
  format,
  contribution,
  matches,
  type Rule,
  type Row,
  additive,
} from "./factory";

const counts: Record<string, number> = {
  first: 1,
  second: 2,
  third: 3,
  fourth: 4,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
};
const count = (word: string) => counts[word] ?? parseInt(word, 10);
const limitWords =
  /\b(at least|no less than|at most|no more than|more than|greater than|higher than|less than|fewer than|lower than|exceeds?|exceeded|above|over|below|under|exactly|equal to)\s*(\d+(?:\.\d+)?)|(>=|<=|>|<|=)\s*(\d+(?:\.\d+)?)/g;
export function thresholds(q: string, m: Metric): Rule[] {
  const results: Rule[] = [];
  for (const found of q.matchAll(limitWords)) {
    const op = found[1] ?? found[3];
    const value = Number(found[2] ?? found[4]);
    results.push({
      metric: m,
      value,
      op: /^(at least|no less than|>=)$/.test(op)
        ? ">="
        : /^(at most|no more than|<=)$/.test(op)
          ? "<="
          : /exactly|equal to|=/.test(op)
            ? "="
            : /less|fewer|below|lower|under|</.test(op)
              ? "<"
              : ">",
    });
  }
  if (/\b(zero|no) (?:unplanned )?(?:stops?|breaches|downtime|waste|cases|defects|failures)\b/.test(q))
    results.push({ op: "=", value: 0, metric: m });
  return results;
}

type Input = {
  q: string;
  ctx: Context;
  machine: Equipment;
  named: Equipment[];
  excluded: Equipment[];
  prior?: Comparison;
  detect: (s: string) => Metric | undefined;
  scope: boolean;
  follow: boolean;
  tag?: string;
};
export async function factoryQuestion({
  q,
  ctx,
  machine,
  named,
  excluded,
  prior,
  detect,
  scope,
  follow,
  tag,
}: Input): Promise<Reply | undefined> {
  const clarify = (text: string): Reply => ({ machine, text, engine: "Scope check" });
  const raw = q
    .replace(/\b0 (?=(?:unplanned )?(?:stops?|breaches|cases|failures)\b)/g, "zero ")
    .replace(
      /\b(\d+(?:\.\d+)?)(%?) or (more|higher|less|lower)\b/g,
      (_, n, u, op) => (["more", "higher"].includes(op) ? "at least " : "at most ") + n + u,
    )
    .replace(/(\d),(\d{3})\b/g, "$1$2")
    .replace(/\bexceed(?:ed|s)?(?=\s*\d)/g, "above");
  const allMachines = q.match(/\ball (?:(one|two|three|four|\d+) )?(?:machines|lines|makers)\b/);
  if (allMachines?.[1] && count(allMachines[1]) !== ctx.items.length)
    return clarify("The requested count does not match the available machines. Check the selection.");
  const specific =
    !!allMachines ||
    /\b(?:all (?:four|machines|lines|makers)|factory|plant|fleet|overall factory|every machine)\b/.test(q);
  const same =
    prior?.axis === "fleet" &&
    !specific &&
    !/\bwhich (machine|line|maker)s?\b/.test(q) &&
    (!named.length || excluded.length > 0) &&
    (follow ||
      /\b(them|those|these|their|same|difference|gap|combined|together|exclude|excluding|except|remaining|instead|only|second|third|fourth|keep|also|above|below)\b/.test(
        q,
      ));
  const fleetAmount =
    !!allMachines &&
    !named.length &&
    /\b(?:how much|how many|what (?:is|was)|what's)\b/.test(q) &&
    /\b(?:waste|production|output|downtime|stops?)\b/.test(q) &&
    !/\b(?:more|less|difference|top|bottom|worst|best|per|by|which|above|below|over|under)\b/.test(q);
  const sum =
    fleetAmount ||
    /\b(combined|combine|altogether|together|sum|grand total|factory.total|plant.total|overall|total|average)\b/.test(
      q,
    );
  const delta =
    /\b(difference|gap|delta|how (?:many|much) (?:more|less|higher|lower|fewer|longer|shorter)|how (?:many|much) (?:more|less|longer|shorter) .* than|by how much)\b/.test(
      q,
    );
  const priorityAsk =
    /\b(priorit\w*|investigate first|focus on|review first|most attention|start with|biggest contributor)\b/.test(
      q,
    );
  const shareAsk =
    /\b(contributions?|share|account\w* for|contribute\w*)\b/.test(q) &&
    /\b(waste|factory|plant|fleet)\b/.test(q) &&
    !tag &&
    !/\b(tags?|defects?|pareto)\b/.test(q);
  const ordinal = raw.match(/\b(first|second|third|fourth|\d+(?:st|nd|rd|th))\b/);
  const top = raw.match(/\b(?:top|bottom|worst|best|highest|lowest)\s+(\d+|one|two|three|four)\b/);
  const wordRank =
    ordinal && /\b(highest|lowest|largest|smallest|worst|best|most|fewest|rank|place|longest)\b/.test(raw);
  const rank = wordRank ? count(ordinal[1]) : undefined;
  const n = top ? count(top[1]) : undefined;
  const analytical = /\b(factory|plant|executive|fleet summary|management summary)\b/.test(q);
  const overview = analytical && /\b(summary|overview|performance|dashboard|briefing|status)\b/.test(q);
  const askingPriority =
    priorityAsk &&
    (scope || analytical || (!named.length && /\b(priorit\w*|investigate first|review first)\b/.test(q)));
  const byHour = /\b(hourly|which hour|what hour|each hour|when|hours (?:above|below|exceed\w*))\b/.test(q);
  const parts = raw.split(/\s*(?:,|&|\band\b|\bplus\b|\balongside\b|\bversus\b|\bvs\b|\bas well as\b)\s*/);
  const fields = [...new Set(parts.map(detect).filter((m): m is Metric => !!m))];
  const multi = fields.length > 1;
  const resume =
    (same || (follow && named.length > 0 && prior?.axis === "fleet")) && prior?.fields && !fields.length;
  const m =
    shareAsk || askingPriority
      ? "units"
      : (fields[0] ?? (same || resume ? prior?.metric : undefined) ?? "rate");
  const rules = thresholds(raw, m);
  const wantsSum =
    (analytical &&
      !scope &&
      !/\b(highest|lowest|best|worst|top|bottom|each|per|rank|compare)\b/.test(q) &&
      fields.length > 0) ||
    (sum &&
      (scope || same || analytical || excluded.length > 0 || /\b(combined|altogether|sum)\b/.test(q)) &&
      !/\b(rank|highest|lowest|most|fewest|largest|smallest|each|per machine|compare|by machine)\b/.test(
        q,
      )) ||
    !!(same && prior?.aggregate && follow && !rules.length && !rank && !top && !delta);
  const excludes = /\b(except|exclude|excluding|without|leave out|omit)\b/.test(q);
  const need =
    multi ||
    delta ||
    rules.length ||
    wantsSum ||
    rank != null ||
    n != null ||
    excludes ||
    shareAsk ||
    askingPriority ||
    overview ||
    resume ||
    analytical ||
    m === "longest" ||
    (same && named.length === 0 && !!prior?.fields && !!fields.length);
  if (/^(why|explain)\b/.test(q) && !scope && rules.length) return;
  if (!need) return;
  if (byHour) {
    if (!multi && !rules.length && !excludes && !rank && !top && !delta && !overview) return;
    return clarify("Choose a single hourly measure, or compare the full applied window.");
  }
  if (excludes && !excluded.length) return clarify("Name the machines to exclude.");
  if (rules.length > 1 || (multi && rules.length))
    return clarify("Choose one metric and one comparison threshold at a time.");
  if (/\baverage\b/.test(q) && m !== "rate")
    return clarify("Choose a total or specify the denominator for this average.");
  if (
    !fields.length &&
    !same &&
    !resume &&
    !shareAsk &&
    !askingPriority &&
    !overview &&
    !/\b(compare|waste|performance)\b/.test(q)
  )
    return clarify("Which metric should I use for this selection?");
  if (tag && !["tags", "share", "observations"].includes(m))
    return clarify("Choose a tag count, share or inspection quantity for this defect.");
  if (rank === 0 || n === 0) return clarify("Rank positions start at one.");
  const rule = rules[0];
  if (rule) {
    if (
      !Number.isFinite(rule.value) ||
      (/%|\bpercent\b/.test(q) && metrics[m][1] !== "%") ||
      (/\b(hours?|hrs?)\b/.test(q) && metrics[m][1] === " min") ||
      (/\bminutes?\b/.test(q) && metrics[m][1] === " h")
    )
      return clarify(
        "Use the displayed unit for " + metrics[m][0] + " (" + (metrics[m][1].trim() || "count") + ").",
      );
  }
  const base =
    named.length && !shareAsk
      ? named
      : same && prior
        ? ctx.items.filter((e) => prior.ids.includes(e.id))
        : ctx.items;
  const selected = base.filter((e) => !excluded.includes(e));
  if (tag && fields.length > 1) return clarify("Choose one defect metric for this comparison.");
  if (/\b(?:top|bottom|worst|best)\b/.test(q) && rule && top)
    return clarify("Ask for the threshold first, then rank the matching machines.");
  if (rule && rank) return clarify("Filter the machines before asking for a rank.");
  if (!selected.length) return clarify("No machines remain in this selection. Choose a new group.");
  if (delta && selected.length !== 2) return clarify("Choose two machines to calculate a difference.");
  const low =
    !rule &&
    (/\b(lowest|least|fewest|smallest|bottom|shortest)\b/.test(q) ||
      (/\bbest\b/.test(q) && !higherIsBetter(m)) ||
      (/\bworst\b/.test(q) && higherIsBetter(m)));
  const measures: Metric[] = overview
    ? ["rate", "units", "production", "downtime", "stops"]
    : askingPriority
      ? ["units", "rate", "downtime"]
      : resume
        ? prior.fields!
        : fields.length && !shareAsk
          ? fields
          : [m];
  if (measures.length > 6) return clarify("Choose up to six measures per comparison.");
  const includeOutput=wantsSum&&measures.length===1&&measures[0]==="units";
  const data = await readRows(selected, ctx.range,includeOutput?["rate"]:measures, tag);
  const main = measures[0];
  const all = order(data, main, low);
  const valid = all.filter((r) => value(r, main) != null);
  const missing = all.length - valid.length;
  const unique = [...new Set(valid.map((r) => value(r, main)))];
  let shown = all;
  const label = (k: Metric) =>
    tag && ["tags", "share", "observations"].includes(k)
      ? tag + " " + (k === "observations" ? "inspection quantity" : k === "share" ? "tag share" : "tags")
      : metrics[k][0];
  const line = (r: Row) =>
    r.machine.name + " · " + measures.map((k) => label(k) + " " + format(value(r, k), k)).join(" · ");
  const detail = (r: Row) => r.machine.name + " · " + format(value(r, main), main);
  const scopeNames = selected.map((e) => e.name).join(", ");
  const groupRate = () =>
    format(total(data, "rate"), "rate") +
    " (" +
    fmt(total(data, "units")) +
    " waste / " +
    fmt(total(data, "production")) +
    " produced)";
  let text = "";
  if (delta) {
    text = measures
      .map((k) => {
        const pair = order(data, k, false),
          x = value(pair[0], k),
          y = value(pair[1], k);
        if (x == null || y == null) return label(k) + " difference unavailable. Both readings are required.";
        return (
          label(k) +
          " difference · " +
          fmt(x - y) +
          (metrics[k][1] === "%"
            ? x - y === 1
              ? " percentage point"
              : " percentage points"
            : metrics[k][1]) +
          " · " +
          pair[0].machine.name +
          " " +
          format(x, k) +
          (x === y ? " = " : " > ") +
          pair[1].machine.name +
          " " +
          format(y, k)
        );
      })
      .join("\n");
  } else if (overview || askingPriority) {
    text =
      (overview ? "Combined waste rate · " + groupRate() + "\n" : "") +
      priority(data) +
      "\n" +
      all.map(line).join("\n");
  } else if (shareAsk) {
    text =
      "Share of recorded waste units · " +
      scopeNames +
      "\n" +
      all
        .filter((r) => !named.length || named.includes(r.machine))
        .map(
          (r) =>
            r.machine.name +
            " · " +
            fmt(contribution(r, data), true) +
            " (" +
            fmt(value(r, "units")) +
            " / " +
            fmt(total(data, "units")) +
            ")",
        )
        .join("\n");
  } else if (rule) {
    shown = valid.filter((r) => matches(value(r, main), rule));
    text =
      shown.length +
      " of " +
      valid.length +
      " measured machines · " +
      label(main) +
      " " +
      rule.op +
      " " +
      format(rule.value, main) +
      "\n" +
      shown.map(detail).join("\n");
  } else if (rank != null || n != null) {
    const pos = rank ?? n!;
    shown = valid.filter((r) =>
      rank != null ? unique.indexOf(value(r, main)) === pos - 1 : unique.indexOf(value(r, main)) < pos,
    );
    text =
      (rank != null ? "Rank " + rank : (low ? "Bottom " : "Top ") + pos + " distinct ranks") +
      " · " +
      label(main) +
      (low ? " ascending" : " descending") +
      (rank && shown.length > 1 ? " · tie" : "") +
      "\n" +
      (shown.map(line).join("\n") || "No measured value at that rank.");
  } else if (wantsSum) {
    text =
      "Combined · " +
      scopeNames +
      "\n" +
      measures
        .map(
          (k) =>
            label(k) +
            " · " +
            (k === "rate"
              ? groupRate()
              : additive.includes(k)
                ? format(total(data, k), k)
                : "This measure cannot be summed."),
        )
        .join("\n");
    if(includeOutput&&total(data,"rate")!=null)text+=" waste / "+fmt(total(data,"production"))+" produced · "+fmt(total(data,"rate"),true);
    if (measures.some((k) => (k === "rate" || additive.includes(k)) && total(data, k) == null))
      text += "\nIncomplete or incompatible evidence. No partial totals.";
  } else {
    text = all.map(line).join("\n");
  }
  if (missing) text += "\n" + missing + " machine(s) unavailable. Results cover measured values only.";
  const first = shown[0],
    tie =
      first && shown.length > 1 && value(first, main) != null && value(first, main) === value(shown[1], main);
  const comparison: Comparison = {
    axis: "fleet",
    ids: shown.map((r) => r.machine.id),
    metric: main,
    fields: measures,
    aggregate: wantsSum,
    low,
    tag,
    tie,
    leaders: first && !missing ? shown.filter(r=>value(r,main)===value(first,main)).map(r=>r.machine.id):undefined,
    rule,
    scope: selected.map((e) => e.id),
  };
  return {
    machine: first && value(first, main) != null && !tie ? first.machine : machine,
    text: text.trim(),
    comparison,
    engine: "Factory evidence",
    page: "factory",
    source: [...new Set(measures.map(scopeLabel))].join(" · "),
  };
}
