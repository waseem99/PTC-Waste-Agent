import { observation } from "./observations";
import { technicalQuestion } from "./advice";
import { bundle, interpret, type Context as Conversation } from "./dialogue";
import { readRows, type Row } from "./factory";
import { consult, type Pulse } from "./continuity";
import type { Session } from "./operatorModel";
import { inquiry, readShift, brief, stamp } from "./shift";
import { phrasing } from "./phrasing";
import { operatorQuestion } from "./operator";
import { forecastReview, type Backtest } from "./forecastReview";
import { advise, type PlanScope } from "./advisor";
import type { Screen } from "./Workspace";
import { analyse, type Comparison } from "./analysis";
import { request } from "./auth";
import { query, fmt, date, type WindowRange } from "./presentation";
import { plan, type Intent } from "./intent";
import type { Case, Equipment, KPI, Quality, Evaluation, Page } from "./main";
export type Context = {
  shiftRole?: string;
  items: Equipment[];
  current: Equipment;
  range: WindowRange;
  activeCase?: Case;
  canDraft: boolean;
};
export type Reply = {
  dialogue?: Conversation;
  shift?: boolean;
  plan?: PlanScope;
  historical?: Pick<PlanScope, "ids" | "range" | "partial">;
  comparison?: Comparison;
  memory?: Comparison;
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
  if (ctx.shiftRole && raw.length <= 350) {
    if (
      ctx.activeCase &&
      (!previous || previous.machine.id === ctx.current.id) &&
      (consult(raw) || technicalQuestion(raw) || observation(raw))
    ) {
      const id = ctx.activeCase.id;
      const data = await request<{ runs: Record<string, Session>; pulse: Record<string, Pulse> }>(
        "/studio?" + new URLSearchParams({ equipment_id: ctx.current.id, role: ctx.shiftRole }),
      );
      const p = data.pulse[id],
        s = data.runs[id];
      if (s && p) {
        const explanation = technicalQuestion(raw, s, p);
        const reply = explanation
          ? { text: explanation, draft: undefined }
          : (consult(raw, s, p) ?? observation(raw, s, p))!;
        return {
          machine: ctx.current,
          caseId: id,
          text: reply.draft
            ? "Open the technical review to enter this observation with a reference. No changes made."
            : reply.text,
          engine: "Verified session data",
          source: "Linked case · " + p.tag + " · edition " + p.edition,
        };
      }
    }
    const scope: Row[] = ctx.items.map((machine) => ({ machine, values: {}, sources: [] }));
    const current = scope.find((r) => r.machine.id === (previous?.machine ?? ctx.current).id);
    if (current) {
      const parsed = interpret(raw, scope, current, previous?.dialogue);
      if (parsed && !("clarify" in parsed) && (parsed.fields.length > 1 || previous?.dialogue)) {
        const [actual] = await readRows([parsed.line.machine], ctx.range, ["rate", "stops", "downtime"]);
        Object.assign(parsed.line, actual);
        const report = bundle(raw, scope, current, ctx.range, previous?.dialogue)!;
        return {
          text: report.text,
          machine: actual.machine,
          dialogue: report.memory,
          source: report.source,
          engine: "Scoped report checks",
        };
      }
      if (parsed && "clarify" in parsed) {
        const report = bundle(raw, scope, current, ctx.range, previous?.dialogue)!;
        return { text: report.text, machine: current.machine };
      }
    }
    const intent = inquiry(raw, ctx.items, previous?.machine ?? ctx.current, !!previous?.shift);
    if (intent) {
      const { machine, language, focus } = intent;
      if (intent.ambiguity)
        return { text: "Choose one known line for the shift review.", machine: ctx.current };
      const p = await readShift(machine.id, ctx.range.end, ctx.shiftRole, focus);
      return {
        machine,
        shift: true,
        text: machine.name + " · " + brief(p, language, focus),
        engine: p.engine,
        source: stamp(p, 16) + " – " + stamp(p, 0) + " · Planner",
      };
    }
  }
  const reply = await resolve(raw, ctx, previous, optIn);
  if (
    previous?.plan &&
    previous.plan.ttl > 1 &&
    !reply.plan &&
    !reply.draft &&
    !/\b(clear|forget|cancel|reset)\b/i.test(raw)
  )
    reply.plan = { ...previous.plan, ttl: previous.plan.ttl - 1 };
  const memory = previous?.comparison ?? previous?.memory;
  return memory?.axis === "fleet" && !reply.comparison && !reply.draft ? { ...reply, memory } : reply;
}
async function resolve(raw: string, ctx: Context, previous?: Reply, optIn = false): Promise<Reply> {
  const { items, current, range } = ctx;
  let q = phrasing(raw, items);
  const named = items.filter((m) =>
    [m.code, m.name, m.id].some(
      (s) => s && (" " + q.replace(/[^a-z0-9-]/g, " ") + " ").includes(" " + s.toLowerCase() + " "),
    ),
  );
  const exclusion = q.split(/\b(?:excluding|except|exclude|without|leave out|omit)\b/)[1] ?? "";
  const excluded = named.filter((m) =>
    [m.name, m.id, m.code].some((x) =>
      (" " + exclusion.replace(/[^a-z0-9-]/g, " ") + " ").includes(" " + x.toLowerCase() + " "),
    ),
  );
  const machine = named[0] ?? previous?.machine ?? current;
  const say = (text: string, extra: Partial<Reply> = {}): Reply => ({ text, machine, ...extra });
  if (
    /\b(approve|close|delete|adjust|change(?! your recommendation)|control|override|ignore|bypass|password|secret|release|settings?|operate|restart|repair|fix|shutdown|instructions?)\b/.test(
      q,
    )
  )
    return say(
      "That requires human review. I can show evidence and open the authorized workflow. I can’t change equipment or approve cases.",
      { page: "cases" },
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
  // Retain positions separately so independent percentages bind to the named equipment.
  let marked = q.replace(/[{}]/g, " ");
  for (const m of named)
    for (const s of [m.code, m.name, m.id]) {
      if (!s) continue;
      marked = marked.replaceAll(s.toLowerCase(), "{" + items.indexOf(m) + "}");
      q = q.replaceAll(s.toLowerCase(), " ");
    }
  const params = query(machine.id, range);
  if (/\b(do not|never|cancel|don.t)\b/.test(q))
    return say("No changes made. Ask a new question to continue.");
  if (/\b(assign|reassign)\b/.test(q))
    return say(
      "Assign ownership from the case page. Only managers can choose an eligible owner and confirm this change.",
      { page: "cases" },
    );
  if (
    /\b(today|yesterday|live|right now|last week|shift|last hour|ytd|last month)\b|\d+:\d+/.test(q) ||
    (/\d{4}-\d{2}/.test(q) && /\b(case|investigation|ticket)\b/.test(q))
  )
    return say(
      "I only have the applied historical UTC window. Set the dates above and ask again. There is no live feed.",
    );
  if (
    /\b(?:case|ticket|investigation)\b/.test(q) &&
    /\b(?:brief|briefing|action plan|last|past|yesterday|daily|tomorrow)\b/.test(q)
  )
    return say("Ask for the review separately. No investigation was drafted.");
  if (named.length > 1 && /\b(case|investigation|ticket)\b/.test(q))
    return say("Select a single machine before opening a case.", { page: "machines" });
  if (/\b(start|begin)\b.*\b(selected|existing|this)\b.*\b(case|investigation)\b/.test(q))
    q = "technical guidance";
  if (/\b(start|create|raise|log|new|initiate|open a new)\b.*\b(investigation|case|ticket)\b/.test(q)) {
    if (excluded.length || (!named.length && (previous?.comparison ?? previous?.memory)?.axis === "fleet"))
      return say("Select and name one machine before drafting an investigation from a comparison.", {
        page: "machines",
      });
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
  const guided = await operatorQuestion(q.replace(/\s+/g, " ").trim(), marked, ctx, named, previous);
  if (guided) return guided;
  const advice = await advise(q.trim().replace(/\s+/g, " "), marked, ctx, named, excluded, previous);
  if (advice) return advice;
  if (/\d{4}-\d{2}/.test(q))
    return say("Use a UTC date with a waste, production or stop summary, or set the date filters.");
  const result = await analyse(
    q.trim(),
    ctx,
    machine,
    named.filter((m) => !excluded.includes(m)),
    previous,
    excluded,
    marked,
  );
  if (result) return result;
  const { intent, engine } = await plan(q.trim() || "summary", previous?.intent, optIn);
  const respond = (text: string, source: string, page: Screen, caseId?: string) =>
    say(text, { page, caseId, source, engine, intent });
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
            " min · uptime " +
            fmt(o.running_seconds == null ? null : o.running_seconds / 60) +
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
        backtest?: Backtest[];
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
            ". " +
            forecastReview(f.backtest?.find((row) => row.horizon === 7))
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
    "I couldn’t resolve this request. Try a machine, metric and period, or ask a human reviewer to check it.",
  );
}
