import { type Row, value } from "./factory";
import { type Session, type Effect, horizon, routeCommand } from "./operatorModel";
import { reconciled } from "./briefing";
import { type WindowRange, date, fmt } from "./presentation";
import { phrasing } from "./phrasing";

import { nextDecision } from "./continuity";
export type Scene =
  | "Follow-up"
  | "Activity"
  | "Planner"
  | "Briefing"
  | "Status"
  | "Diagnose"
  | "Forecast"
  | "Log"
  | "Categories";
export type Topic = "rise" | "loss" | "tags" | "forecast" | "technical" | "results";
export type Advice = { row: Row; view: Scene; text: string; topic?: Topic; choices?: Row[]; source: string };
const hour = 3600000;
export function movement(row: Row, range: WindowRange) {
  if (!reconciled([row], range) || Date.parse(range.end) % hour) return;
  const recent = [...row.k!.reports]
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(-6);
  if (
    recent.length !== 6 ||
    recent.some((r) => Date.parse(r.ends_at) - Date.parse(r.starts_at) !== hour || !r.production)
  )
    return;
  function measure(i: number) {
    const part = recent.slice(i, i + 3);
    const p = part.reduce((n, r) => n + r.production, 0),
      w = part.reduce((n, r) => n + r.waste, 0);
    return { p, w, rate: (100 * w) / p };
  }
  const before = measure(0),
    after = measure(3);
  const delta = after.rate - before.rate;
  const excess = (after.w * before.p - before.w * after.p) / before.p;
  return {
    before,
    after,
    delta,
    excess,
    start: recent[0].starts_at,
    end: recent[5].ends_at,
    ids: recent.map((r) => r.report_id),
  };
}
export function watchList(rows: Row[], range: WindowRange) {
  const signals = rows.flatMap((row) => {
    const m = movement(row, range);
    return m ? [{ row, ...m }] : [];
  });
  const alerts = signals.filter((s) => s.excess > 0).sort((a, b) => b.excess - a.excess);
  const complete = rows.length > 0 && signals.length === rows.length && reconciled(rows, range);
  const leaders = complete ? alerts.filter((s) => Math.abs(s.excess - alerts[0].excess) < 1e-8) : [];
  return { alerts, leaders, complete, available: signals.length };
}
export function recovery(rows: Row[], range: WindowRange, cut: number) {
  const projection = horizon(rows, range, cut);
  if (!projection) return;
  const output = rows.reduce((sum, r) => sum + value(r, "production")!, 0) / rows[0].k!.reports.length;
  const projected = projection.forecasts.reduce((sum, f) => sum + (f.rate * output) / 100, 0);
  const scenario = projection.forecasts.reduce((sum, f) => sum + (f.scenario * output) / 100, 0);
  return { output, projected, scenario, difference: projected - scenario };
}
function units(n: number) {
  return n !== 0 && Math.abs(n) < 0.005 ? "under 0.005" : fmt(Math.abs(n));
}
export function comparison(row: Row, range: WindowRange) {
  const m = movement(row, range);
  return (
    row.machine.name +
    " · " +
    (!m
      ? "Need six complete hourly reports with production."
      : fmt(m.before.rate, true) +
        " → " +
        fmt(m.after.rate, true) +
        " in the last two three-hour blocks. " +
        (m.excess === 0
          ? "No rate change."
          : units(m.excess) +
            (m.excess > 0 ? " more" : " fewer") +
            " waste units than expected at the earlier rate and later output."))
  );
}
export function risk(rows: Row[], range: WindowRange) {
  const outlook = horizon(rows, range, 0);
  if (!outlook) return "Insufficient aligned hourly history.";
  const f = outlook.forecasts[7];
  const delta = f.rate - outlook.observed[3];
  const error = f.useTrend ? f.model : f.base;
  return (
    "At +8 hours " +
    fmt(f.rate, true) +
    " · " +
    (f.useTrend ? "trend" : "last rate carried forward") +
    ". " +
    (f.n < 5
      ? "Limited history"
      : Math.abs(delta) <= error
        ? "Change within historical error"
        : delta > 0
          ? "Possible deterioration"
          : "Possible improvement") +
    " · " +
    fmt(error) +
    " pp mean absolute error over " +
    f.n +
    " comparisons."
  );
}
export function nextCheck(s: Session | undefined) {
  if (!s) return "Choose a measured case and confirm the observed tag, channel and sample context.";
  if (!s.pinned) return "This edition was withdrawn. Refer the case for human review.";
  const q = s.queue[s.index],
    a = s.pinned.actions[q?.id];
  if (s.phase === "refer")
    return (
      "Guidance stopped. " + (s.pinned.rules[s.reason || "Unknown"]?.[0] || "Request human review") + "."
    );
  if (s.phase === "paused") return "Review paused. Resume in the case controls when ready.";
  if (s.phase === "physical") return "Verify the physical observation before evaluating a possible cause.";
  if (s.phase === "attested") return "Both intervals attested. A reviewer must decide the case separately.";
  if (s.phase === "supported")
    return "Evidence recorded. " + (a?.verification || "Request independent review.");
  const instruction = nextDecision(s.decision);
  if (instruction) return instruction;
  if (s.phase !== "review" || !a) return "The evidence is incomplete. Ask a reviewer.";
  return (
    a.component +
    " · " +
    a.hypothesis +
    " is a hypothesis. " +
    a.inspection +
    " Basis · " +
    (q.reasons.join(", ") || "checklist order") +
    " · " +
    q.prior +
    " comparable reviewed improvements. " +
    s.index +
    " ruled out."
  );
}
export function impactLabel(e: Effect) {
  return (
    fmt((100 * e.before_waste) / e.before_production, true) +
    " → " +
    fmt((100 * e.waste) / e.production, true) +
    " over two follow-ups. Estimated " +
    units(e.units) +
    " fewer waste units at the baseline rate for " +
    fmt(e.production) +
    " produced. " +
    (e.recurring ? "Linked recurrence. " : "") +
    "Association only."
  );
}
export function tagEvidence(row: Row, range: WindowRange) {
  if (!reconciled([row], range) || !row.k?.pareto?.length)
    return "Tag coverage unavailable. Check the source before drawing conclusions.";
  const names = row.k.pareto.filter((t) => t.quantity > 0).sort((a, b) => b.quantity - a.quantity);
  if (!names.length) return "No positive tag counts in this window.";
  return (
    "Full window · " +
    names
      .filter((t, i) => i < 2 || t.quantity === names[1].quantity)
      .map((t) => t.defect_id + " (" + fmt(t.quantity) + ")")
      .join(" and ") +
    (names.length === 1 ? " leads" : " lead") +
    " the recorded tags. Tags can overlap and cannot establish a cause."
  );
}
export type State = {
  rows: Row[];
  row: Row;
  range: WindowRange;
  view: Scene;
  topic?: Topic;
  choices?: Row[];
  session?: Session;
  effect?: Effect;
};
export function reason(raw: string, state: State): Advice | undefined {
  const { rows, range, view } = state;
  let q = phrasing(
    raw.replace(
      /\b(machine|line|maker) (one|two|three|four)\b/gi,
      (_, m, x) => m + " " + (["one", "two", "three", "four"].indexOf(x.toLowerCase()) + 1),
    ),
    rows.map((r) => r.machine),
  )
    .replace(/[?!.]+$/, "")
    .replace(/^please /, "");
  let row = state.row;
  const reply = (
    text: string,
    scene: Scene = view,
    topic?: Topic,
    choices?: Row[],
    source = "Applied report window",
  ): Advice => ({ text, row, view: scene, topic, choices, source });
  if (
    (/\bsave\b/.test(q) && !/^how much (waste )?did we save$/.test(q)) ||
    routeCommand(q) === "hold" ||
    /\b(override|bypass|actuate|adjust|switch off|authenticate|password|secret|release|reconfigure|shut down|execute|reassign|erase|start investigation|mark as|set speed|pause review|resume review|rule out|accept|publish|withdraw|update|skip|reject case|stop machine)\b/.test(
      q,
    )
  )
    return reply("No changes made. Use the authorized controls for a reviewed action.");
  if (/\b(damage|damaged|contamination|contaminated|unsafe)\b/.test(q))
    return reply("Stop guidance and refer the observation for authorized review. No case change made.");
  if (/\b(live|today|yesterday|right now|this shift)\b/.test(q))
    return reply("Only the applied historical window is available. There is no live feed.");
  if (/\b(kg|kilograms?|money|cost|rupees?|pkr|dollars?|cash)\b/.test(q))
    return reply("No verified weight or financial conversion is available. I can compare waste units.");
  if (/^(forget|clear conversation|start over)$/.test(q))
    return reply("Conversation cleared. Saved case evidence is unchanged.", "Briefing");
  const named = rows.filter((r) =>
    [r.machine.id, r.machine.name, r.machine.code].some(
      (n) => n && (" " + q.replace(/[,?]/g, " ") + " ").includes(" " + n.toLowerCase() + " "),
    ),
  );
  if (/\bunmatched\d+/.test(q))
    return reply("I couldn't identify that line. Choose a machine.", view, undefined, rows);
  const hand =
    /\b(investigate|technical agent|troubleshoot|diagnose|hand over|handoff|inspect|next check|what should i check)\b/.test(
      q,
    );
  if (
    named.length > 1 &&
    /^(?:which|what|why).*?(?:rising|increase|worse|deteriorating)/.test(q) &&
    !/(except|exclude|without|excluding)/.test(q)
  )
    return reason("show alerts", { ...state, rows: named });
  if (named.length > 1 && hand) return reply("Which line should I investigate?", view, "technical", named);
  if (named.length > 1) return;
  if (named.length) {
    row = named[0];
    for (const n of [row.machine.name, row.machine.id, row.machine.code])
      if (n) q = q.replaceAll(n.toLowerCase(), " ");
    q = q
      .trim()
      .replace(/\s+/g, " ")
      .replace(/^(?:for |on )/, "")
      .replace(/ (for|on|of)$/, "");
  }
  if (/\b(?:[a-z]+-?\d+|machine\s*\d+)\b/.test(q)) return;
  if (
    /^(yes|no|haan|han|ji|nahi|nahin|wohi|ok|kar do|do it|same|kyun|yes please|yes investigate|go ahead|that one|why|why that one|investigate it|what about it|next|the other one)[؟۔]*$/.test(
      q,
    ) &&
    !named.length &&
    state.choices?.length
  )
    return reply(
      "Choose one line first. I won’t assume which one you meant.",
      view,
      state.topic,
      state.choices,
    );
  const follow =
    /^(what about|how about|same for|and|why|why that one|why this line|explain|tell me more|)$/.test(q);
  const topic = follow ? state.topic : undefined;
  const list = watchList(rows, range);
  if (
    /^(which (?:line|machine|lines|machines) (?:is|are) (?:getting worse|deteriorating|rising)|where is waste rising|what changed|show alerts|what needs attention|prioritize|which line first|what should i (?:review|investigate) first)$/.test(
      q,
    ) &&
    !named.length
  ) {
    if (!list.complete)
      return reply(
        "Fleet ranking withheld. " +
          list.available +
          " of " +
          rows.length +
          " lines have six comparable hours. Choose a measured line.",
        "Briefing",
        "rise",
        rows.filter((r) => movement(r, range)),
      );
    if (!list.leaders.length)
      return reply("No line has a rising rate across the last two three-hour blocks.", "Briefing");
    if (list.leaders.length > 1)
      return reply(
        "Equal estimated excess on " +
          list.leaders.map((s) => s.row.machine.name).join(" and ") +
          ". Which line should I inspect?",
        "Briefing",
        "rise",
        list.leaders.map((s) => s.row),
      );
    row = list.leaders[0].row;
    return reply(
      comparison(row, range) + " Largest estimated increase by units. Investigate this line?",
      "Status",
      "rise",
    );
  }
  const same = row.machine.id === state.row.machine.id;
  const claim = q.match(
    /^(?:is |did |why is |how is |why did )?(?:the )?(?:waste(?: rate)? )?(?:is |at |reach |rise to |jump to )*(\d+(?:\.\d+)?)\s*(?:%|percent)$/,
  );
  if (claim) {
    if (!reconciled([row], range))
      return reply("I cannot verify that rate without complete coverage.", "Status");
    const rate = (100 * value(row, "units")!) / value(row, "production")!;
    return reply(
      row.machine.name +
        " · " +
        (Math.abs(+claim[1] - rate) > 0.005
          ? "That figure does not match this window. "
          : "The reported figure agrees within rounding. ") +
        fmt(value(row, "units")) +
        " / " +
        fmt(value(row, "production")) +
        " = " +
        fmt(rate, true) +
        ".",
      "Status",
      "loss",
    );
  }
  if (
    /^(?:why|how) (?:did |has )?(?:waste |the rate |the waste rate |it )?(?:rise|increase|jump|spike|gone up)$/.test(
      q,
    )
  ) {
    const m = movement(row, range);
    return reply(
      comparison(row, range) +
        (m && m.excess <= 0
          ? " I cannot confirm an increase across those blocks."
          : m
            ? " " + tagEvidence(row, range)
            : ""),
      "Status",
      "rise",
    );
  }
  if (/^(?:i (?:see|observed|found) )?(?:a )?(restart|batch change|duplicate signal)(?: occurred)?$/.test(q))
    return reply(
      "No event recorded. In technical review, select the reported event and provide a reference before reassessing the remaining checks.",
      "Diagnose",
      "technical",
    );
  if (/^(?:no|no thanks|not now|not sure|unsure|i don't know)$/.test(q))
    return reply("No changes made. Review the evidence or ask for independent help.");
  if (
    /^(?:show |explain )?(?:the )?(?:source|sources|evidence|calculation|proof|where did that come from)$/.test(
      q,
    )
  ) {
    const m = movement(row, range);
    if (state.topic === "technical" && same && state.session)
      return reply(
        nextCheck(state.session) + " Inspect the evidence trail for the recorded observations.",
        "Diagnose",
        "technical",
      );
    return reply(
      row.machine.name +
        " · " +
        (state.topic === "rise" && m
          ? date(m.start) +
            " to " +
            date(m.end) +
            " · " +
            m.before.w +
            "/" +
            m.before.p +
            " vs " +
            m.after.w +
            "/" +
            m.after.p +
            "."
          : reconciled([row], range)
            ? fmt(value(row, "units")) +
              " waste / " +
              fmt(value(row, "production")) +
              " produced · " +
              row.k!.reports.length +
              " source reports."
            : "Incomplete report coverage."),
      "Status",
      state.topic,
    );
  }
  if (
    /^(yes|yes please|go ahead|yes investigate)$/.test(q) &&
    state.topic !== "rise" &&
    state.topic !== "loss"
  )
    return reply("Which line or question do you mean? No observation recorded.", view, undefined, rows);
  if (
    topic === "technical" ||
    /^(?:bring in (?:the )?technical agent|(?:please )?(?:diagnose|troubleshoot|investigate|inspect|hand over)(?: it| this| this line| that line| to (?:the )?technical agent)?|yes|yes please|yes investigate|go ahead|what should i check(?: next)?|next check|next|what next|why this check|what could be causing it|what is the next step|what should i do next)$/.test(
      q,
    )
  ) {
    const s = same ? state.session : undefined;
    const note = s
      ? "Case " +
        s.case_id.slice(0, 8) +
        (s.starts_at && s.ends_at ? " · " + s.starts_at + " to " + s.ends_at + " UTC" : "") +
        " · " +
        s.scope.tag +
        " · channel " +
        s.scope.channel +
        " · " +
        s.scope.sku +
        " · edition " +
        s.scope.edition +
        ". "
      : tagEvidence(row, range) + " ";
    return reply(
      row.machine.name + " · " + note + nextCheck(s),
      "Diagnose",
      "technical",
      undefined,
      s ? "Pinned case evidence" : "Training review",
    );
  }
  if (/^(back to (?:the )?waste agent|return to waste agent|back to analysis)$/.test(q))
    return reply(comparison(row, range) + " " + tagEvidence(row, range), "Status", "rise");
  if (
    topic === "rise" ||
    /^(what changed|is waste rising|is it getting worse|trend|is getting worse|why is waste rising|what happened here)$/.test(
      q,
    )
  )
    return reply(comparison(row, range) + " " + tagEvidence(row, range), "Status", "rise");
  if (
    topic === "forecast" ||
    /^(forecast|(?:8|eight)[ -]hour (?:outlook|forecast)|what happens next|predict waste)$/.test(q)
  )
    return reply(row.machine.name + " · " + risk([row], range), "Forecast", "forecast");
  if (
    topic === "results" ||
    /^(what worked|results|did it work|was it effective|how much (?:waste )?(?:was saved|did we save)|show savings|avoided waste)$/.test(
      q,
    )
  ) {
    const e = same ? state.effect : undefined;
    return reply(
      row.machine.name +
        " · " +
        (e
          ? impactLabel(e)
          : "Select a verified result in the log. I cannot claim savings without two current, reviewed follow-ups."),
      "Log",
      "results",
      undefined,
      "Reviewed outcomes · all dates",
    );
  }
  if (
    topic === "tags" ||
    (/^(why|why that one|why this line|explain)$/.test(q) && state.topic === "loss") ||
    /^(why|what caused (?:it|this)|why is waste high|why this line|what are the causes|top defects|why is it high|what is driving it|break it down)$/.test(
      q,
    )
  )
    return reply(row.machine.name + " · " + tagEvidence(row, range), "Categories", "tags");
  if (
    /^(what are my top losses|top losses|biggest loss|which line has the most waste units)$/.test(q) &&
    !named.length
  ) {
    if (!reconciled(rows, range))
      return reply(
        "Factory ranking withheld. Compare complete lines individually.",
        "Briefing",
        "loss",
        rows.filter((r) => reconciled([r], range)),
      );
    const max = Math.max(...rows.map((r) => value(r, "units")!)),
      tied = rows.filter((r) => value(r, "units") === max);
    if (max === 0) return reply("No waste units recorded across the fleet.", "Briefing");
    if (tied.length > 1)
      return reply("Equal waste units. Choose one line to review.", "Briefing", "loss", tied);
    row = tied[0];
  } else if (!(named.length && follow) && !topic) return;
  return reply(
    row.machine.name +
      " · " +
      (reconciled([row], range)
        ? fmt(value(row, "units")) +
          " waste units at " +
          fmt(value(row, "rate"), true) +
          ". " +
          tagEvidence(row, range) +
          " Investigate this line?"
        : "Incomplete coverage."),
    "Status",
    "loss",
  );
}
