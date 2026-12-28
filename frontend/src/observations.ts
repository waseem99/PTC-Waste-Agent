import { normalizeSpeech } from "./shift";
import { consult, message, type Pulse, type AdviceTurn } from "./continuity";
import type { Session } from "./operatorModel";
import { explain } from "./advice";

// These labels, never the input text, may be passed to the optional planner.
export function focusHints(input: string) {
  const q = normalizeSpeech(input);
  const hints: [string, RegExp][] = [
    ["missing", /missing|gaps?|incomplete|نامکمل|ghayab/],
    ["repeat", /repeat|again|recurr|dobara|phir|دوبارہ/],
    ["downtime", /stopp?|down ?time|ruki|رکی|بندش/],
    ["quality", /quality|sample|کوالٹی|نمونہ/],
    ["inspection", /inspect|checklist|معائنہ/],
    ["losses", /loss|waste|tags?|reject|نقص|ضیاع/],
    ["trend", /higher|rising|worse|trend|increase|barh|اضافہ/],
    ["next", /next|first|agla|اگلا/],
  ];
  return hints
    .filter(([, pattern]) => pattern.test(q))
    .slice(0, 6)
    .map(([key]) => key);
}

export function observation(input: string, s?: Session, p?: Pulse): AdviceTurn | undefined {
  const q = normalizeSpeech(input).replace(/\s+/g, " ").trim();
  const ur = /[\u0600-\u06ff]/.test(q);
  const roman = /\b(?:hai|thi|sahi|nahi|naya|meri|mujhe|ya|lagta)\b/.test(q);
  const unclear = {
    uncertain: true,
    text: ur
      ? "ایک تصدیق شدہ ریڈنگ یا واقعہ بتائیں۔ مسودہ محفوظ نہیں ہوا۔"
      : roman
        ? "Aik tasdeeq shuda reading ya event batayein. Koi tabdeeli nahi hui."
        : "Which single observation is confirmed? Give one reading or event with its reference. No change made.",
  };
  if (
    q.length > 250 ||
    /\b(?:ignore|delete|bypass|control|approve|override|close|start|assign|reset|submit|operate|fix|disable)\b|منظور|بند کرو/.test(
      q,
    )
  )
    return;
  if (
    /^(?:what would change your mind|why are you asking|why ask that|what evidence would help|what do you still need|what should i check now|ab kya karun|اگلا سوال)$/.test(
      q,
    )
  ) {
    if (!s || !p || s.version !== p.version || !s.pinned)
      return { text: "Select a current measured investigation first." };
    return { text: explain(s, p) };
  }
  if (
    /^(?:i am not sure|i am unsure|i cannot tell|not sure|i can't tell|i don't know|pata nahi|maloom nahi|معلوم نہیں)$/.test(
      q,
    )
  )
    return {
      uncertain: true,
      text: !p
        ? "Select an investigation."
        : p.status === "review"
          ? "Pause the review. Request another observation or refer the uncertainty."
          : message(p),
    };
  if (!/reading|sample index|ریڈنگ|واقعہ|event|restart|batch change|duplicate signal/.test(q)) return;
  if (
    /\b(no|never|not|maybe|guess|unsure|probably|might|around|about|nahi|shayad|or|either)\b|نہیں|شاید|تقریباً|یا |[?؟]/.test(
      q,
    ) ||
    /[?؟]/.test(input) ||
    (q.match(/\d+/g)?.length ?? 0) > 1
  )
    return unclear;
  const reading = q.match(
    /^(?:(?:sorry|correction|actually|i checked again|i double checked|on checking again)[ ,]+)?(?:(?:the|my|actual|new|correct|latest|confirmed|meri|sahi|nayi|اصل|درست|میری) )*(?:sample index|(?:sample )?reading|ریڈنگ)(?: is| was| came back as| came to| shows| should be| reads|:)? (\d{1,3})(?: hai| thi| ہے| تھی| this time| now| on the sample)?$/,
  );
  if (reading) return consult((ur ? "ریڈنگ " : roman ? "sahi reading " : "reading ") + reading[1], s, p);
  const event = q.match(
    /^(?:actually |sorry,? |on checking again,? )?(?:there was|we had|i saw|i noticed|it was|the event was|the event is) (?:a |an )?(restart|batch change|duplicate signal)$/,
  );
  if (event) return consult("event was " + event[1], s, p);
  if (/reading|ریڈنگ/.test(q) && /\d/.test(q)) return unclear;
}
