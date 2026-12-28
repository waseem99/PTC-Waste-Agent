import type { Row } from "./factory";
import { value } from "./factory";
import { reconciled } from "./briefing";
import { date, fmt, type WindowRange } from "./presentation";
import { normalizeSpeech, type Language } from "./shift";
import { comparison } from "./reasoning";

const names = {
  rate: ["Waste rate", "Waste feesad", "فضلے کی شرح"],
  units: ["Waste units", "Zaya units", "ضائع شدہ یونٹ"],
  production: ["Output", "Paidawar", "پیداوار"],
  stops: ["Distinct stops", "Alag stops", "الگ بندشیں"],
  downtime: ["Downtime (min)", "Band waqt (min)", "بندش (منٹ)"],
  tags: ["Leading tags", "Aham defects", "اہم نقائص"],
  trend: ["Last six hours", "Aakhri chhay ghantay", "آخری چھ گھنٹے"],
};
type Field = keyof typeof names;
const patterns: [Field, RegExp][] = [
  [
    "rate",
    /\b(?:(?:waste|scrap|rejection) )?(?:rate|percentage|percent|feesad|fisad)\b|فضلے کی شرح|ویسٹ ریٹ|شرح|فیصد|%/gu,
  ],
  [
    "units",
    /\b(?:waste units|waste count|units wasted|wasted units|total waste|how much waste|how much did we waste|how many were wasted|rejected units|zaya units|waste quantity|kitna waste)\b|ضائع شدہ یونٹ|ضائع ہوئے|کل فضلہ/gu,
  ],
  ["production", /\b(?:output|production|produced|made|paidawar|pedaawar)\b|پیداوار/gu],
  ["downtime", /\b(?:downtime|minutes down|band waqt|how long was it down|kitni der band)\b|بندش کا وقت/gu],
  ["stops", /\b(?:stops?|stoppages?|stopped|ruki|rukawat|rukawatein|rukka)\b|بندشیں|رکی/gu],
  [
    "tags",
    /\b(?:(?:main|leading|top|biggest) )?(?:defects?|tags?|loss categories|kharabi|wajah)\b|اہم نقائص|خرابی|نقائص/gu,
  ],
  ["trend", /\b(?:trend|getting worse|getting better|worsening|barh raha|behtari)\b|رجحان/gu],
];
type Selected = { id: string; fields: Field[] };
export type Context = { last: Selected; prior?: Selected; language: Language };
export type Reading = { field: Field; label: string; detail: string };
export type Bundle = {
  line: Row;
  readings: Reading[];
  text: string;
  source: string;
  memory?: Context;
  clarify?: boolean;
};
const pick = (language: Language) => (language === "en" ? 0 : language === "roman" ? 1 : 2);
export function interpret(raw: string, rows: Row[], current: Row, context?: Context) {
  const input = normalizeSpeech(raw).replace(/\s+/g, " ").trim();
  if (
    input.length > 280 ||
    /\b(?:stop|start|disable|restart|shut|control) (?:the )?(?:machine|line|maker|cyg|demo)|بند کرو|\b(?:never|ignore|bypass|override)\b/u.test(
      input,
    )
  )
    return;
  // Let the existing fleet, simulation and historical tools resolve their own scopes.
  if (
    /\b(?:combine[ds]?|fleet|factory|plant|across|compare|versus|vs|difference|excluding|except|without|prioriti[sz]e|highest|lowest|most|least|ranking|rank|if|instead|improving|reduction|target|targets|breaches|scenario|shift|forecast|projection|previous day|last \d+ hours?|past \d+ hours?)\b/.test(
      input,
    )
  )
    return;
  const lang: Language = /[\u0600-\u06ff]/.test(input)
    ? "ur"
    : /\b(aur|batao|batayein|kya|kitna|kitni|kitne|bhi|hai|ka|ki|par|ruki|wahi|dikhao)\b/.test(input)
      ? "roman"
      : "en";
  const unclear = (which: boolean) => ({ clarify: true as const, language: lang, which });
  const found = new Set<Row>();
  let unknown = false;
  let question = input
    .replace(/\b(machine|line|maker|m|cyg|demo)[ #\-]*(\d+)\b/g, (_, prefix, n) => {
      const matches = rows.filter(
        (r) =>
          Number(r.machine.code.match(/\d+$/)?.[0]) === Number(n) &&
          (!["cyg", "demo"].includes(prefix) ||
            [r.machine.code, r.machine.id, r.machine.name].some((s) => s.toLowerCase().startsWith(prefix))),
      );
      if (matches.length !== 1) unknown = true;
      else found.add(matches[0]);
      return " ";
    })
    .replace(/[,،؟?&+;؛]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const reference =
    /^(?:go back|back to (?:that|the previous) line|previous line again|pichli machine|پچھلی machine)$/.test(
      question,
    );
  const same =
    /^(?:(?:and|aur|اور) )?(?:same(?: (?:again|there|for|on|here))?|actually|sorry i meant|i meant|actually i meant|mera matlab|میرا مطلب|what about|how about|repeat(?: that)?|wahi|وہی|بھی|us ka|and|aur|اور)$/.test(
      question,
    );
  const line = found.values().next().value ?? current;
  if (same && /^actually|^i meant|^sorry i meant/.test(question) && !found.size) return unclear(true);
  if (reference || same) {
    if (found.size > 1 || unknown || (reference && found.size)) return unclear(true);
    const saved = reference ? context?.prior : context?.last;
    const target = reference ? rows.find((r) => r.machine.id === saved?.id) : line;
    if (!target || !saved) return;
    return { line: target, fields: saved.fields, language: lang === "en" ? context!.language : lang };
  }
  const keys: { field: Field; offset: number }[] = [];
  for (const [field, match] of patterns)
    question = question.replace(match, (token: string, offset: number) => {
      keys.push({ field, offset });
      return " ".repeat(token.length);
    });
  const fields = [...new Set(keys.sort((a, b) => a.offset - b.offset).map((x) => x.field))];
  const rest = question
    .split(/\s+/)
    .filter(Boolean)
    .filter((word) => !fillers.has(word))
    .join(" ");
  if (!fields.length) return;
  if (
    fields.length === 1 &&
    !context &&
    !found.size &&
    !unknown &&
    lang === "en" &&
    !/\b(?:also|please|as well|give me|can i get|tell me)\b/.test(input)
  )
    return;
  if (rest || fields.length > 4) {
    // Do not partially answer a mixed request or guess at time, numeric claims or instructions.
    if (fields.length > 1 || unknown || /(?:\d|\band\b|\baur\b|اور)/.test(rest)) return unclear(false);
    return;
  }
  if (unknown || found.size > 1) return unclear(true);
  return { line, fields, language: lang };
}
const fillers = new Set(
  "please could would can you tell show give me us i get need want the what what's how many much were are is was did it we have had has do and also then while with plus about there any on for of in from that this line its as well total count times number units output check see were recorded during selected period window per ka ki ke par pe aur kya kitne kitni kitna batayein batao btao dikhao hai hain tha thi hui bhi bar baar dafa mujhe zara ko se iska or اور کی کا کیا ہے ہیں کتنی کتنے کتنا بتائیں بتاؤ بھی پر بار ہوئی دکھائیں کتنی تھی کا".split(
    " ",
  ),
);
export function bundle(
  raw: string,
  rows: Row[],
  current: Row,
  range: WindowRange,
  context?: Context,
): Bundle | undefined {
  const plan = interpret(raw, rows, current, context);
  if (!plan) return;
  const i = pick(plan.language);
  if ("clarify" in plan)
    return {
      line: current,
      clarify: true,
      readings: [],
      source: "Clarification",
      text: (plan.which
        ? [
            "Which single line should I use? Please repeat the measures with its name.",
            "Aik machine aur us ke measures batayein.",
            "ایک مشین اور اس کے پیمانے بتائیں۔",
          ]
        : [
            "I could not verify the whole request. Ask for up to four measures on one line in the selected window.",
            "Aik machine ke liye chaar tak measures batayein.",
            "ایک مشین کے لیے چار تک پیمانے بتائیں۔",
          ])[i],
    };
  const { line, fields } = plan;
  const source = date(range.start) + " – " + date(range.end);
  if (!reconciled([line], range))
    return {
      line,
      readings: [],
      source,
      text:
        line.machine.name +
        " · " +
        ["Incomplete reports. Check coverage.", "Reports na mukammal hain.", "رپورٹیں نامکمل ہیں۔"][i],
    };
  const missing = ["Unavailable", "Maloom nahi", "دستیاب نہیں"][i];
  const readings = fields.map((field) => {
    const label = names[field][i];
    let detail = missing;
    if (field === "tags") {
      const tags = line.k?.pareto;
      if (tags?.length && !line.k?.warnings?.includes("tags_incomplete")) {
        const max = Math.max(...tags.map((t) => t.quantity));
        if (max > 0)
          detail = tags
            .filter((t) => t.quantity === max)
            .map((t) => t.defect_id + " × " + fmt(max))
            .join(", ");
      }
    } else if (field === "trend") detail = comparison(line, range);
    else {
      const n = value(line, field);
      if (n != null && Number.isFinite(n) && n >= 0) detail = fmt(n, field === "rate");
    }
    return { field, label, detail };
  });
  const last = { id: line.machine.id, fields };
  const prior = context?.last.id === last.id ? context.prior : context?.last;
  return {
    line,
    readings,
    text: [line.machine.name, ...readings.map((v) => v.label + " " + v.detail)].join(" · "),
    source,
    memory: { last, prior, language: plan.language },
  };
}
