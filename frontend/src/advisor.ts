import { forecastReview, type Backtest } from "./forecastReview";
import { request } from "./auth";
import { query } from "./presentation";
import type { Context, Reply } from "./tools";
import type { Equipment } from "./main";
import { date, fmt, type WindowRange } from "./presentation";
import { readRows, total, value, order, format } from "./factory";
import { names, uncertain } from "./decision";
import { investigate } from "./analyst";
import { ledger, reconciled, reviewPlan, reviewWeights, spikeLabel, spikeRule } from "./briefing";

export type PlanScope = { ids: string[]; range: WindowRange; cut: number; partial: boolean; ttl: number };
const day = 86400000;
const iso = (t: number) => new Date(t).toISOString();
const words = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
];
const follow =
  /\b(back to (?:the |our )?(?:plan|brief|recommendation)|challenge (?:your|that|the) (?:plan|recommendation|decision)|what could change your recommendation|what could go wrong|how confident are you|what evidence supports (?:that|this)|why that (?:one|machine|choice)|why did you (?:pick|choose|recommend)|what are (?:my |the |our )?alternatives|compare (?:the )?alternatives|show (?:the )?alternatives|what if we (?:try|use) \d+(?:\.\d+)?% instead|same (?:plan|brief))\b/;
const brief =
  /\b(brief(?:ing| me)?|action plan|one review|what deserves attention first|what should (?:we|i) prioritize first|which machine (?:needs attention|should we check) first|where (?:should|do) (?:we|i) start|daily (?:management |executive )?(?:update|summary|report)|what should we (?:look at|tackle|investigate|review) first|prioriti[sz]ed (?:plan|actions)|management update|talking points|morning summary)\b/;
const anomaly = /\b(unusual|anomal(?:y|ies|ous)|spikes?|outliers?)\b/;
const span =
  /\b(?:last|past|latest) (\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve) (hours?|days?)\b/g;
const claim = /^(?:did|was|is|verify|check|confirm|fact check|can you (?:verify|confirm|check))\b/;
const more = /\b(?:waste|produce|have|record) (more|fewer|less) (?:waste |rejected )?units than\b/;

function windowFor(q: string, range: WindowRange) {
  let a = Date.parse(range.start),
    b = Date.parse(range.end);
  const stamps = q.match(/\b\d{4}-\d{1,2}-\d{1,2}\b/g) ?? [];
  const periods = [...q.matchAll(span)];
  const daily = /\bdaily\b/.test(q);
  if (
    stamps.length + periods.length > 1 ||
    /\b(?:yesterday|today|tomorrow|shift|week|month|year|prior|previous|next|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\d+:\d+|\d+\/\d+/.test(
      q,
    )
  )
    return "Use one UTC date (YYYY-MM-DD) or a trailing number of hours or days within the applied historical UTC window.";
  let partial = false;
  if (stamps.length || (daily && !periods.length)) {
    const stamp = stamps[0] ?? iso(b - 1).slice(0, 10);
    const t = Date.parse(stamp + "T00:00:00Z");
    if (!Number.isFinite(t) || iso(t).slice(0, 10) !== stamp) return "Enter a valid UTC date (YYYY-MM-DD).";
    a = Math.max(a, t);
    b = Math.min(b, t + day);
    partial = b - a < day;
  } else if (periods.length) {
    const [, n, unit] = periods[0];
    const count = Number(n) || words.indexOf(n);
    const start = b - count * (unit.startsWith("day") ? day : 3600000);
    if (count < 1 || start < a)
      return "That period is outside the applied historical UTC window. Choose a shorter period.";
    a = start;
  }
  if (!(a < b)) return "That date is outside the applied historical UTC window.";
  return { range: { start: iso(a), end: iso(b) }, partial };
}

export async function advise(
  q: string,
  marked: string,
  ctx: Context,
  named: Equipment[],
  excluded: Equipment[],
  previous?: Reply,
): Promise<Reply | undefined> {
  if (
    /\b(forecast|prediction|projection)s?\b/.test(q) &&
    /\b(accuracy|accurate|trust|reliable|backtest|confidence|error)\b/.test(q)
  ) {
    const machine = named[0] ?? ctx.current;
    if (
      named.length > 1 ||
      excluded.length ||
      /\b(?:all|machines|plant|factory|fleet|last|past|next|future|monthly|annual|daily|profit|cost|production|downtime)\b|[%\d]/.test(
        q.replace(/\b7[ -]days?\b/g, ""),
      )
    )
      return {
        machine,
        text: "Choose one machine for a seven-day waste forecast review in the applied window.",
      };
    const data = await request<{ forecast?: { backtest?: Backtest[] } }>(
      "/analytics?" + query(machine.id, ctx.range) + "&horizon=7&reduction=0",
    );
    return {
      machine,
      text:
        machine.name +
        " · Seven-day waste outlook. " +
        forecastReview(data.forecast?.backtest?.find((x) => x.horizon === 7)),
      page: "analytics",
      source: "Walk-forward validation",
      engine: "Historical review",
    };
  }
  const plan = brief.test(q),
    alarm = anomaly.test(q),
    resume = follow.test(q);
  // A metric follow-up can inherit the previous historical window. Never
  // silently turn that narrower selection into the full dashboard window.
  const continuing =
    previous?.historical &&
    /^(?:and|now|how about|what about|which (?:one|machine)|who|of those|same period)\b/.test(q) &&
    /\b(?:waste|downtime|production|output|stops?)\b/.test(q);
  const time = /\b\d{4}-\d{1,2}-\d{1,2}\b/.test(q) || !!q.match(span);
  const amount: string[] = q.match(/(\d+(?:\.\d+)?)\s*%/g) ?? [];
  const check =
    claim.test(q) &&
    amount.length > 0 &&
    /\bwaste\b/.test(q) &&
    !/(?:more|above|below|over|under|than|target|cut|reduce|by |goal|improve|increase|decrease|drop|exceed|change|between|less)/.test(
      q,
    );
  const pair = q.match(more);
  if (
    !plan &&
    !alarm &&
    !resume &&
    !check &&
    !pair &&
    !(
      (time || continuing) &&
      /\b(waste|production|downtime|stops?|output)\b/.test(q) &&
      !/(first| vs |versus|previous|prior)/.test(q)
    )
  )
    return;
  const say = (text: string): Reply => ({ text, machine: named[0] ?? ctx.current });
  if (
    /\b(profit|costs?|money|price|energy|oee|forecast|predict|revenue|salary|speed|temperature|electricity|financial|budget|savings|live|right now)\b/.test(
      q,
    )
  )
    return say("Unsupported request. I can review historical production, waste and unplanned stops.");
  if (
    excluded.length ||
    /\b(except|excluding|without|omit|exclude|not|never|other than|only if|or|versus|vs|at least|more than|less than|above|under|below|planned|uptime|mtbf|median|per hour|per day)\b/.test(
      q,
    ) ||
    /[<>=]/.test(q)
  )
    return say(
      "Clarify the scope. Name the machines together and request one historical review without extra conditions.",
    );
  if (
    plan &&
    /\b(?:weight|weighted by|weights|prioriti[sz]e(?! first)|favo[u]?r|focus on|only downtime|only waste)\b/.test(
      q,
    )
  )
    return say(
      "This plan uses equal rank weights for waste units, unplanned minutes and stops. Use weighted priorities to customize the ranking.",
    );
  const remembered = previous?.plan;
  if (resume && !remembered)
    return say("Request an action plan first so I can use its machines and time period.");
  const prior = resume ? remembered : undefined;
  const scope = prior ?? (continuing ? previous?.historical : undefined);
  const unparsed = q.replace(/\b\d{4}-\d{1,2}-\d{1,2}\b/g, "").replace(span, "");
  if (
    /\b(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|weekend|ytd|quarters?|months?|weeks?|minutes?|hours?|days?|last|past|tomorrow)\b|\d{4}-\d/.test(
      unparsed,
    )
  )
    return say(
      "Choose one UTC date (YYYY-MM-DD) or a number of trailing hours or days in the historical UTC window.",
    );
  if (alarm && !plan && /\b(stops?|downtime|quality|defects?|production|output)\b/.test(q))
    return say(
      "Spike detection covers hourly waste rates only. Ask for a historical comparison for other measures.",
    );
  if (
    /\b(?:forecast|predicted|save|saved|will|guarantee|caused|causes|because|resulted)\b/.test(q) &&
    (check || pair)
  )
    return say("I can verify measured figures only. No causal or future claim can be confirmed.");
  const range = scope && !time ? { range: scope.range, partial: scope.partial } : windowFor(q, ctx.range);
  if (typeof range === "string") return say(range);
  if (!named.length && /\b(this|current|selected) machine\b/.test(q)) named = [ctx.current];
  if (
    !named.length &&
    /\b(it|that one|this one|those two|both|them|they|him|its)\b/.test(q.replace(/^is it true/, "")) &&
    !resume &&
    !/\b(factory|plant|site|fleet|all machines)\b/.test(q)
  )
    return say("Name the machines to review, or ask for the factory.");
  const selected = named.length
    ? named
    : scope && !/\b(?:factory|plant|site|fleet|all machines)\b/.test(q)
      ? ctx.items.filter((m) => scope.ids.includes(m.id))
      : ctx.items;
  if (
    !selected.length ||
    (scope && !named.length && !scope.ids.every((id) => ctx.items.some((m) => m.id === id))) ||
    Date.parse(range.range.start) < Date.parse(ctx.range.start) ||
    Date.parse(range.range.end) > Date.parse(ctx.range.end)
  )
    return say("The selection changed. Request a fresh plan.");
  if (named.length && /\b(factory|plant|site|fleet|all machines)\b/.test(q))
    return say("Choose either the entire factory or the named machines for this review.");
  if (pair && (named.length !== 2 || !q.includes("waste") || q.includes("produce")))
    return say("Name two machines to check their waste unit counts.");
  const pct = amount.length ? Number(amount[0].replace("%", "").trim()) : undefined;
  if (
    unparsed.includes("%") &&
    ((!check && !resume && !plan) ||
      amount.length !== 1 ||
      pct == null ||
      pct > 100 ||
      !/(?:^|\s)\d+(?:\.\d{1,2})?\s*%/.test(unparsed) ||
      /[%\d]/.test(unparsed.replace(/\d+(?:\.\d+)?\s*%/, "")) ||
      (!check && !/\b(try|use|cut|reduction|reduce)\b/.test(q)))
  )
    return say(
      "Specify one waste rate or one illustrative reduction from 0% to 100% with up to two decimal places.",
    );
  if (/\d/.test(unparsed) && !amount.length)
    return say("I couldn’t match a number to a machine, period or percentage. Please clarify.");
  if (check && !named.length && !/\b(factory|plant|site|fleet|all machines|overall)\b/.test(q))
    return say("Specify a machine or the factory to verify a waste rate.");
  if (check && (plan || alarm || pair || named.length > 1))
    return say("Verify a single machine or the whole factory in one question.");
  const window = range.range;
  const rows = await readRows(
    selected,
    window,
    check || pair || (alarm && !plan && !resume) ? ["rate"] : ["rate", "downtime", "stops"],
  );
  const header =
    names(rows) +
    " · " +
    date(window.start) +
    " – " +
    date(window.end) +
    (range.partial ? " · partial UTC day" : "");
  const reply: Reply = {
    machine: selected[0],
    text: "",
    source:
      check || pair || (alarm && !plan && !resume)
        ? "Scoped KPI reports"
        : "Scoped KPI reports and machine state",
    engine: "Historical review",
    comparison: { axis: "fleet", metric: "units", low: false, ids: selected.map((m) => m.id) },
  };
  const report = (lines: string[]) => ({ ...reply, text: lines.join("\n") });
  if (!reconciled(rows, window)) return report([header, uncertain]);
  reply.historical = { ids: selected.map((m) => m.id), range: window, partial: range.partial };
  if (check) {
    const shown = fmt(total(rows, "rate"), true);
    return report([
      ledger(rows) +
        ". " +
        (fmt(pct, true) === shown
          ? "Consistent at display precision."
          : "This contradicts the stated " + fmt(pct, true) + "."),
      header,
    ]);
  }
  if (pair) {
    const ids = [...marked.matchAll(/\{(\d+)\}/g)].map((m) => ctx.items[Number(m[1])]?.id);
    const [a, b] = ids.map((id) => rows.find((r) => r.machine.id === id));
    if (ids.length !== 2 || !a || !b || a === b || !/\{\d+\}.*than.*\{\d+\}/.test(marked))
      return say("Use one machine on each side of the comparison.");
    const x = value(a, "units")!,
      y = value(b, "units")!;
    return report([
      (x === y ? "Tied" : (pair[1] === "more" ? x > y : x < y) ? "Yes" : "No") +
        " · " +
        a.machine.name +
        " " +
        fmt(x) +
        " vs " +
        b.machine.name +
        " " +
        fmt(y) +
        " waste units.",
    ]);
  }
  const alerts = rows.map((r) => spikeLabel(r, window));
  if (alarm && !plan && !resume) return report([header, ...alerts, spikeRule]);
  if (!plan && !resume) {
    const lines = [
      ledger(rows) + " · " + fmt(total(rows, "production")) + " produced",
      "Group · " +
        fmt(total(rows, "downtime")) +
        " min unplanned downtime · " +
        fmt(total(rows, "stops")) +
        " stops",
    ];
    for (const r of rows)
      lines.push(
        r.machine.name +
          " · " +
          ledger([r]) +
          " · " +
          fmt(value(r, "downtime")) +
          " min unplanned · " +
          fmt(value(r, "stops")) +
          " stops",
      );
    if (/\b(highest|most|largest|lowest|least|fewest|worst|best|longest)\b/.test(q)) {
      const low = /\b(lowest|least|fewest|best)\b/.test(q);
      const metric = /downtime/.test(q)
        ? "downtime"
        : /\bstops?\b/.test(q)
          ? "stops"
          : /production|output/.test(q)
            ? "production"
            : /units|most waste|least waste/.test(q)
              ? "units"
              : "rate";
      const top = value(order(rows, metric, low)[0], metric);
      const winners = rows.filter((r) => value(r, metric) === top);
      const axes = [/\bwaste\b/, /\b(?:production|output)\b/, /\bdowntime\b/, /\bstops?\b/].filter((re) =>
        re.test(q),
      );
      if (axes.length > 1 || (low && /\b(highest|most|largest)\b/.test(q)))
        return report([header, "Choose a single measure and direction for ranking.", ...lines]);
      if (rows.some((r) => value(r, metric) == null) || /longest|best|worst/.test(q))
        lines.push("Ranking withheld. Check coverage or specify highest or lowest.");
      else {
        reply.machine = winners[0].machine;
        reply.comparison = { ...reply.comparison!, metric, low, tie: winners.length > 1 };
        lines.unshift(
          (low ? "Lowest " : "Highest ") +
            {
              units: "waste units",
              production: "production",
              downtime: "unplanned downtime",
              stops: "stop count",
              rate: "waste rate",
            }[metric] +
            " · " +
            names(winners) +
            " · " +
            format(top, metric),
        );
      }
    }
    return report([header, ...lines]);
  }
  const cut = pct ?? prior?.cut ?? 10;
  const result = reviewPlan(rows, window, cut);
  if (!result.leaders.length) return report([header, ...result.lines]);
  reply.machine = result.leaders[0].machine;
  reply.comparison!.tie = result.leaders.length > 1;
  reply.plan = { ids: selected.map((m) => m.id), range: window, partial: range.partial, cut, ttl: 8 };
  if (
    Date.parse(window.start) === Date.parse(ctx.range.start) &&
    Date.parse(window.end) === Date.parse(ctx.range.end)
  ) {
    reply.page = "factory";
    reply.comparison!.decision = {
      panel: "Review plan",
      reduction: cut,
      weights: rows.length > 1 ? reviewWeights : undefined,
    };
  }
  const lines = ["Management brief · " + header, ...result.lines];
  if (resume || q.includes("why")) {
    lines.push("No confidence probability is available. These ranks describe recorded burden only.");
    lines.push(
      "Challenge the ranking · A different objective can change the order. Check production volume, reporting gaps and sample size before assigning cause.",
    );
    if (result.leaders.length === 1)
      lines.push(names(result.leaders) + " · " + (await investigate(result.leaders[0], window)));
    else lines.push("No unique winner. Review tied machines together.");
  }
  lines.push(
    "Separate " +
      fmt(cut, true) +
      " waste reduction scenarios at fixed output. These are illustrations, not promised gains.",
    ...result.options.map((o) => o.label),
  );
  const notable = alerts.filter((a) => a.includes("flagged") || a.includes("Insufficient"));
  if (notable.length) lines.push(...notable);
  return report(lines);
}
