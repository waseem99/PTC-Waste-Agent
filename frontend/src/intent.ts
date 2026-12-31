// Local nearest-neighbour intent model. Neither classifier supplies facts or commands.
const examples = {
  rank: [
    "which machine has the highest waste rate",
    "compare machines",
    "rank the fleet",
    "worst performer",
    "biggest losses",
    "lowest waste across equipment",
    "which line is doing best",
    "compare all",
  ],
  tags: [
    "what is contributing to this",
    "top defects",
    "why is waste high",
    "breakdown by tag",
    "pareto",
    "root cause",
    "what drove the losses",
    "rejection categories",
    "what is driving it",
    "main contributor",
    "why",
  ],
  limits: [
    "which hours exceeded target",
    "when did it breach",
    "violations",
    "above limit",
    "how many breaches",
    "why is overall below target",
    "threshold",
    "show affected hours",
  ],
  reliability: [
    "mtbf",
    "breakdowns",
    "unplanned stops",
    "downtime",
    "how long was it down",
    "uptime",
    "reliability",
    "failure events",
    "how many times did it stop",
  ],
  quality: [
    "inspection compliance",
    "quality observations",
    "quarter hour samples",
    "sampling",
    "visual inspection",
    "15 minute records",
    "vi compliance",
  ],
  cases: ["open investigations", "case queue", "how many cases", "assigned investigations", "pending review"],
  guidance: [
    "what should I do next",
    "help me investigate",
    "technical guidance",
    "troubleshoot",
    "approved procedure",
    "explain the case",
    "next steps",
    "action library",
  ],
  forecast: ["forecast", "what if", "predict future waste", "projection", "next week", "outlook"],
  report: [
    "waste rate",
    "production volume",
    "summary",
    "how many units were rejected",
    "output",
    "how much was wasted",
    "performance",
    "what happened",
    "total waste",
    "how much waste was there",
    "how is this machine doing",
  ],
};
export type Intent = keyof typeof examples;
const labels = Object.keys(examples) as Intent[];
function features(text: string) {
  const set = new Set<string>();
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (
      /^(is|a|i|do|to|and|was|it|the|that|how|what|of|this|please|show|me|for|its|on|can|you|in|my|about|which|are|were|many|did)$/.test(
        word,
      )
    )
      continue;
    set.add(word);
    const s = "^" + word + "$";
    for (let i = 0; i < s.length - 2; i++) set.add(s.slice(i, i + 3));
  }
  return [...set];
}
const samples = labels.flatMap((intent) => examples[intent].map((q) => ({ intent, keys: features(q) })));
function classify(question: string) {
  const words = features(question);
  let confidence = 0,
    intent: Intent | undefined;
  for (const s of samples) {
    const score = s.keys.filter((k) => words.includes(k)).length / Math.sqrt(words.length * s.keys.length);
    if (score > confidence) {
      confidence = score;
      intent = s.intent;
    }
  }
  return confidence >= 0.38 ? intent : undefined;
}
type Session = { prompt: (q: string, options: object) => Promise<string>; destroy: () => void };
export type LocalModel = {
  availability: () => Promise<string>;
  create: (options: object) => Promise<Session>;
};
const model = () => (window as Window & { LanguageModel?: LocalModel }).LanguageModel;
export async function available() {
  try {
    return (await model()?.availability()) === "available";
  } catch {
    return false;
  }
}
// A model can suggest a read tool only. Strict grammar also rejects duplicate keys.
export function validatedRead(raw: unknown, question: string): Intent | undefined {
  if (typeof raw !== "string" || raw.length > 100) return;
  const match = raw.match(/^\s*\{\s*"intent"\s*:\s*"([a-z]+)"\s*\}\s*$/);
  if (!match || !labels.includes(match[1] as Intent)) return;
  const intent = match[1] as Intent;
  const known = classify(question);
  if (known && known !== intent) return;
  if (
    !known &&
    !(intent === "report" && /\b(summari[sz]e|results|performance|overview|waste|output)\b/i.test(question))
  )
    return;
  return intent;
}
// Providers only classify text. They receive no facts, identifiers from the case store or command tools.
export async function suggestRead(
  q: string,
  provider: LocalModel,
  timeoutMs = 8000,
): Promise<Intent | undefined> {
  if (!q || q.length > 350 || !Number.isFinite(timeoutMs) || timeoutMs <= 0) return;
  const controller = new AbortController(),
    signal = controller.signal;
  const request = async () => {
    let session: Session | undefined;
    try {
      if ((await provider.availability()) !== "available" || signal.aborted) return;
      session = await provider.create({
        signal,
        initialPrompts: [
          {
            role: "system",
            content:
              "Choose one read intent for a waste dashboard question. Return only a JSON object with intent. Use unknown for unrelated requests. Examples: " +
              JSON.stringify(examples),
          },
        ],
      });
      if (signal.aborted) return;
      return validatedRead(
        await session.prompt(q, {
          signal,
          responseConstraint: {
            type: "object",
            properties: { intent: { type: "string", enum: [...labels, "unknown"] } },
            required: ["intent"],
            additionalProperties: false,
          },
        }),
        q,
      );
    } finally {
      try {
        session?.destroy();
      } catch {
        /* best-effort cleanup */
      }
    }
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(
          () => {
            controller.abort();
            resolve(undefined);
          },
          Math.min(timeoutMs, 8000),
        );
      }),
    ]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}
export async function plan(
  q: string,
  previous: Intent | undefined,
  optIn: boolean,
): Promise<{ intent?: Intent; engine: string }> {
  const local = (intent?: Intent) => ({ intent, engine: "Local classifier" });
  // Specific follow-ups take precedence over similarity scores.
  if (/\b(technical guidance|troubleshoot|next steps|procedure|what should i do)\b/.test(q))
    return local("guidance");
  if (/\b(compare|rank|fleet|highest|lowest|worst|best|all machines|most waste)\b/.test(q))
    return local("rank");
  if (/\b(breach\w*|thresholds?|limits?|targets?|exceeded)\b/.test(q)) return local("limits");
  if (/\b(mtbf|downtime|uptime|stops?|stoppages?)\b/.test(q)) return local("reliability");
  if (/\b(contribut\w*|defects?|tags?|pareto|drivers?|caus\w*)\b/.test(q)) return local("tags");
  if (
    /\b(what about|how about|same for|and)\b/.test(q) &&
    !features(q.replace(/what about|how about|same for/g, "")).length
  )
    return local(previous === "rank" ? "report" : previous);
  if (optIn) {
    const provider = model();
    const result = provider && (await suggestRead(q, provider));
    if (result) return { intent: result, engine: "On-device model" };
  }
  return local(classify(q));
}
