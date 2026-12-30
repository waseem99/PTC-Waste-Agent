import type { Team } from "./Team";
import { decisionQuery } from "./shiftQuery";
import { explainDecision } from "./ShiftReview";
import { describe, requestTopic } from "./command";

export type Step = {
  action: string;
  component: string;
  hypothesis: string;
  inspection: string;
  band: number[] | null;
  review: string;
  earlier?: { count: number; latest: string; reduction?: number } | null;
  repeated?: number;
  prior: number;
  referred: boolean;
  reports: string[];
  reasons: string[];
};
type Route = { tag: string; channel: string; sku: string; steps: Step[]; compare: boolean };
export type Plan = {
  review?: import("./Prediction").Review;
  followups?: import("./conversation").Followup[];
  key: string;
  mode: string;
  confidence: string;
  question: string;
  messages: { agent: string; text: string }[];
  routes: Route[];
  referrals?: Record<string, string>;
};
export type Memory = {
  tag?: string;
  channel?: string;
  sku?: string;
  excluded: string[];
  value?: number;
  paused?: boolean;
  referral?: string;
  finding?: boolean;
};
export const empty = (): Memory => ({ excluded: [] });
export function state(p: Plan, m: Memory) {
  const route = p.routes.find((r) => r.tag === m.tag && r.channel === m.channel && r.sku === m.sku);
  const steps = route?.steps || [];
  const available = steps.filter((s) => !s.referred && !m.excluded.includes(s.action));
  const step = available[0];
  const tags = [...new Set(p.routes.map((r) => r.tag))];
  const channels = [...new Set(p.routes.filter((r) => r.tag === m.tag).map((r) => r.channel))];
  const choices = () => {
    if (m.referral) return { text: m.referral, buttons: [] };
    if (!tags.length) return { text: p.question, buttons: [] };
    if (m.paused)
      return { text: "Paused. Ask Quality to check the sample before resuming.", buttons: ["Resume check"] };
    if (!m.tag) return { text: p.question, buttons: tags };
    if (!m.channel)
      return {
        text: m.tag + " · Which channel did you observe?",
        buttons: channels.map((c) => "Channel " + c),
      };
    if (!route) return { text: "Which sample type matches the record?", buttons: ["Sample A", "Sample B"] };
    if (!step) return { text: "No remaining supported station. Request supervisor review.", buttons: [] };
    if (route.compare)
      return {
        text: "Competing observations require comparison with a supervisor before continuing.",
        buttons: [],
      };
    if (step.band && m.value === undefined)
      return {
        text:
          step.component +
          " · Enter the measured training index (0–100). Reference band " +
          step.band.join("–") +
          ".",
        buttons: [],
      };
    if (step.band && m.value !== undefined && (m.value < step.band[0] || m.value > step.band[1]))
      return {
        text: "Index " + m.value + " is outside the training band. Stop and refer for supervisor review.",
        buttons: [],
      };
    if (m.finding)
      return {
        text:
          step.component +
          " flagged. " +
          step.review +
          " Confirm in the measured case. Check both subsequent reports with an independent reviewer.",
        buttons: [],
      };
    return {
      text: step.component + " · " + step.inspection + " Is it on standard?",
      buttons: ["On standard", "Non-standard"],
    };
  };
  return { route, steps, step, available, ...choices() };
}

export function interpret(p: Plan, m: Memory, raw: string) {
  let q = raw
    .toLowerCase()
    .trim()
    .replace(/[.?!؟۔]+$/, "")
    .replace(/\s+/g, " ")
    .replace(
      /^(?:nahi(?=[, ]+(?:d-[a-z]|channel|sample|index|reading))|actually|correction|mera matlab|i meant)[, ]+/,
      "",
    );
  q = q
    .replace(
      /^(?:i see|i can see|mujhe|sample mein|sample mein defect) (d-[a-z])(?: nazar aa raha hai| dikh raha hai| hai)?$/,
      "$1",
    )
    .replace(/^(?:it is|it's|yeh|ye) (channel [0-9]+|sample [ab])(?: hai)?$/, "$1")
    .replace(
      /^(?:my mistake|i was wrong|sorry|ghalti se|maaf karna)[, ]+(d-[a-z]|channel [0-9]+|sample [ab])$/,
      "$1",
    );
  const v = state(p, m);
  const advance = (memory: Memory, label: string) => ({ memory, label, reply: state(p, memory).text });
  const stay = (reply: string, label: string) => ({ memory: m, label, reply });
  if (/^(?:reset check|start again|dobara shuru karo)$/.test(q)) return advance(empty(), "Reset check");
  const flag = /^(?:damage|damaged sample|sample kharab hai|damage hai)$/.test(q)
    ? "Damage"
    : /^(?:contamination|contamination hai|contaminated sample)$/.test(q)
      ? "Contamination"
      : /^(?:material|material issue|material ka masla hai)$/.test(q)
        ? "Material"
        : undefined;
  if (flag && p.referrals?.[flag]) return advance({ ...empty(), referral: p.referrals[flag] }, flag);
  if (m.referral) return stay(m.referral, "Referred");
  if (
    /^(?:what next|where am i|what should i look for|where were we in this check|ab kya dekhna hai|agla check kya hai|ab kya check karun|next check|ab kya karun|agla qadam|aage kya|phir kya|what should i check next)$/.test(
      q,
    )
  )
    return stay(v.text, "Next check");
  if (
    /^(?:why|why this check|why that station|why this one|iski wajah kya hai|yeh check kyun|why here|kyun|yeh kyun|is ki wajah|kitna yaqeen hai|how confident are you)$/.test(
      q,
    )
  ) {
    const s = v.step;
    return stay(
      s
        ? s.component +
            " · " +
            s.hypothesis +
            ". " +
            s.reports.length +
            " matching hours. " +
            (s.reasons.join(" / ") || "Checklist order.") +
            " " +
            s.prior +
            " comparable verified outcomes. Cause unconfirmed."
        : p.confidence + " · " + p.messages.map((x) => x.text).join(" "),
      "Why this check",
    );
  }
  if (
    (m.paused || v.route?.compare || (v.step?.band && m.value !== undefined && !v.buttons.length)) &&
    /^(?:what else|alternatives|aur kya|anything else|aur koi wajah|doosri wajah|aur kya ho sakta hai)$/.test(
      q,
    )
  )
    return stay(v.text, "Hold alternatives");
  if (
    /^(?:what else|alternatives|aur kya|anything else|aur koi wajah|doosri wajah|aur kya ho sakta hai)$/.test(
      q,
    )
  ) {
    return stay(
      v.available.length > 1
        ? "Other hypotheses · " +
            v.available
              .slice(1)
              .map((s) => s.component + " — " + s.hypothesis)
              .join(" / ") +
            ". Review the current check first."
        : v.route
          ? "No further eligible alternative. Seek review."
          : v.text,
      "Alternatives",
    );
  }
  if (!p.routes.length) return;
  if (
    /^(?:undo last check|go back one check|pichla check|undo that|my last answer was wrong|ghalat jawab diya|pichla jawab badlo|pichla jawab ghalat tha)$/.test(
      q,
    ) &&
    !m.paused
  ) {
    if (m.finding) return advance({ ...m, finding: false }, "Undo last check");
    if (m.excluded.length)
      return advance({ ...m, excluded: m.excluded.slice(0, -1), value: undefined }, "Undo last check");
    return stay(v.text, "No prior check");
  }
  if (
    /^(?:unsure|not sure|mujhe nahi pata|abhi pata nahi|i don't know|pata nahi|maloom nahi|yaqeen nahi)$/.test(
      q,
    )
  )
    return advance({ ...m, paused: true }, "Unsure");
  if (m.paused) {
    if (/^(?:resume check|continue inspection|aage chalo|dobara check|jaari rakho)$/.test(q))
      return advance({ ...m, paused: false }, "Resume check");
    return;
  }
  const tag = q
    .match(/^(?:defect |sample par |sample pe |sample shows )?(d-[a-z])(?: hai)?$/)?.[1]
    ?.toUpperCase();
  if (tag) {
    if (!p.routes.some((r) => r.tag === tag))
      return advance({ ...empty(), paused: true }, "Unmatched sample");
    return advance({ ...empty(), tag }, tag);
  }
  const channel = q.match(/^(?:channel|ch) ?(\d+)(?: hai)?$/)?.[1];
  if (channel) {
    if (!m.tag || !p.routes.some((r) => r.tag === m.tag && r.channel === channel))
      return advance({ ...empty(), paused: true }, "Unmatched channel");
    return advance({ ...empty(), tag: m.tag, channel }, "Channel " + channel);
  }
  const sku = q.match(/^sample ([ab])(?: hai)?$/)?.[1]?.toUpperCase();
  if (sku && m.channel)
    return advance({ ...empty(), tag: m.tag, channel: m.channel, sku: "Sample " + sku }, "Sample " + sku);
  if (!v.step || !v.route || v.route.compare || m.finding) return;
  const reading = q.match(/^(?:(?:reading|index|reading hai) )?(100|[1-9]?\d)(?: hai)?$/)?.[1];
  if (reading !== undefined && v.step.band)
    return advance({ ...m, value: Number(reading) }, "Index " + reading);
  const yes =
    /^(?:on standard|sab sahi hai|within standard|it is on standard|standard hai|standard ke mutabiq hai|theek hai|sab theek hai|haan standard hai)$/.test(
      q,
    );
  const no =
    /^(?:non[ -]?standard|off standard|outside standard|it is off standard|yeh standard par nahi hai|standard par nahi hai|standard nahi hai|theek nahi hai|masla hai)$/.test(
      q,
    );
  if (yes || no) {
    if (!v.buttons.includes("On standard")) return stay(v.text, "Check held");
    return yes
      ? advance(
          { ...m, excluded: [...m.excluded, v.step.action], value: undefined },
          v.step.component + " · on standard",
        )
      : advance({ ...m, finding: true }, v.step.component + " · non-standard");
  }
}

export function explain(data: Team, id: string, raw: string) {
  const line = data.lines[id],
    topic = requestTopic(raw),
    decision = decisionQuery(raw);
  if (line.state === "unknown") return;
  if (decision && !decision.n) return explainDecision(line, decision.topic);
  if (topic && !topic.n && ["why", "next", "pending", "effect"].includes(topic.topic))
    return describe(data, id, topic.topic);
}

// A visible change of evidence can change priority without stealing operator focus.
export function changeBrief(previous: Team, current: Team, id: string, name: (id: string) => string) {
  const a = previous.command,
    b = current.command;
  const changed = Object.keys(current.lines).filter((k) => a.inquiries?.[k]?.key !== b.inquiries?.[k]?.key);
  const ranked = JSON.stringify(a.leaders) !== JSON.stringify(b.leaders) || a.reason !== b.reason;
  const next = b.inquiries?.[id];
  const parts: string[] = [];
  if (ranked)
    parts.push(
      current.aligned && b.leaders.length
        ? "Priority now " + b.leaders.map(name).join(" / ") + " · " + b.reason + "."
        : b.reason,
    );
  if (changed.includes(id) && next) {
    const before = previous.lines[id],
      after = current.lines[id];
    if (before?.state !== "unknown" && after?.state !== "unknown" && before.rate !== after.rate)
      parts.push(
        name(id) +
          " shift waste moved from " +
          before.rate.toFixed(2) +
          "% to " +
          after.rate.toFixed(2) +
          "%.",
      );
    else parts.push(name(id) + " · updated evidence.");
    const latest = next.followups?.[0];
    if (latest && JSON.stringify(latest) !== JSON.stringify(a.inquiries?.[id]?.followups?.[0]))
      parts.push(latest.label + " · " + latest.step);
    if (!latest || next.mode === "hold") parts.push(next.question);
  }
  const other = changed.filter((k) => k !== id && b.inquiries?.[k]?.mode !== a.inquiries?.[k]?.mode);
  if (other.length) parts.push("Also updated · " + other.map(name).join(", ") + ".");
  return parts.join(" ");
}
