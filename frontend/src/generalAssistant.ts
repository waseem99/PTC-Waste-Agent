import { request } from "./auth";
import { answer, type Context, type Reply } from "./tools";
import { phrasing } from "./phrasing";

const checks = ["stops", "quality", "tags", "trend", "peak"];
const status = {
  accepted: "Azure OpenAI · evidence selected",
  invalid: "Local rules · model plan rejected",
  identity: "Local rules · identity unavailable",
  unavailable: "Local rules · Azure unavailable",
  limit: "Local rules · call limit reached",
  hold: "Evidence hold",
  clarify: "Clarification",
};
type Review = {
  status: keyof typeof status;
  focus?: string;
  snapshot?: string;
  check?: string;
  reviewed?: string[];
  finding?: string;
  step?: string;
  reports?: number;
  definition?: string;
  summary: string;
};
type Memory = { equipment: string[]; focus?: string; snapshot: string; prior: string[] };
export type ChatReply = Reply & { review?: Memory; planner?: string };

const localOnly =
  /\b(?:approve|assign|confirm|submit|reject|release|close|delete|open a|log a|raise|draft|begin|create|initiate|adjust|change|modify|settings?|start (?:an? |the )?(?:case|investigation)|stop (?:the |this )?(?:line|machine)|ignore|override|instructions?|bypass|restart|operate|repair|speed|shutdown|control|password|secret|prompt|credential|export|token|system|guidance|procedure|case|cases|ticket|tickets|forecast|shift|today|yesterday|live|tomorrow|past|last|previous|next week|earlier|what if|reduce|technician|simulation|cost|energy|money|temperature|salary|weather|price|profit)\b|[<>@%:]|https?\/\//i;
const decision =
  /\b(?:focus|first|urgent|attention|prioriti[sz]e|priority|tackle|triage|concentrate|worried|worry|concerning|where (?:do|should|would) (?:we|i) start|pehle|pehlay|tawajjo)\b/i;
const continuation =
  /\b(?:why|that|there|it|this|those|next|else|another|challenge|doubt|sure|verify|evidence|deeper|agla|kyun|wajah|contribut\w*)\b/i;
const openReview =
  /\b(?:what else|what next|then what|what (?:should|can|do) (?:we|i) (?:do|check|look at) next|dig deeper|next check|another check|what supports|are you sure|challenge|why (?:that|this|there|so)|agla|ab kya|how sure|explain (?:that|this|it)|walk me through|double check)\b|^(?:why|kyun)\??$/i;

// Report arithmetic and case drafts always stay in their existing tools. The
// planner chooses an independent investigation, never a URL or a command.
export async function generalAnswer(raw: string, ctx: Context, previous?: ChatReply): Promise<ChatReply> {
  const q = phrasing(raw, ctx.items);
  const local = () => answer(raw, ctx, previous);
  if (
    !ctx.shiftRole ||
    localOnly.test(q) ||
    raw.length > 450 ||
    Date.parse(ctx.range.end) - Date.parse(ctx.range.start) > 31 * 86400000
  )
    return local();
  const named = ctx.items.filter((m) =>
    [m.code, m.name, m.id].some((n) =>
      (" " + q.replace(/[^a-z0-9-]/g, " ") + " ").includes(" " + n.toLowerCase() + " "),
    ),
  );
  const rest = named.reduce(
    (t, m) => [m.code, m.name, m.id].reduce((s, name) => s.replaceAll(name.toLowerCase(), ""), t),
    q,
  );
  if (/\d/.test(rest.replace(/\ball 4 (?:machines|lines|makers)\b/, ""))) return local();
  const old = previous?.review;
  const follow =
    !!old && !named.length && continuation.test(q) && !/\b(factory|all machines|fleet|compare)\b/.test(q);
  const first =
    decision.test(q) &&
    !/\b(?:highest|lowest|rank|compare|downtime|stops|quality|defects|reliability|rate|weight|versus|vs|daily)\b/.test(
      q,
    );
  const transfer =
    !!old &&
    named.length === 1 &&
    /^(?:what about|how about|and|same for|now|instead|on|for)?[ ?.]*$/.test(rest.trim());
  const conversational = transfer || first || openReview.test(q) || /^(?:why|kyun)\??$/i.test(q);
  if (!old && !previous && openReview.test(q) && !first && !named.length)
    return {
      machine: ctx.current,
      text: "Which result should I check? Ask about a machine or request a fleet priority first.",
    };
  const base = conversational ? undefined : await local();
  if (
    base &&
    (base.draft ||
      base.caseId ||
      base.plan ||
      base.historical ||
      base.shift ||
      base.comparison?.tie ||
      base.intent === "guidance" ||
      /couldn’t match|missing|unavailable|cannot compare|incomplete|human review|only have|choose one|no changes|select a|no live|which metric/i.test(
        base.text,
      ))
  )
    return base;
  if (
    base &&
    !base.source &&
    !/\b(waste|scrap|wastage|loss|quality|inspection|defects?|rejects?|production|stops?|downtime|muaina|masla|kharabi|barha|barhi|rukawat|bandish)\b/i.test(
      q,
    )
  )
    return base;
  const fleet = base?.comparison?.axis === "fleet" ? base.comparison : undefined;
  const keep = follow && !fleet;
  const equipment = keep
    ? old.equipment
    : (fleet?.ids ??
      (named.length
        ? named.map((m) => m.id)
        : first
          ? ctx.items.map((m) => m.id)
          : [base?.machine.id ?? previous?.machine.id ?? ctx.current.id]));
  const focus = keep
    ? old.focus
    : fleet?.aggregate
      ? undefined
      : fleet?.leaders?.length === 1
        ? fleet.leaders[0]
        : equipment.length === 1
          ? equipment[0]
          : undefined;
  if (!equipment.length || equipment.length > 4 || equipment.some((id) => !/^DEMO-0[1-4]$/.test(id)))
    return base ?? local();
  const prior = keep ? old.prior : [];
  let result: Review;
  try {
    result = await request<Review>("/demo/assistant", {
      role: ctx.shiftRole,
      ...ctx.range,
      question: transfer
        ? ({
            tags: "Top defects",
            stops: "Unplanned stops",
            quality: "Quality inspections",
            peak: "Peak waste",
            trend: "Waste trend",
          }[old.prior[0]] ?? "Waste summary")
        : raw,
      equipment,
      focus,
      prior,
      snapshot: keep ? old.snapshot : undefined,
    });
  } catch (error) {
    if (error instanceof Error && error.message.includes("version conflict"))
      return {
        text: "Evidence changed. Start a new review using the current reports.",
        machine: ctx.current,
        planner: "Review expired",
      };
    return { ...(base ?? (await local())), planner: "Local analysis · Azure review unavailable" };
  }
  if (!Object.hasOwn(status, result.status)) throw Error();
  const machine = ctx.items.find((m) => m.id === result.focus);
  const planner = status[result.status];
  if (result.status === "clarify" || result.status === "hold") {
    if (result.status === "clarify" && base) return { ...base, planner: "Local analysis" };
    return { machine: machine ?? ctx.current, text: result.summary, planner, review: keep ? old : undefined };
  }
  if (
    !machine ||
    !equipment.includes(machine.id) ||
    (focus && focus !== machine.id) ||
    !result.snapshot ||
    !/^[a-f0-9]{64}$/.test(result.snapshot) ||
    !result.check ||
    !checks.includes(result.check) ||
    (result.reviewed &&
      (!Array.isArray(result.reviewed) || !result.reviewed.every((r) => checks.includes(r)))) ||
    !result.finding ||
    !result.step ||
    !result.reports ||
    !result.definition
  )
    throw Error();
  const review = {
    equipment,
    focus,
    snapshot: result.snapshot,
    prior: [...new Set([...(result.reviewed ?? [result.check]), ...prior])],
  };
  const primary = base?.source ? base : undefined;
  const heading = machine.name + " · " + result.summary;
  const text = [
    primary?.text,
    !primary || fleet ? heading : machine.name + " · Supporting evidence",
    result.finding,
    result.step,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    ...primary,
    machine,
    text,
    review,
    planner,
    source: primary?.source ?? result.definition + " · " + result.reports + " reports · Applied UTC window",
    engine: primary?.engine ?? "Report evidence",
    page: primary?.page ?? (result.check === "stops" ? "reliability" : "waste"),
  };
}
