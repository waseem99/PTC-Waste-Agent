import type { Context, Reply } from "./tools";
import type { Equipment } from "./main";
import { readRows, format, value, order, total, type Row } from "./factory";
import { names, simulate, uncertain } from "./decision";
import { metrics, type Metric } from "./metrics";
import { reconciled } from "./briefing";
import { investigate } from "./analyst";
import { fmt, date } from "./presentation";
import { capacity, shortlist, withoutMachines } from "./constraints";

const ranks = ["units", "rate", "production", "stops", "downtime"] as const;
const count = (s: string) => Number(s) || ["", "one", "two", "three", "four"].indexOf(s);
const ids = (rows: Row[]) => rows.map((r) => r.machine.id);
export async function operatorQuestion(
  q: string,
  marked: string,
  ctx: Context,
  named: Equipment[],
  previous?: Reply,
): Promise<Reply | undefined> {
  const prior = previous?.comparison ?? previous?.memory;
  const old = prior?.decision;
  const offline = /\b(offline|shut down|out of service|out of production)\b/.test(q);
  const cause =
    /\b(downtime|stoppages?|stops?)\b/.test(q) &&
    /\b(cause[ds]?|prov\w+|due to|responsible|reason for|lead to|led to|driv\w*|explain)\b/.test(q) &&
    /\b(waste|reject\w*)\b/.test(q);
  const resource = q.match(
    /\b(?:review|inspect|check|visit|prioriti[sz]e|for|which|only|top) (?:the )?(\d+|one|two|three|four) (?:machines?|makers?|lines?|should we|should i|can we|to (?:inspect|review))\b/,
  );
  const slots =
    resource &&
    /\b(technicians?|engineers?|review|inspect|visit|prioriti[sz]e|look at|check first)\b/.test(q);
  const capped =
    /\b(cap(?:ped)?|at most per machine|maximum per machine|most any|limit(?:ed)? to|no more than|at most \d+(?:\.\d+)?% (?:per|on each)|cannot reduce more than)\b/.test(
      q,
    ) &&
    /\b(reduc\w*|cuts?|machine|each)\b/.test(q) &&
    q.includes("%");
  const reverse =
    /\b(?:remove|eliminate|cut|save|avoid)\b/.test(q) &&
    /\b(?:units?|pieces)\b/.test(q) &&
    /\b(?:factory|plant|site|fleet)\b/.test(q) &&
    /\b(?:below|under|at most|less than)\b/.test(q) &&
    q.includes("%");
  const share =
    /\b(percentage|percent|share|proportion|fraction|how much of)\b/.test(q) &&
    /\b(waste|rejects)\b/.test(q) &&
    /\b(came from|account\w* for|contribut\w*|from that machine)\b/.test(q) &&
    /\b(all|factory|total|plant|fleet|that machine)\b/.test(q);
  const explain =
    previous?.intent === "rank" &&
    /^(?:why|explain)\b.*\b(recommend\w*|pick\w*|first|winner|that one|rank\w*)\b/.test(q);
  const narrow =
    /\b(of those|of these|among those|among them|between the tied|of the tied|of the two)\b/.test(q) &&
    prior?.tie;
  const swap =
    /\b(remove|replace|swap)\b/.test(q) &&
    /\b(add|with|for)\b/.test(q) &&
    named.length > 0 &&
    prior?.axis === "fleet" &&
    !reverse;
  const extremes = /\bbest\b/.test(q) && /\bworst\b/.test(q);
  const production =
    named.length === 1 &&
    /\b(did|was|does|is)\b.*\b(produce|production|output|produced)\b/.test(q) &&
    /\b(most|highest|least|lowest)\b/.test(q);
  if (
    ![offline, cause, slots, capped, reverse, share, explain, narrow, swap, extremes, production].some(
      Boolean,
    )
  )
    return;
  const machine = named[0] ?? previous?.machine ?? ctx.current;
  const say = (text: string): Reply => ({ machine, text, engine: "Scope check" });
  if (offline && !/\b(what if|if|suppose|scenario|simulate|would|assuming)\b/.test(q))
    return say("That requires human review. No equipment action is available.");
  if (
    /\b(energy|revenue|profit|costs?|money|electricity|salary|oee|temperature|speed|forecast|tomorrow|future|planned|next|last|yesterday|past|hourly|week|months?|except|exclude|excluding|without|instead of)\b|\d{4}-\d/.test(
      q,
    )
  )
    return say(
      "Use the applied historical window and a single supported measure. I cannot infer additional assumptions.",
    );
  const inherited = !!(explain || swap || narrow || capped || (!named.length && share));
  const range = inherited && previous?.historical ? previous.historical.range : ctx.range;
  if (
    Date.parse(range.start) < Date.parse(ctx.range.start) ||
    Date.parse(range.end) > Date.parse(ctx.range.end)
  )
    return say("Choose the machines and time range again.");
  const source = date(range.start) + " – " + date(range.end);
  const read = (items: Equipment[], fields: Metric[] = []) => readRows(items, range, ["rate", ...fields]);
  const reply = (rows: Row[], text: string, metric: Metric = "rate", extra: Partial<Reply> = {}): Reply => ({
    machine: rows[0]?.machine ?? machine,
    text,
    source,
    engine: "Recorded counts",
    comparison: { axis: "fleet", ids: ids(rows), metric, low: false },
    historical: { range, ids: ids(rows), partial: false },
    ...extra,
  });
  if (
    !offline &&
    (cause || share || narrow || explain || extremes || production || swap) &&
    /[%\d]|\b(after|before|since)\b/.test(q)
  )
    return say("Ask for one comparison within the applied period.");
  if (offline) {
    if (
      !named.length ||
      /\b(transfer|redistribute|replace|shift|move|increase|additional|reroute|reallocate|absorb|hours?|days?|and reduce|instead)\b|[%\d]/.test(
        q,
      )
    )
      return say(
        "Name the machines to exclude. I can only model full-period removal with no transferred production.",
      );
    const rows = await read(ctx.items);
    const kept = rows.filter((r) => !named.includes(r.machine));
    if (!kept.length) return say("No production remains. A waste rate is undefined.");
    if (!reconciled(rows, range)) return say(uncertain);
    return reply(
      rows,
      withoutMachines(
        rows,
        range,
        named.map((m) => m.id),
      ),
      "rate",
      {
        page: "factory",
        comparison: {
          axis: "fleet",
          ids: ids(rows),
          metric: "rate",
          low: false,
          decision: { panel: "Capacity", excluded: named.map((m) => m.id) },
        },
      },
    );
  }
  if (cause) {
    if (
      named.length > 1 ||
      (!named.length && (prior?.axis === "fleet" || /\b(machines|fleet|plant|factory|overall)\b/.test(q)))
    )
      return say("Name one machine to compare waste during hours with and without stops.");
    const [row] = await read([machine], ["downtime"]);
    if (!reconciled([row], range)) return say(uncertain);
    return {
      machine,
      text:
        "These observations cannot establish causation.\n" +
        (await investigate(row, range)) +
        "\nAlternative explanations to check · different production volumes, overlapping defect tags or a common process issue. Compare similar runs and check the independent investigation before attributing cause.",
      source,
      engine: "Aligned observations",
      page: "reliability",
    };
  }
  if (capped || reverse) {
    const numbers = [...q.matchAll(/(\d+(?:\.\d{1,2})?)\s*(?:%|percent\b)/g)];
    const maximum = q.match(
      /\b(?:only|on|using|with|up to|at most) (?:only )?(one|two|three|four|\d+) machines?\b/,
    );
    const slotsAllowed = maximum ? count(maximum[1]) : undefined;
    const target = [
      ...q.matchAll(
        /\b(below|under|less than|at most|target(?: of)?|reach|goal(?: of)?)\s*(\d+(?:\.\d{1,2})?)\s*(?:%|percent\b)/g,
      ),
    ].find(
      (m) =>
        !(m[1] === "at most" && /^\s*(?:per machine|on each|each)/.test(q.slice(m.index! + m[0].length))),
    );
    const inherit = capped && old?.goal != null && !target;
    const cap = numbers.find((x) => !target || x.index !== target.index! + target[0].indexOf(target[2]));
    if (
      named.length ||
      (!target && !inherit) ||
      numbers.length !== (target ? 1 : 0) + (capped ? 1 : 0) ||
      /[-+]\s*\d|\d+\.\d{3}|(?:^|\s)\.\d/.test(q) ||
      (slotsAllowed != null && (!capped || slotsAllowed < 1 || slotsAllowed > ctx.items.length)) ||
      q
        .replace(maximum?.[0] ?? "", "")
        .replace(/\d+(?:\.\d+)?\s*(?:%|percent\b)/g, "")
        .match(/[\d%]/) ||
      (inherit &&
        (prior?.ids.length !== ctx.items.length || old?.cuts || old?.affected || old?.reduction != null))
    )
      return say("State a factory goal and, if needed, one maximum waste reduction per machine.");
    const goal = target ? Number(target[2]) : old!.goal!;
    const strict = target ? /below|under|less/.test(target[1]) : !!old!.strict;
    const rows = await read(ctx.items);
    if (!reconciled(rows, range)) return say(uncertain);
    const sim = simulate(rows, range, undefined, undefined, goal, undefined, strict);
    if (!sim) return say("Choose a valid factory waste target. Rates cannot go below zero.");
    const decision = { panel: "What-if simulator" as const, goal, strict };
    const limit = cap ? Number(cap[1]) : undefined;
    if (capped && (limit == null || limit > 100)) return say("Specify the maximum percentage per machine.");
    return reply(
      rows,
      limit != null ? capacity(rows, range, goal, strict, limit, slotsAllowed) : sim.lines.join("\n"),
      "rate",
      {
        comparison: {
          axis: "fleet",
          ids: ids(rows),
          metric: "rate",
          low: false,
          decision: capped ? { panel: "Capacity", cap: limit, goal, strict, slots: slotsAllowed } : decision,
        },
        page: "factory",
      },
    );
  }
  if (slots && resource) {
    if (/\b(minutes?|hours?|duration|days?)\b/.test(q) || named.length === 1)
      return say("Choose a group and number of review slots. Repair durations are unknown.");
    const rows = await read(named.length ? named : ctx.items, ["stops", "downtime"]);
    const n = count(resource[1]);
    if (n < 1 || n > rows.length) return say("Choose a valid number of review slots.");
    return reply(rows, shortlist(rows, range, n), "rate", {
      page: "factory",
      comparison: {
        axis: "fleet",
        ids: ids(rows),
        metric: "rate",
        low: false,
        decision: { panel: "Capacity", slots: n },
      },
    });
  }
  if (share || explain) {
    if (explain && named.length && machine.id !== previous?.machine.id)
      return say("That machine was not the recorded leader. Ask for a new ranking.");
    if (
      named.length > 1 ||
      (!named.length && (!prior || prior.tie || prior.axis !== "fleet" || previous?.intent !== "rank"))
    )
      return say("Name the machine. I cannot infer a unique contributor.");
    const rows = await read(ctx.items);
    if (!reconciled(rows, range)) return say(uncertain);
    const row = rows.find((r) => r.machine.id === machine.id);
    const sum = total(rows, "units");
    if (!row || !sum) return say("No valid contribution denominator.");
    const units = value(row, "units")!;
    const label =
      machine.name +
      " · " +
      fmt(units) +
      " of " +
      fmt(sum) +
      " waste units · " +
      fmt((units * 100) / sum, true) +
      " of factory waste.";
    if (explain && prior?.metric !== "units")
      return say(
        "That was a ranking by " +
          metrics[prior!.metric][0] +
          ". A rank alone does not establish a cause or authorize action.",
      );
    return reply(
      rows,
      label +
        (explain
          ? " Ranked by measured waste units. Compare production, downtime and defect mix before prioritizing."
          : ""),
      "units",
      { machine, intent: "rank" },
    );
  }
  if (swap && prior) {
    const edit = marked.match(/\b(?:remove|swap|replace)\s+\{(\d+)\}\s+(?:and add|with|for)\s+\{(\d+)\}/);
    const from = ctx.items[Number(edit?.[1])],
      to = ctx.items[Number(edit?.[2])];
    const fields = prior.fields ?? [prior.metric];
    if (
      !edit ||
      named.length !== 2 ||
      !prior.ids.includes(from.id) ||
      prior.ids.includes(to.id) ||
      prior.rule ||
      prior.decision ||
      prior.aggregate ||
      prior.tag ||
      fields.some((f) => !ranks.some((m) => m === f))
    )
      return say("Name an existing member and a new machine for a simple comparison.");
    const rows = await read(
      ctx.items.filter((m) => m === to || (m !== from && prior.ids.includes(m.id))),
      fields,
    );
    if (!reconciled(rows, range) || rows.length !== prior.ids.length) return say(uncertain);
    const sorted = order(rows, prior.metric, prior.low);
    const leaders = sorted.filter((r) => value(r, prior.metric) === value(sorted[0], prior.metric));
    return reply(
      sorted,
      sorted
        .map(
          (r) =>
            r.machine.name +
            " · " +
            fields.map((m) => metrics[m][0] + " " + format(value(r, m), m)).join(" · "),
        )
        .join("\n"),
      prior.metric,
      {
        comparison: {
          ...prior,
          scope: ids(sorted),
          ids: ids(sorted),
          tie: leaders.length > 1,
          leaders: ids(leaders),
        },
      },
    );
  }
  const axis: Metric | undefined =
    production || /production|output/.test(q)
      ? "production"
      : /downtime/.test(q)
        ? "downtime"
        : /stops/.test(q)
          ? "stops"
          : /waste|reject/.test(q)
            ? /units|quantity/.test(q)
              ? "units"
              : "rate"
            : undefined;
  if (
    !axis ||
    /[%\d]|compliance|mtbf/.test(q) ||
    [/production|produce|output/, /waste|reject/, /stops/, /downtime/].filter((re) => re.test(q)).length > 1
  )
    return say("Choose one ranking measure such as waste rate, waste units, output, stops or downtime.");
  let selection = named.length > 1 ? named : ctx.items;
  if (narrow) {
    if (!prior?.leaders?.length || named.length) return say("Name the tied machines to compare.");
    selection = ctx.items.filter((m) => prior.leaders!.includes(m.id));
    if (selection.length !== prior.leaders.length) return say(uncertain);
  }
  const rows = await read(selection, [axis]);
  if (!reconciled(rows, range) || rows.some((r) => value(r, axis) == null)) return say(uncertain);
  const low = extremes ? axis !== "production" : /least|lowest|lower|fewer/.test(q);
  const sorted = order(rows, axis, low);
  const group = (r: Row) => sorted.filter((x) => value(x, axis) === value(r, axis));
  const first = group(sorted[0]),
    last = group(sorted[sorted.length - 1]);
  const describe = (list: Row[]) => names(list) + " · " + format(value(list[0], axis), axis);
  const title = extremes
    ? "Best · " + describe(first) + "\nWorst · " + describe(last)
    : (production ? (first.some((r) => r.machine.id === machine.id) ? "Yes" : "No") + " · " : "") +
      (low ? "Lowest " : "Highest ") +
      metrics[axis][0] +
      " · " +
      describe(first);
  return reply(sorted, title + "\nCompared · " + names(sorted), axis, {
    intent: "rank",
    comparison: {
      axis: "fleet",
      ids: ids(rows),
      metric: axis,
      low,
      tie: first.length > 1,
      leaders: ids(first),
    },
  });
}
