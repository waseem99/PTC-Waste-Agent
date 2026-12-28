import type { Session } from "./operatorModel";
import type { Shift } from "./shift";
import { normalizeSpeech, stamp } from "./shift";
import { date, fmt } from "./presentation";
export type Decision = {
  component: string;
  band: [number, number] | null;
  value: number | null;
  status: string;
  competing: string[];
  comparison: boolean;
  extra_review: boolean;
};
export type Point = {
  report: string;
  source: string;
  production: number;
  waste: number;
  quantity: number | null;
  starts_at: string;
};
export type Pulse = {
  recovery?: string | null;
  points: Point[];
  quality_check?: {
    status: "pending" | "lower" | "increased" | "not_sustained";
    counts: number[];
    sources: string[];
  };
  target?: { rate: number; limit: number; passed: boolean } | null;
  status: string;
  reason: string;
  version: number;
  case_version: number;
  case_status: string;
  recurring: boolean;
  tag: string;
  action: string;
  edition: number;
  starts_at: string;
};
export type Packet = {
  snapshot?: string;
  order?: { tag: string; channel: string; action: string }[];
  eq: string;
  window: string;
  reports: { at: string; id: string; tags: string[] }[];
  leads: string[];
  answers: string[];
  edition: number;
  summary: string;
  pick?: string;
};
export type Draft = { id: string; version: number; event?: string; value?: number };
export function transfer(p: Shift, answers: string[]): Packet | undefined {
  if (p.simulated || p.gaps.length || !p.current || !p.previous) return;
  const reports = p.hours
    .slice(8)
    .flatMap((h) =>
      h ? [{ at: h.time, id: h.report, tags: Object.keys(h.tags ?? {}).filter((k) => h.tags![k] > 0) }] : [],
    );
  const candidates = p.memory.pending.filter(
    (c) =>
      c.status === "investigating" &&
      c.at &&
      reports.some((r) => Date.parse(r.at) === Date.parse(c.at!)) &&
      c.case_id,
  );
  return {
    eq: p.equipment,
    window: stamp(p, 8) + " – " + stamp(p, 0),
    reports,
    leads: p.checks.leaders,
    answers,
    edition: p.memory.edition,
    summary:
      fmt(p.previous.rate, true) +
      " → " +
      fmt(p.current.rate, true) +
      " · " +
      p.checks.stops +
      " distinct stops · " +
      p.checks.quality +
      "/8 inspections",
    pick:
      candidates.length === 1 && p.memory.open === p.memory.pending.length
        ? candidates[0].case_id!
        : undefined,
  };
}
export const messages: Record<string, string> = {
  missing: "Request the missing sample index.",
  deviation:
    "Reading outside the reviewed band. Refer the finding or correct a transcription error with a new reference.",
  compare: "Compare competing observations before supporting a hypothesis.",
  physical: "Confirm the physical observation.",
  review: "Check supporting evidence.",
  supported: "Ready for the case owner to record the reviewed step.",
  submit: "The two reports qualify. Submit for independent review.",
  decision: "Both reports attested. A reviewer must decide closure.",
  wait: "Hold for comparable follow-up evidence.",
  reassess: "Improvement failed a check. Reassess the investigation.",
  recurrence: "A linked recurrence needs review.",
  changed: "Evidence changed. Request a fresh review.",
  withdrawn: "Guidance withdrawn. Refer to a reviewer.",
  verified: "Reviewed outcome. Check for later recurrence.",
  paused: "Review paused. Resume through the case controls.",
  refer: "Refer for authorized review.",
  restart: "Case version changed. Begin a fresh investigation.",
  escalated: "Awaiting escalation review.",
};
export function message(p: Pulse) {
  if (p.status === "review" && p.case_status === "awaiting_verification")
    return "Both follow-ups qualify. Independent verification is required.";
  return messages[p.status] ?? "Review the current case.";
}
export function threshold(p: Pulse) {
  if (!p.target) return "";
  return (
    "First report · target metric " +
    fmt(p.target.rate, true) +
    (p.target.passed ? " within " : " above ") +
    fmt(p.target.limit, true) +
    "."
  );
}
export function outcome(p: Pulse) {
  const text = p.points.map((h) => fmt((h.waste * 100) / h.production, true)).join(" → ");
  return (
    message(p) +
    (p.recovery ? " " + p.recovery : "") +
    (p.target ? " " + threshold(p) : "") +
    (text ? " Waste rate · " + text + "." : "") +
    (p.status === "reassess" || p.status === "wait" ? " " + p.reason.replaceAll("_", " ") + "." : "") +
    (p.recurring ? " Linked recurrence." : "")
  );
}
export function nextDecision(d?: Decision | null) {
  if (!d) return;
  if (d.status === "missing" || d.status === "deviation" || d.status === "compare")
    return (
      d.component + " · " + messages[d.status] + (d.band ? " Training range " + d.band.join("–") + "." : "")
    );
}
export type AdviceTurn = { text: string; uncertain?: boolean; draft?: Draft };
export function consult(raw: string, s?: Session, p?: Pulse): AdviceTurn | undefined {
  const q = normalizeSpeech(raw)
    .replace(/\s+/g, " ")
    .replace(/^(please |can you |could you |mujhe )/, "")
    .trim();
  const roman = /\b(karo|kya|tha|thi|hai|hain|batao|dikhao|ghalat|sahi|agla|kyun|badlo|hua|gaya)\b/.test(q);
  const ur = /[\u0600-\u06ff]/.test(q);
  const reply = (en: string, r: string, u: string) => ({ text: ur ? u : roman ? r : en });
  const reading = q.match(
    /^(?:(?:actually|correction|correct|change|update|the|sahi) )?(?:sample index|reading|sample reading|index|ریڈنگ|انڈیکس)(?: is| was| to| ko|:)? (\d{1,3})(?: hai| tha| thi| karo| ہے| تھی)?$/,
  );
  const event = q.match(
    /^(?:(?:actually|correction|change|correct|update|the) )?(?:event|واقعہ)(?: was| is| to|:)? (restart|batch change|duplicate signal|none|دوبارہ آغاز|بیچ کی تبدیلی|کوئی نہیں)(?: tha| hai| تھا)?$/,
  );
  const query =
    /^(?:(?:show|compare|explain|show me|what are|what is) )?(?:other causes|the alternatives|alternatives|competing causes|competing evidence|other stations|why this station|why this action|why not the other one|what else could it be|doosri wajah|aur kya wajah hai|دوسری وجہ|وجوہات)$/.test(
      q,
    );
  const follow =
    /^(?:did (?:that|the action|this action) work|check (?:the )?(?:action|outcome|follow ups|follow-ups)|is it better|can we close (?:it|this)|how did it turn out|action ka result(?: kya hai)?|behtari hui|نتیجہ|کیا بہتری آئی)$/.test(
      q,
    );
  const need =
    /^(?:(?:what|which) )?(?:reading (?:is )?(?:needed|required)|sample index|next reading|parameter limits|parameter|sample range|required parameters|agla check|reading kya hai|کون سی ریڈنگ|اگلا مرحلہ)$/.test(
      q,
    );
  if (!reading && !event && !query && !follow && !need) return;
  if (
    !s ||
    !p ||
    p.version !== s.version ||
    !s.pinned ||
    ["withdrawn", "restart", "changed"].includes(p.status)
  )
    return reply(
      "Select a current case with published guidance. No changes made.",
      "Pehle sahi case kholein.",
      "پہلے درست کیس منتخب کریں۔",
    );
  if (follow) {
    const values = p.points.map((x) => fmt((100 * x.waste) / x.production, true)).join(" → ");
    const good = p.status === "verified" && !p.recurring;
    return reply(
      outcome(p),
      good ? "Review mukammal. " + values : "Tasdeeq baqi hai. " + values,
      (good ? "جائزہ مکمل۔ " : "مزید تصدیق درکار ہے۔ ") + values,
    );
  }
  if (p.case_status !== "investigating" || ["refer", "paused", "attested", "supported"].includes(s.phase))
    return { text: outcome(p) };
  const d = s.decision;
  if (!d) return { text: "Refresh the measured case." };
  if ((reading || event) && /[?؟]/.test(raw))
    return { uncertain: true, text: "Confirm the observation before drafting a change." };
  if (reading || event) {
    if (s.phase !== "review")
      return reply(
        "Confirm the physical observation first.",
        "Pehle sample check karein.",
        "پہلے نمونہ چیک کریں۔",
      );
    const draft: Draft = { id: s.case_id, version: s.version };
    if (reading) {
      if (!d.band || +reading[1] > 100)
        return reply(
          "Use a 0–100 sample index only on a mapped station.",
          "Sirf mapped station par 0–100 index dein.",
          "صرف متعلقہ اسٹیشن پر ۰ سے ۱۰۰ تک انڈیکس درج کریں۔",
        );
      draft.value = +reading[1];
    } else {
      const key = event![1];
      const translated: Record<string, string> = {
        "دوبارہ آغاز": "restart",
        "بیچ کی تبدیلی": "batch change",
        "کوئی نہیں": "none",
      };
      const word = translated[key] ?? key;
      draft.event = word === "none" ? "" : Object.keys(s.pinned.events).find((k) => k.toLowerCase() === word);
      if (draft.event === undefined) return { text: "No published event matches this observation." };
    }
    return {
      ...reply(
        "Draft only. Check the value and add a reference before confirming.",
        "Draft tayyar hai. Reference de kar tasdeeq karein.",
        "مسودہ تیار ہے۔ حوالہ دے کر تصدیق کریں۔",
      ),
      draft,
    };
  }
  if (need) {
    const range = d.band ? d.band.join("–") : "—";
    return reply(
      nextDecision(d) ??
        (d.band
          ? d.component + " · " + d.value + " within " + range + ". Check the observation."
          : "No numeric limit in this edition. Use the sample reference."),
      d.component + " · Had " + range + " · reading " + (d.value ?? "—") + " · tasdeeq karein.",
      d.component + " · حد " + range + " · ریڈنگ " + (d.value ?? "—") + " · تصدیق کریں۔",
    );
  }
  const options = s.queue
    .slice(s.index, s.index + 3)
    .map((a) => {
      const station = s.pinned!.actions[a.id].component;
      return station + " (" + (a.reasons.join(", ") || "checklist") + " · " + a.prior + " reviewed)";
    })
    .join(" / ");
  return reply(
    options +
      ". Ranked by observed signals, then comparable outcomes and checklist order. No cause confirmed.",
    options + " · Wajah ki tasdeeq baqi hai.",
    options + " · وجہ کی تصدیق باقی ہے۔",
  );
}
export function pointLabel(point: Point) {
  return (
    date(point.starts_at) +
    " · " +
    point.waste +
    " / " +
    point.production +
    " · " +
    fmt((100 * point.waste) / point.production, true)
  );
}
