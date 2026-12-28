export function decisionQuery(input: string) {
  const m = input
    .toLowerCase()
    .replace(/[?.!؟۔]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .match(/^(.*?)(?: (?:on |for )?(?:line|machine|cyg) ?([1-4]))?$/);
  if (!m) return;
  const q = m[1];
  const topic =
    /^(?:when (?:will|could|might) (?:we |it )?(?:go critical|breach(?: the threshold)?|reach (?:warning|critical))|what if we do nothing|how much more waste|shift risk|critical kab hoga|خطرہ کب ہے)$/.test(
      q,
    )
      ? "risk"
      : /^(?:compare (?:options|actions|scenarios)|what if we wait(?: an hour)?|what if we act now|act now or wait|abhi ya baad mein|اب یا بعد میں)$/.test(
            q,
          )
        ? "scenario"
        : /^(?:how (?:reliable|accurate) is (?:it|that|the forecast)|forecast reliability|can i trust (?:it|the forecast))$/.test(
              q,
            )
          ? "confidence"
          : /^(?:do (?:the )?agents agree|why (?:do they disagree|the disagreement)|compare (?:the )?evidence|what do the agents say)$/.test(
                q,
              )
            ? "evidence"
            : /^(?:why this station|rank (?:the )?(?:checks|causes|hypotheses)|what should i inspect|which station first|pehle kya check karun|پہلے کیا چیک کروں)$/.test(
                  q,
                )
              ? "lead"
              : "";
  return topic ? { topic, n: m[2] } : undefined;
}
