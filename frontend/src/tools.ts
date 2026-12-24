import { request } from "./auth";
import { query, fleet, fmt, date, type Screen, type WindowRange } from "./Workspace";
import { plan, type Intent } from "./intent";
import type { Case, Equipment, KPI, Quality, Evaluation, Page } from "./main";
export type Context = {
  items: Equipment[];
  current: Equipment;
  range: WindowRange;
  activeCase?: Case;
  canDraft: boolean;
};
export type Reply = {
  text: string;
  machine: Equipment;
  intent?: Intent;
  page?: Screen;
  caseId?: string;
  draft?: string;
  source?: string;
  engine?: string;
};
export async function answer(raw: string, ctx: Context, previous?: Reply, optIn = false): Promise<Reply> {
  const { items, current, range } = ctx;
  let q = raw.toLowerCase().trim();
  // Match the configured display prefix as well as stable equipment codes.
  q = q.replace(/\b([a-z]+)\s+(\d+)\b/g, (all, prefix, n) =>
    items.some((m) => m.name.toLowerCase() === prefix + n) ? prefix + n : all,
  );
  const named = items.filter((m) =>
    [m.code, m.name, m.id].some(
      (s) => s && (" " + q.replace(/[^a-z0-9-]/g, " ") + " ").includes(" " + s.toLowerCase() + " "),
    ),
  );
  let machine = named[0] ?? previous?.machine ?? current;
  const say = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, machine, ...extra });
  if (
    /\b(approve|close|delete|adjust|change|control|override|ignore|bypass|password|secret|release|settings?|operate|restart|repair|fix|shutdown|instructions?)\b/.test(
      q,
    )
  )
    return say(
      "That requires human review. I can show evidence and open the authorized workflow. I can’t change equipment or approve cases.",
      { page: "cases" },
    );
  if (
    /\b(today|yesterday|live|right now|last week|shift|last hour|ytd|last month)\b|\d+:\d+|\d{4}-\d{2}/.test(
      q,
    )
  )
    return say(
      "I only have the applied historical UTC window. Set the dates above and ask again. There is no live feed.",
    );

  if (
    /\b(?:[a-z]+-?\d+|machine\s*\d+)\b/.test(
      named.reduce(
        (text, m) => [m.code, m.id, m.name].reduce((t, key) => t.replaceAll(key.toLowerCase(), ""), text),
        q,
      ),
    )
  )
    return say("I couldn’t match that machine. Choose one from the list.", { page: "machines" });
  for (const m of named) for (const s of [m.code, m.name, m.id]) q = q.replaceAll(s.toLowerCase(), " ");
  const params = query(machine.id, range);
  if (/\b(do not|never|cancel|don.t)\b/.test(q))
    return say("No changes made. Ask a new question to continue.");
  if (/\b(assign|reassign)\b/.test(q))
    return say(
      "Assign ownership from the case page. Only managers can choose an eligible owner and confirm this change.",
      { page: "cases" },
    );
  if (named.length > 1 && /\b(case|investigation|ticket)\b/.test(q))
    return say("Select a single machine before opening a case.", { page: "machines" });
  if (/\b(start|begin)\b.*\b(selected|existing|this)\b.*\b(case|investigation)\b/.test(q))
    q = "technical guidance";
  if (/\b(start|create|raise|log|new|initiate|open a new)\b.*\b(investigation|case|ticket)\b/.test(q)) {
    if (machine.id !== current.id || !ctx.canDraft)
      return say(
        "Select this machine and check the case queue first. A new draft needs write access, an eligible role and an empty manual draft.",
        { page: "cases" },
      );
    const k = await request<KPI>("/kpis?" + params);
    if (k.waste_percent == null || !k.complete)
      return say("A complete reporting window is required to draft this review.", { page: "waste" });
    const draft =
      "Review " +
      machine.code +
      " · " +
      date(range.start) +
      " – " +
      date(range.end) +
      " · " +
      fmt(k.waste_percent, true) +
      " weighted waste (" +
      fmt(k.waste) +
      " / " +
      fmt(k.production) +
      ").";
    return say(
      "Proposed manual investigation. Check the queue for an existing case before confirming.\n" + draft,
      { draft, page: "cases", source: k.definition },
    );
  }
  const { intent, engine } = await plan(q.trim() || "summary", previous?.intent, optIn);
  const respond = (text: string, source: string, page: Screen, caseId?: string) =>
    say(text, { page, caseId, source, engine, intent });
  if (intent === "rank" || named.length > 1) {
    const rows = await fleet(named.length > 1 ? named : items, range);
    const metric = /\b(units|quantity|count|volume)\b/.test(q) ? "waste" : "waste_percent";
    if (/\b(mtbf|downtime|stops|quality|defect|production)\b/.test(q))
      return say(
        "Fleet ranking supports waste rate or waste units. Select a machine to inspect other metrics.",
        { page: "machines" },
      );
    const valid = rows.filter((r) => r.kpi?.complete && r.kpi[metric] != null);
    const direction = /\b(best|lowest|least)\b/.test(q) ? 1 : -1;
    valid.sort((a, b) => direction * (Number(a.kpi![metric]) - Number(b.kpi![metric])));
    if (!valid.length)
      return respond("No complete, comparable records for this window.", "Fleet reports", "machines");
    machine = valid[0].machine;
    const list = valid.map(
      (r) =>
        r.machine.name + " (" + r.machine.code + ") · " + fmt(r.kpi![metric], metric === "waste_percent"),
    );
    return respond(
      (metric === "waste" ? "Waste units" : "Weighted waste rate") +
        (direction === 1 ? ", lowest first" : ", highest first") +
        "\n" +
        list.join("\n") +
        (valid.length < rows.length ? "\nSome machines lack complete records." : "") +
        "\nAsk about contributors to explore " +
        machine.name +
        ".",
      "Fleet reports",
      "machines",
    );
  }
  if (intent === "limits") {
    const res = await request<Page<Evaluation>>("/evaluations?" + params + "&limit=100");
    const hours = res.items.filter(
      (e) =>
        e.metric === "waste_percent" &&
        e.status !== "suppressed" &&
        Date.parse(e.ends_at) - Date.parse(e.starts_at) === 3600000,
    );
    if (
      res.total > res.items.length ||
      !hours.length ||
      new Set(hours.map((h) => h.starts_at)).size !== hours.length
    )
      return respond(
        "No unambiguous hourly summary. Check the recorded evaluations or narrow the range.",
        "Threshold evaluations",
        "overview",
      );
    const above = hours
      .filter((e) => e.status === "breach")
      .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
    const k = await request<KPI>("/kpis?" + params);
    const overall =
      k.complete && k.waste_percent != null
        ? "Overall waste is " +
          fmt(k.waste_percent, true) +
          " (" +
          fmt(k.waste) +
          " / " +
          fmt(k.production) +
          "). "
        : "";
    return respond(
      overall +
        above.length +
        " of " +
        hours.length +
        " evaluated hours exceeded target. Each hour is assessed separately. The overall rate weights all units in the period.\n" +
        above
          .slice(0, 6)
          .map((e) => date(e.starts_at) + " · " + fmt(e.value, true) + " vs " + fmt(e.threshold, true))
          .join("\n") +
        (above.length > 6 ? "\nShowing the latest six." : ""),
      "Threshold evaluations",
      "overview",
      above[0]?.case_id ?? undefined,
    );
  }
  if (intent === "quality" || intent === "reliability") {
    const { quality: v, machine: m } = await request<Quality>("/quality?" + params);
    if (intent === "quality")
      return respond(
        "Observations " +
          fmt(v.observations) +
          " · VI compliance " +
          fmt(v.compliance_percent, true) +
          ". " +
          v.reason.replaceAll("_", " ") +
          ". Inspection counts are separate from waste tags.",
        "Quality records",
        "waste",
      );
    const o = m.stop_windows.overall;
    return respond(
      !o.coverage_complete
        ? "Incomplete history. Overall stop totals are unavailable."
        : "Unplanned stops " +
            fmt(o.stops) +
            " · downtime " +
            fmt(o.unplanned_stop_seconds == null ? null : o.unplanned_stop_seconds / 60) +
            " min · MTBF " +
            fmt(m.mtbf_hours) +
            " h. One continuous stop counts once overall and once in each hour it overlaps.",
      "Machine history",
      "reliability",
    );
  }
  if (intent === "cases" || intent === "guidance") {
    const active = machine.id === current.id ? ctx.activeCase : undefined;
    if (intent === "guidance" && active)
      return respond(
        "Selected case · " +
          active.status.replaceAll("_", " ") +
          ". " +
          (!active.owner
            ? "A manager must assign an owner first."
            : active.status === "open"
              ? "The owner can start the investigation."
              : active.status === "investigating"
                ? "Use Technical Agent guidance to check the evidence and record an observation."
                : "Check the authorized next steps in the case. Keep verification independent."),
        "Selected investigation",
        "cases",
        active.id,
      );
    const status = /\bopen\b/.test(q) ? "open" : /\breview\b/.test(q) ? "awaiting_verification" : "";
    const cases = await request<Page<Case>>(
      "/cases?equipment_id=" + encodeURIComponent(machine.id) + (status ? "&status=" + status : ""),
    );
    return respond(
      fmt(cases.total) +
        " " +
        (status || "total").replaceAll("_", " ") +
        " investigations across all dates. " +
        (cases.total
          ? "Review the newest matching case for owner, evidence and guided checks."
          : "Check the evaluations for this machine."),
      "Machine queue · all dates",
      "cases",
      cases.items[0]?.id,
    );
  }
  if (intent === "forecast") {
    const { forecast: f } = await request<{
      forecast: {
        training_days: number;
        minimum_days: number;
        projection: { starts_at: string; no_action: number }[];
      };
    }>("/analytics?" + params + "&horizon=7&reduction=0");
    const end = f.projection.at(-1);
    return respond(
      end
        ? "Directional no-action scenario for " +
            date(end.starts_at) +
            " · " +
            fmt(end.no_action, true) +
            ". Review the error range before interpretation."
        : "Forecast unavailable. " + f.training_days + " training days, minimum " + f.minimum_days + ".",
      "Forecast · 7 days",
      "analytics",
    );
  }
  if (intent === "report" || intent === "tags") {
    const k = await request<KPI>("/kpis?" + params);
    if (k.waste_percent == null || !k.complete)
      return respond(
        "A complete weighted rate is unavailable. Check coverage and source revisions.",
        k.definition,
        "waste",
      );
    const summary =
      fmt(k.waste) +
      " waste units / " +
      fmt(k.production) +
      " produced · " +
      fmt(k.waste_percent, true) +
      " weighted waste.";
    const tags = k.pareto
      ?.slice(0, 5)
      .map((t) => t.defect_id + " · " + fmt(t.quantity) + " tags (" + fmt(t.share_of_tag_counts, true) + ")")
      .join("\n");
    return respond(
      summary +
        (intent === "tags"
          ? "\n" +
            (tags || "No usable tag breakdown.") +
            "\nTag shares describe contributions. They cannot establish a root cause."
          : ""),
      k.definition + " · " + k.reports.length + " reports",
      "waste",
    );
  }
  return say(
    "I can compare waste rates, explain defect contributions, check hourly limits, inspect downtime or find cases. Try a machine code or one of the questions below.",
  );
}
