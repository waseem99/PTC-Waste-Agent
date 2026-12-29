import { request } from "./auth";
import type { Equipment } from "./main";
import { date, fmt } from "./presentation";
import { phrasing } from "./phrasing";

export type Focus = "tags" | "stops" | "quality" | "history" | "trend" | "auto";
export type Tool = Exclude<Focus, "auto"> | "coverage";
export type Story = "rise" | "recover" | "repeat" | "gap";
export type Replay = { tick: number; story: Story };
export type Language = "en" | "ur" | "roman";
type Block = { waste: number; production: number; rate: number };
type Hour = {
  time: string;
  source: string;
  report: string;
  waste: number;
  production: number;
  quality: boolean;
  observations: Record<string, number> | null;
  tags: Record<string, number> | null;
  above: boolean;
  stops: number | null;
};
export type Shift = {
  console?: {
    line: {
      state: string;
      start: string | null;
      end: string;
      finish: string | null;
      rate: number | null;
      production: number | null;
      waste: number | null;
      exchange: { agent: string; to: string; text: string }[] | null;
    };
    estimate: number | null;
    failures: number | null;
    mtbf: number | string | null;
  };
  equipment: string;
  end: string;
  simulated: boolean;
  current: Block | null;
  previous: Block | null;
  hours: (Hour | null)[];
  sources: string[];
  engine: string;
  model_available: boolean;
  snapshot?: string;
  provider?: "local" | "azure" | null;
  baseline?: Tool;
  order: Tool[];
  gaps: string[];
  signals: {
    incomplete: boolean;
    rising: boolean;
    coincident: boolean;
    quality_signal: boolean;
    recurring: boolean;
  };
  checks: {
    stops: number | null;
    overlap: number | null;
    co_tags: number | null;
    high: number | null;
    quality: number;
    leaders: string[];
    tags: Record<string, number>;
    unknown: string[];
    paths: { tag: string; count: number; channel: string }[];
  };
  library: {
    available: boolean;
    checks: number;
    duplicates: string[][];
    unmapped: string[];
    conflicts: string[];
  };
  memory: {
    open: number;
    recurrence: number;
    edition: number;
    pending: {
      case_id: string | null;
      status: string;
      phase?: string;
      recurring: boolean;
      owner?: string;
      tag?: string;
      at?: string;
      edition?: number;
      excluded?: number;
    }[];
    scores: {
      action: string;
      tag: string;
      channel: string;
      sku: string;
      edition: number;
      reviewed: number;
      recurring: number;
      retained: number;
      score: number | null;
    }[];
  };
};
const H = 3600000;
export const labels: Record<Tool, string> = {
  coverage: "Resolve evidence gaps",
  trend: "Compare shift rates",
  stops: "Check unplanned stops",
  tags: "Inspect leading tags",
  quality: "Cross-check inspections",
  history: "Review outstanding work",
};
export const stamp = (p: Shift, n: number) => date(new Date(Date.parse(p.end) - n * H).toISOString());
function check(ok: unknown) {
  if (!ok) throw Error("The evidence did not reconcile. Refresh before deciding.");
}
const natural = (x: number) => Number.isSafeInteger(x) && x >= 0;
export function validate(p: Shift, eq: string, end: string, replay?: Replay) {
  const to = replay ? Date.UTC(2020, 1, 1, 16 + replay.tick) : Date.parse(end);
  check(p.equipment === eq && p.simulated === !!replay && Date.parse(p.end) === to && p.hours.length === 16);
  check(
    p.order.length > 0 &&
      new Set(p.order).size === p.order.length &&
      p.order.every((k) => Object.hasOwn(labels, k)),
  );
  check(p.signals.incomplete === !!p.gaps.length && (!p.gaps.length || p.order[0] === "coverage"));
  const ids = new Set<string>();
  p.hours.forEach((r, i) => {
    if (!r) return;
    check(
      Date.parse(r.time) === to - (16 - i) * H &&
        r.source &&
        r.report &&
        !ids.has(r.report) &&
        natural(r.production) &&
        r.production &&
        natural(r.waste) &&
        r.waste <= r.production,
    );
    check(r.quality === (r.observations !== null));
    check(
      (r.stops === null || natural(r.stops)) &&
        Object.values(r.tags ?? {}).every(natural) &&
        Object.values(r.observations ?? {}).every(natural),
    );
    ids.add(r.report);
  });
  for (const [i, block] of [p.previous, p.current].entries()) {
    const hours = p.hours.slice(i * 8, i * 8 + 8);
    check(!!block === hours.every(Boolean));
    if (!block) continue;
    const total = (key: "waste" | "production") => hours.reduce((n, r) => n + r![key], 0);
    check(
      total("production") === block.production &&
        total("waste") === block.waste &&
        Math.abs(block.rate - (100 * block.waste) / block.production) <= 0.0000501,
    );
  }
  const c = p.checks;
  check(
    !p.simulated ||
      (!p.memory.pending.length && !p.memory.open && !p.memory.scores.length && !p.memory.recurrence),
  );
  check(c.quality === p.hours.slice(8).filter((h) => h?.quality).length);
  const recent = p.hours.slice(8);
  const tags = new Map<string, number>();
  if (recent.every((h) => h && h.tags))
    for (const h of recent) {
      for (const [k, n] of Object.entries(h!.tags!)) tags.set(k, (tags.get(k) ?? 0) + n);
    }
  check(
    Object.keys(c.tags).length === tags.size &&
      Object.entries(c.tags).every(([k, n]) => natural(n) && n === tags.get(k)),
  );
  const state = recent.every((h) => h && h.stops !== null);
  if (state) {
    const counts = recent.map((h) => h!.stops!);
    const sum = counts.reduce((a, b) => a + b, 0);
    const joins = counts.filter((n, i) => n > 0 && counts[i - 1] > 0).length;
    check(c.stops !== null && natural(c.stops) && c.stops <= sum && c.stops >= sum - joins);
  } else check(c.stops === null);
  check(
    natural(p.memory.open) &&
      natural(p.memory.recurrence) &&
      p.memory.pending.length === Math.min(20, p.memory.open),
  );
  const expectedGaps = [
    !p.current && "current",
    !p.previous && "previous",
    c.quality !== 8 && "quality",
    !state && "states",
    !c.leaders.length && p.current?.waste !== 0 && "tags",
    c.leaders.some((t) => !c.paths.some((path) => path.tag === t && path.count > 0)) && "mapping",
  ].filter(Boolean);
  check(expectedGaps.join("|") === p.gaps.join("|"));
  check(
    Object.keys(c.tags)
      .filter((t) => c.tags[t] > 0 && c.tags[t] === Math.max(...Object.values(c.tags)))
      .sort()
      .join("|") === c.leaders.join("|"),
  );
  const a = p.previous,
    b = p.current;
  check(p.signals.rising === !!(a && b && b.waste * a.production > a.waste * b.production));
  if (a && b) {
    const high = p.hours.slice(8).filter((r) => r && r.waste * a.production > a.waste * r.production);
    check(high.length === c.high && p.hours.slice(8).every((h) => h?.above === high.includes(h)));
    check(c.overlap === (state ? high.filter((r) => r!.stops! > 0).length : null));
    check(
      c.co_tags ===
        (c.quality === 8 && c.leaders.length
          ? high.filter((r) =>
              c.leaders.some((k) => (r!.tags?.[k] ?? 0) > 0 && (r!.observations?.[k] ?? 0) > 0),
            ).length
          : null),
    );
  } else check(c.high === null && c.overlap === null && c.co_tags === null);
  check(
    p.signals.coincident === !!c.overlap &&
      p.signals.quality_signal === !!c.co_tags &&
      p.signals.recurring === !!p.memory.recurrence,
  );
  const tools: Tool[] = [];
  if (p.gaps.length) tools.push("coverage");
  if (p.memory.open || p.memory.recurrence) tools.push("history");
  if (c.leaders.length) tools.push("tags");
  if (a && b) tools.push("trend");
  if (state) tools.push("stops");
  if (c.quality === 8) tools.push("quality");
  check(tools.length === p.order.length && tools.every((k) => p.order.includes(k)));
  for (const r of p.memory.scores)
    check(
      natural(r.reviewed) &&
        natural(r.recurring) &&
        natural(r.retained) &&
        r.retained + r.recurring === r.reviewed &&
        (r.reviewed < 3
          ? r.score === null
          : r.score !== null && Math.abs(r.score - (100 * r.retained) / r.reviewed) <= 0.005001),
    );
  return p;
}
export async function readShift(
  eq: string,
  end: string,
  role: string,
  focus: Focus = "auto",
  replay?: Replay,
  model = false,
  hints: string[] = [],
) {
  const args = { equipment_id: eq, end, role, focus, ...replay };
  const p = model
    ? await request<Shift>("/demo/studio/shift", { ...args, model, hints })
    : await request<Shift>(
        "/studio/shift?" + new URLSearchParams(Object.entries(args).map(([k, v]) => [k, String(v)])),
      );
  return validate(p, eq, end, replay);
}
export type Inquiry = { machine: Equipment; focus: Focus; language: Language; ambiguity?: boolean };
const num: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  aik: 1,
  do: 2,
  teen: 3,
  chaar: 4,
  ایک: 1,
  دو: 2,
  تین: 3,
  چار: 4,
};
export function normalizeSpeech(raw: string) {
  return raw
    .toLowerCase()
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632))
    .replace(/مشین|لائن/gu, "machine")
    .replace(
      /\b(?:mashine|machine|maker|mash een|line) (one|two|three|four|aik|do|teen|chaar|ایک|دو|تین|چار)(?=\s|$|[?.؟])/gu,
      (_, n) => "machine " + num[n],
    )
    .replace(/\bem tee bee eff\b/g, "mtbf")
    .replace(/\bdown time\b/g, "downtime")
    .replace(/\bpareto chart\b/g, "pareto")
    .replace(/[۔؟?.!]+$/u, "")
    .trim();
}
export function inquiry(
  raw: string,
  items: Equipment[],
  current: Equipment,
  follow = false,
): Inquiry | undefined {
  const input = normalizeSpeech(raw);
  if (
    /\b(?:close|modify|ignore|override|apply|run command|approve|assign|control|reset|today|live|yesterday|bypass|delete|set|stop machine|machine band|do not|never|password|secret|fix|submit|start case|shut|repair)\b|منظور|بند کرو|ختم کرو|آج|ابھی/.test(
      input,
    )
  )
    return;
  const language: Language = /[\u0600-\u06ff]/.test(input)
    ? "ur"
    : /\b(batao|dikhao|karo|kya|kyun|kitna|masla|hisaab|pichli|pichhli|agla|hai|wajah|jaiza|hui|kitne|kitni|btao|karen)\b/.test(
          input,
        )
      ? "roman"
      : "en";
  let q = phrasing(input, items);
  const named = items.filter((m) =>
    [m.code, m.id, m.name].some((s) => s && (" " + q + " ").includes(" " + s.toLowerCase() + " ")),
  );
  for (const m of named)
    for (const key of [m.code, m.id, m.name]) if (key) q = q.replaceAll(key.toLowerCase(), " ");
  const ambiguous = named.length > 1 || /\bunmatched\d+/.test(q);
  q = q
    .replace(/\bunmatched\d+/g, " ")
    .replace(
      /\b(?:please|for|on|of|the|this|my|and|show me|batao|btao|dikhao|karo|karen|ka|ki|ke|mujhe|do)\b/g,
      " ",
    )
    .replace(/(?:^|\s)(?:کی|کا|کے|پر|اور|دکھائیں|دکھاؤ|بتاؤ|بتائیں|کریں)(?=\s|$)/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const machine = named[0] || current;
  const turn = (focus: Focus): Inquiry => ({ machine, focus, language, ambiguity: ambiguous });
  if (
    /^(?:(?:run|start|build|prepare|show|give me|open) )?(?:(?:autonomous |automatic )?investigation plan|investigate automatically|shift (?:review|brief|briefing|summary|report|overview|plan)|supervisor|supervisor review|shift supervisor|shift jaiza|jaiza|tahqeeq|masla kya|masla|شفٹ (?:رپورٹ|جائزہ|خلاصہ)|تحقیق|مسئلہ کیا ہے|جائزہ)$/.test(
      q,
    )
  )
    return turn("auto");
  if (
    /^(?:(?:show|prepare|open) )?(?:handover|shift handover|shift handoff|outstanding work|pending cases|recurring issues|action effectiveness|handover summary|kya pending|شفٹ ہینڈ اوور|زیر التوا کیس|باقی کام)$/.test(
      q,
    )
  )
    return turn("history");
  if (
    /^(?:compare shifts|shift comparison|previous shift|pichh?li shift|pichh?li shift waste|shift waste|shift waste kitna|پچھلی شفٹ|شفٹ ضیاع|شفٹ ویسٹ|شفٹ موازنہ|دو شفٹوں کا موازنہ)$/.test(
      q,
    )
  )
    return turn("trend");
  if (/^(?:shift stop(?:s|s kitne)?|shift downtime|shift band kitni dair|شفٹ اسٹاپس|شفٹ ڈاؤن ٹائم)$/.test(q))
    return turn("stops");
  if (/^(?:shift defects|shift tags|shift rejects|شفٹ نقائص|شفٹ ریجیکشن)$/.test(q)) return turn("tags");
  if (/^(?:shift quality|shift inspections|شفٹ کوالٹی|شفٹ معائنہ)$/.test(q)) return turn("quality");
  if (follow) {
    if (
      /^(?:why|why this|next check|why this priority|what next|agla sawal|اگلا سوال|کیوں)$/.test(q) ||
      (!q && named.length)
    )
      return turn("auto");
    if (/^(?:stops|downtime|اسٹاپس)$/.test(q)) return turn("stops");
    if (/^(?:tags|defects|نقائص)$/.test(q)) return turn("tags");
    if (/^(?:quality|inspection|کوالٹی)$/.test(q)) return turn("quality");
  }
}
export function explanation(p: Shift, k: Tool) {
  const c = p.checks,
    m = p.memory;
  switch (k) {
    case "coverage":
      return "Missing evidence · " + p.gaps.join(", ") + ". Reconcile the sources before inferring a cause.";
    case "history":
      return (
        m.open +
        " open cases and " +
        m.recurrence +
        " linked recurrences across all dates. " +
        (m.open ? "Review existing work to avoid a duplicate investigation." : "") +
        (m.scores.length
          ? " Reviewed outcomes · " +
            m.scores
              .slice(0, 3)
              .map(
                (s) =>
                  s.action +
                  " / " +
                  s.tag +
                  " / " +
                  s.channel +
                  " / " +
                  s.sku +
                  " rev " +
                  s.edition +
                  " · " +
                  s.retained +
                  "/" +
                  s.reviewed +
                  " without recurrence (" +
                  (s.score === null ? "small sample" : fmt(s.score, true)) +
                  ")",
              )
              .join(", ")
          : " No reviewed improvements on file.")
      );
    case "tags":
      return c.leaders.length
        ? "Top tags · " +
            c.leaders.map((t) => t + " × " + c.tags[t]).join(", ") +
            ". Counts may overlap. Confirm the physical observation."
        : "No leading tag established.";
    case "stops":
      if (c.stops === null) return "Unplanned stops are unknown.";
      if (c.high === null) return "Unplanned stops · " + fmt(c.stops) + ". Overlap comparison unavailable.";
      return (
        "Unplanned stops · " +
        fmt(c.stops) +
        ". " +
        fmt(c.overlap) +
        " of " +
        fmt(c.high) +
        " elevated hours also contained a stop. Timing alone cannot prove a cause."
      );
    case "quality":
      return (
        c.quality +
        "/8 hours with inspection coverage. " +
        (c.co_tags === null
          ? "Overlap unknown."
          : c.co_tags + " elevated hours also had a matching inspection tag.")
      );
    case "trend":
      return p.previous && p.current
        ? "Previous " +
            fmt(p.previous.rate, true) +
            " → current " +
            fmt(p.current.rate, true) +
            ". Rates use total waste divided by production."
        : "Comparison withheld.";
  }
}
export function brief(p: Shift, lang: Language = "en", focus: Focus = "auto") {
  const c = p.checks,
    k = focus === "auto" ? p.order[0] : focus;
  const rates = fmt(p.previous?.rate, true) + " → " + fmt(p.current?.rate, true);
  if (lang === "ur")
    return (
      "آٹھ گھنٹے · " +
      rates +
      "۔ " +
      (p.gaps.length && k !== "history"
        ? "ریکارڈ نامکمل ہے۔ پہلے دستیاب معلومات کی تصدیق کریں۔"
        : {
            history: "کھلے کیس " + p.memory.open + " ہیں۔ پہلے ان کا جائزہ لیں۔",
            quality: "معائنے اور ضیاع کے ریکارڈ ملائیں۔",
            tags: "اہم نقائص " + c.leaders.join("، ") + "۔ نمونے کی تصدیق کریں۔",
            stops: "غیر منصوبہ بند اسٹاپ " + fmt(c.stops) + "۔ اوقات کا موازنہ کریں۔",
            trend: "دونوں شفٹوں کی پیداوار کا موازنہ کریں۔",
            coverage: "ریکارڈ چیک کریں۔",
          }[k])
    );
  if (lang === "roman")
    return (
      "8 ghantay · " +
      rates +
      ". " +
      (p.gaps.length && k !== "history"
        ? "Record mukammal nahi. Pehle data check karein."
        : {
            history: p.memory.open + " cases khulay hain. Pehle handover dekhein.",
            quality: "Quality aur waste ka record milayein.",
            tags: "Top tags " + c.leaders.join(", ") + ". Sample check karein.",
            stops: "Unplanned stops " + fmt(c.stops) + ". Waqt check karein.",
            trend: "Dono shifts ki production milayein.",
            coverage: "Record check karein.",
          }[k])
    );
  return (
    "8-hour comparison · " +
    rates +
    ". " +
    explanation(p, k) +
    (k === p.order[0] && p.order[1] && !p.gaps.length
      ? " Next, " + labels[p.order[1]].toLowerCase() + "."
      : "") +
    (p.gaps.length && k !== "coverage" ? " " + explanation(p, "coverage") : "")
  );
}
export function alternatives(p: Shift, cut: number) {
  if (!p.current || !p.previous || p.gaps.length || !Number.isFinite(cut) || cut < 0 || cut > 100) return;
  const b = p.current,
    a = p.previous;
  const continued = Math.min(
    b.production,
    b.waste + Math.max(0, b.waste - (b.production * a.waste) / a.production),
  );
  const scenario = b.waste * (1 - cut / 100);
  return { steady: b.waste, continued, scenario, difference: continued - scenario };
}
