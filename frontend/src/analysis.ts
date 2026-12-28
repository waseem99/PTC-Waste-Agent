import { decisionQuestion } from "./decisionQuestions";
import type { Decision } from "./decision";
import { factoryQuestion } from "./factoryQuestions";
import type { Rule } from "./factory";
import { request } from "./auth";
import { date, fmt, query, type WindowRange } from "./presentation";
import type { Context, Reply } from "./tools";
import type { Equipment, KPI, Quality, Evaluation, Page } from "./main";
import {
  type Metric,
  metrics,
  measure,
  sortRows,
  scopeLabel,
  number,
  higherIsBetter,
  machineMetrics,
  minutes,
} from "./metrics";
import { signals } from "./signals";

export type Comparison = {
  metric: Metric;
  ids: string[];
  low: boolean;
  tag?: string;
  axis: "fleet" | "hour" | "tag" | "single";
  tie?: boolean;
  leaders?:string[];
  fields?: Metric[];
  aggregate?: boolean;
  rule?: Rule;
  decision?: Decision;
  second?: Rule;
  either?: boolean;
  scope?: string[];
};
const ranked =
  /\b(highest|lowest|most|least|fewest|worst|best|maximum|minimum|largest|smallest|biggest|longest|shortest|peak|top|bottom|more|less|higher|lower|max|min|leading)\b/;
const lower = /\b(lowest|least|fewest|minimum|smallest|shortest|bottom|less|lower|min)\b/;
const fleetWords =
  /\b(compare|comparison|versus|vs|rank|ranking|fleet|machines|lines|makers|across all|all four|side by side|each machine|per machine|by machine|which (?:machine|line|maker|one|equipment)|what machine)\b/;
const nonDomain =
  /\b(costs?|price|money|revenue|energy|temperature|operators?|salary|oee|mttr|electricity|co2|profit|weather|orders?|brands?|volume of sales|speed|humidity|vibration)\b/;
function detect(q: string): Metric | undefined {
  if (/\b(recurrences?|recurring|repeat cases)\b/.test(q)) return "recurrences";
  if (/\b(outcomes?|effectiveness)\b/.test(q)) return "outcomes";
  if (/\b(forecast\w*|predict\w*|projections?)\b/.test(q)) return "forecast";
  if (/\b(breaches|violations|exceed\w*|hours above|over target|over limit)\b/.test(q)) return "breaches";
  if (/\b(verification|awaiting review|pending review)\b/.test(q)) return "reviews";
  if (/\b(cases?|investigations?|tickets?)\b/.test(q)) return /\bopen\b/.test(q) ? "open" : "cases";
  if (
    /\b(longest (?:single |continuous |unplanned )*(?:stop|outage|stoppage)|maximum (?:single )?stop duration)\b/.test(
      q,
    )
  )
    return "longest";
  if (/\b(mtbf|mean time between failures|reliability|reliable)\b/.test(q)) return "mtbf";
  if (/\bplanned (?:stop|down|idle)/.test(q)) return "planned";
  if (
    /\b(downtime|down time|time down|time lost|minutes lost|stop duration|stopped time|stop minutes|unplanned minutes|time stopped|outage duration|longest stop)\b/.test(
      q,
    )
  )
    return "downtime";
  if (/\b(uptime|up time|run time|runtime|running time|running minutes)\b/.test(q)) return "uptime";
  if (/\b(operating hours|operating time)\b/.test(q)) return "operating";
  if (/\b(stops?|stoppages?|failures?|breakdowns?|interruptions?|outages?)\b/.test(q)) return "stops";
  if (/\b(compliance|adherence|coverage rate)\b/.test(q)) return "compliance";
  if (/\bscheduled (slots|checks|inspections)\b/.test(q)) return "scheduled";
  if (/\b(observed|completed|filled) slots\b/.test(q)) return "observed";
  if (/\b(observations?|inspections?|samples?|quality records|quality checks|vi counts?)\b/.test(q))
    return "observations";
  if (/\b(reports?|report count)\b/.test(q) && !/\b(waste rate|waste units)\b/.test(q)) return "reports";
  if (/\b(share|contribution|pareto|contributors?)\b/.test(q)) return "share";
  if (/\b(defects?|tags?|defect counts?|d-[ab])\b/.test(q)) return "tags";
  if (/\b(production|output|produced|throughput|made|manufactured)\b/.test(q) && !/\bwaste\b/.test(q))
    return "production";
  if (
    /\b(rejects?|wasted|rejected|waste)\b/.test(q) &&
    /\b(units?|quantity|volume|count|wasted|rejected|total|pieces|number|rejects?)\b/.test(q) &&
    !/\b(rate|percent\w*)\b/.test(q)
  )
    return "units";
  if (/\b(waste|wastage|losses|rejection rate|wasteful|rejection percentage)\b/.test(q)) return "rate";
}
function tableLabel(m: Metric, tag?: string) {
  return (
    (tag ? tag + " " : "") +
    (m === "observations" && tag
      ? "Recorded inspection quantity"
      : m === "share" && tag
        ? "Tag share"
        : metrics[m][0])
  );
}
const display = (n: number | null, m: Metric) => (n == null ? "Unavailable" : fmt(n) + metrics[m][1]);

async function timeline(
  machine: Equipment,
  range: WindowRange,
  metric: Metric,
  low: boolean,
): Promise<Reply> {
  const params = query(machine.id, range);
  const comparison: Comparison = { metric, ids: [machine.id], axis: "hour", low };
  const base = {
    machine,
    comparison,
    engine: "Hourly records",
    source: "UTC · applied window",
    page: machineMetrics.includes(metric) ? ("reliability" as const) : ("waste" as const),
  };
  const records: { start: string; end: string; value: number | null }[] = [];
  if (["production", "units", "rate"].includes(metric)) {
    const k = await request<KPI>("/kpis?" + params);
    if (k.complete && k.valid_counts !== false && !k.warnings?.includes("latest_source_rejected"))
      for (const r of k.reports)
        records.push({
          start: r.starts_at,
          end: r.ends_at,
          value:
            metric === "units" ? r.waste : metric === "production" ? r.production : number(r.computed_rate),
        });
  } else if (["stops", "uptime", "downtime", "mtbf"].includes(metric)) {
    const v = await request<Quality>("/quality?" + params);
    for (const h of v.machine.stop_windows.hours)
      records.push({
        start: h.start,
        end: h.end,
        value: !h.coverage_complete
          ? null
          : metric === "stops"
            ? h.stops
            : metric === "downtime"
              ? minutes(h.unplanned_stop_seconds)
              : metric === "uptime"
                ? minutes(h.running_seconds)
                : number(h.mtbf_hours),
      });
  } else
    return {
      ...base,
      text: "Hourly ranking supports waste rate, waste units, production, stops, downtime, uptime and MTBF. Choose one of these metrics.",
    };
  const start = Date.parse(range.start);
  records.sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  if (
    !records.length ||
    records.length * 3600000 !== Date.parse(range.end) - start ||
    records.some(
      (r, i) =>
        Date.parse(r.start) !== start + i * 3600000 || Date.parse(r.end) !== start + (i + 1) * 3600000,
    )
  )
    return {
      ...base,
      text: "No complete hourly series. Select a fully covered window with one record per hour.",
    };
  const valid = records.filter((r) => r.value != null).sort((a, b) => (low ? 1 : -1) * (a.value! - b.value!));
  if (!valid.length) return { ...base, text: "No measured hourly values available for this metric." };
  const top = valid.filter((r) => r.value === valid[0].value);
  return {
    ...base,
    text:
      (low ? "Lowest " : "Highest ") +
      metrics[metric][0].toLowerCase() +
      " · " +
      machine.name +
      (top.length > 1 ? " · tie across " + top.length + " hours" : "") +
      "\n" +
      top
        .slice(0, 24)
        .map((r) => date(r.start) + " · " + display(r.value, metric))
        .join("\n") +
      (top.length > 24 ? "\nFirst 24 shown." : "") +
      (valid.length !== records.length
        ? "\nOnly " + valid.length + " of " + records.length + " hours have measured values."
        : ""),
  };
}

export async function analyse(
  q: string,
  ctx: Context,
  machine: Equipment,
  named: Equipment[],
  previous?: Reply,
  excluded: Equipment[] = [],
  marked = q,
): Promise<Reply | undefined> {
  const { items, range } = ctx,
    prior = previous?.comparison ?? previous?.memory;
  const follow =
    /^(?:and|how about|what about|same|now|instead|those|them|which one|of those|the other|what if)\b/.test(
      q,
    );
  const explicit = detect(q);
  const tag = q.match(/\bd-[a-z]\b/)?.[0]?.toUpperCase();
  const rank = ranked.test(q);
  const time =
    explicit !== "operating" &&
    explicit !== "planned" &&
    /\b(hour|hourly|hours|when|time slot|time period)\b/.test(q);
  const scope = fleetWords.test(q) || named.length > 1;
  const clarify = (text: string): Reply => ({ machine, text, engine: "Scope check" });
  if (nonDomain.test(q))
    return clarify(
      "I don't have that metric. Choose waste, production, quality, reliability or investigations.",
    );
  const decision = await decisionQuestion({
    marked,
    q: q.replace(/\s+/g, " "),
    ctx,
    machine,
    named,
    excluded,
    prior,
    detect,
  });
  if (decision) return decision;
  if (
    /\b(?:last|past|previous|next)\s+\d+\s+(hours?|days?|weeks?)\b|\b(last night|tomorrow|yesterday|month|previous day|this week)\b/.test(
      q,
    )
  )
    return clarify("Set the historical UTC window first. I cannot assume a different reporting period.");
  if (
    /\b(?:lost|lose|missed|forgone|potential|loss of)\b/.test(q) &&
    /\b(output|production|production loss|units produced)\b/.test(q)
  )
    return clarify(
      "I cannot estimate lost production from downtime without a verified production speed. Ask for recorded downtime or output.",
    );
  const advanced = await factoryQuestion({
    q,
    ctx,
    machine,
    named,
    excluded,
    prior,
    scope,
    follow,
    tag,
    detect,
  });
  if (advanced) return advanced;
  if (
    /\b(anomal\w*|unusual|concerns?|attention|prioriti\w*|what stands out|spikes?|outliers?|focus on|insights?)\b/.test(
      q,
    ) &&
    !scope &&
    !named.slice(1).length &&
    !rank
  ) {
    const params = query(machine.id, range);
    const [k, v, e] = await Promise.all([
      request<KPI>("/kpis?" + params),
      request<Quality>("/quality?" + params),
      request<Page<Evaluation>>("/evaluations?" + params + "&limit=100"),
    ]);
    const list = signals(k, v, e);
    return {
      machine,
      page: "overview",
      engine: "Recorded signals",
      source: "Applied UTC window",
      text:
        list.map((s) => s.title + " · " + s.reason).join("\n") ||
        "No flagged patterns in the available records. Check source coverage before drawing conclusions.",
    };
  }
  if (time && rank && !/breach|target|limit|exceed/.test(q)) {
    if (named.length > 1 || /\b(across|all machines)\b/.test(q))
      return clarify("Select one machine for an hourly ranking.");
    return timeline(machine, range, explicit ?? prior?.metric ?? "rate", lower.test(q));
  }
  if (
    (/\b(which|what|top|leading|biggest|largest|highest|lowest|most|least|dominant|main)\b/.test(q) &&
      !/\bwho\b/.test(q) &&
      /\b(defects?|tags?|categories|category|contributor)\b/.test(q) &&
      !/\b(which machine|which line|each machine|by machine|across)\b/.test(q) &&
      !scope) ||
    (tag && !scope)
  ) {
    if (explicit === "observations") {
      const v = await request<Quality>("/quality?" + query(machine.id, range));
      const rows = Object.entries(v.quality.defect_quantities ?? {})
        .filter(([id]) => !tag || id === tag)
        .sort((a, b) => (lower.test(q) ? 1 : -1) * (a[1] - b[1]));
      return {
        machine,
        page: "waste",
        text:
          rows.map(([id, n]) => id + " · " + fmt(n) + " recorded quantity").join("\n") ||
          "No matching inspection records.",
        source: "Quality records",
        engine: "Recorded quantities",
      };
    }
    const k = await request<KPI>("/kpis?" + query(machine.id, range));
    const rows = (k.complete ? (k.pareto ?? []) : [])
      .filter((r) => !tag || r.defect_id === tag)
      .sort((a, b) => (lower.test(q) ? 1 : -1) * (a.quantity - b.quantity));
    return {
      machine,
      page: "waste",
      intent: "tags",
      comparison: { axis: "tag", metric: "share", ids: [machine.id], tag, low: lower.test(q) },
      source: k.definition,
      engine: "Defect Pareto",
      text: rows.length
        ? (rows[0].quantity === rows[1]?.quantity ? "Tie · " : "") +
          rows
            .slice(0, 8)
            .map(
              (t) =>
                t.defect_id + " · " + fmt(t.quantity) + " tags (" + fmt(t.share_of_tag_counts, true) + ")",
            )
            .join("\n") +
          "\nShares use tag counts. They cannot establish a share of unique waste units or a root cause."
        : "No matching tag evidence in this window.",
    };
  }
  if (
    prior?.axis === "hour" &&
    follow &&
    !scope &&
    !tag &&
    (!explicit || ["production", "units", "rate", "stops", "downtime", "uptime", "mtbf"].includes(explicit))
  )
    return timeline(machine, range, explicit ?? prior.metric, rank ? lower.test(q) : prior.low);
  if (prior?.axis === "tag" && follow && !scope && !explicit && named.length)
    return analyse((prior.low ? "lowest" : "top") + " tags " + (prior.tag ?? ""), ctx, machine, named);
  if (prior?.tie && !named.length && !scope && !rank && /\b(it|this|that|why|contribut\w*)\b/.test(q))
    return clarify("Several machines tied. Name one to inspect its evidence.");
  const keep =
    prior?.axis === "fleet" &&
    named.length === 0 &&
    (follow || rank || /\b(same two|those two|these machines|between them)\b/.test(q)) &&
    !/\b(fleet|all machines|across all|all four)\b/.test(q);
  const fleet = scope || keep || (!named.length && rank && !/\b(this machine|selected machine)\b/.test(q));
  const metric = explicit ?? (follow || rank || !q.trim() ? prior?.metric : undefined);
  if (!fleet) {
    if (rank && explicit && named.length === 1 && !time && !tag && !/breach|limit|target/.test(q))
      return clarify(
        "Do you mean the highest or lowest hour on this machine, or a comparison across machines?",
      );
    if (
      (named.length === 1 && prior && !explicit && (follow || !q.trim()) && prior.axis !== "tag") ||
      (explicit &&
        [
          "observed",
          "scheduled",
          "planned",
          "operating",
          "reports",
          "outcomes",
          "recurrences",
          "production",
        ].includes(explicit))
    ) {
      if (!metric) return;
      const reading = await measure(machine, range, metric, tag ?? prior?.tag);
      return {
        machine,
        text:
          tableLabel(metric, tag ?? prior?.tag) +
          " · " +
          display(reading.value, metric) +
          (reading.detail ? " · " + reading.detail : ""),
        comparison: { axis: "single", ids: [machine.id], metric, low: false, tag: tag ?? prior?.tag },
        source: scopeLabel(metric),
        engine: "Machine evidence",
        page: machineMetrics.includes(metric)
          ? "reliability"
          : ["outcomes", "recurrences"].includes(metric)
            ? "analytics"
            : "waste",
      };
    }
    return;
  }
  if (
    !metric &&
    !/^(?:compare|rank|show|which|what|list|all|how|fleet|best|worst|machines|machine|vs|versus|and|the|four|performer|performing|doing|is|are|line|lines|equipment|first|last|[ ?.,])+$/i.test(
      q,
    )
  )
    return clarify(
      "Which metric should I compare? Choose waste, production, reliability, quality, threshold breaches or cases.",
    );
  const m = metric ?? "rate";
  const selection = named.length > 1 ? named : keep ? items.filter((e) => prior.ids.includes(e.id)) : items;
  const low =
    lower.test(q) ||
    (/\bbest\b/.test(q) && !higherIsBetter(m)) ||
    (/\bworst\b/.test(q) && higherIsBetter(m)) ||
    (!rank && keep && prior.low);
  const code = tag ?? (!explicit && keep ? prior.tag : undefined);
  const rows = sortRows(await Promise.all(selection.map((e) => measure(e, range, m, code))), low);
  const best = rows[0]?.value;
  const tied = best != null && best === rows[1]?.value;
  const hidden = rows.filter((r) => r.value == null).length;
  const comparison: Comparison = {
    axis: "fleet",
    ids: selection.map((e) => e.id),
    metric: m,
    low,
    tag: code,
    tie: tied,
    leaders: !hidden && best!=null ? rows.filter(r=>r.value===best).map(r=>r.machine.id):undefined,
  };
  const title = tableLabel(m, code) + " · " + (low ? "lowest" : "highest") + " first";
  return {
    machine: best != null && !tied ? rows[0].machine : machine,
    comparison,
    intent: "rank",
    engine: "Fleet comparison",
    page: "machines",
    source: scopeLabel(m),
    text:
      title +
      (tied ? " · tie at " + display(best, m) : "") +
      "\n" +
      rows
        .map(
          (r) =>
            r.machine.name +
            " (" +
            r.machine.code +
            ") · " +
            display(r.value, m) +
            (r.detail ? " · " + r.detail : ""),
        )
        .join("\n") +
      (hidden ? "\nUnavailable records are excluded. No complete fleet ranking." : "") +
      (tied ? "\nChoose a machine for a follow-up." : ""),
  };
}
