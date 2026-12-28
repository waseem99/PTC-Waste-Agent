import type { Equipment } from "./main";

// Resolve operator shorthand by equipment suffix, never by display order.
export function phrasing(question: string, items: Equipment[]) {
  let q = question
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b(last|past|latest) (hour|day)\b/g, "$1 1 $2")
    .replace(/\b(?:sab\s*se|sb se) (?:zyada|ziada|zayada)\b/g, "highest")
    .replace(/\bsab\s*se (?:kam|kum)\b/g, "lowest")
    .replace(/\b(kis|konsi|kaunsi|kon si) (machine|line|maker)\b/g, "which machine")
    .replace(/\b(?:kitni (?:dair|der) band (?:rahi|thi)|band kitni (?:der|dair) rahi)\b/g, "downtime")
    .replace(/\bkitni (?:baar|bar) (?:band hui|ruki)\b/g, "stops")
    .replace(/\b(?:aur|or dono)\b/g, "and")
    .replace(/\b(?:mila kar|milakar|dono ka|donon ka)\b/g, "combined")
    .replace(/\b(?:kitna|kitni|kitne|batao|batain|ka|ki|ke|hai|hain|tha|thi|par|pe|hua|hui)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/\b(?:zyada|ziada|zayada|kam|kum)\b/i.test(question) && !/rate|percent|%|units/.test(q))
    q = q.replace(/\bwaste\b/, "waste units");
  const alias = (n: string) => {
    const matches = items.filter((m) => Number(m.code.match(/\d+$/)?.[0]) === Number(n));
    return matches.length === 1 ? matches[0].code.toLowerCase() : "unmatched" + n;
  };
  q = q.replace(
    /\b(?:machines?|lines?|makers?|m)\s*#?(\d+)\b((?:\s*(?:,\s*(?:and\s+)?|and\s+|&\s*|vs\.?\s+|plus\s+)#?\d+\b(?!\s*(?:%|percent|hours?|minutes?|units?|days?|pp)|\.\d|[:-]))*)/g,
    (_, first, rest) => alias(first) + rest.replace(/\d+/g, alias),
  );
  return q.replace(/\b([a-z]+)[ -]+(\d+)\b/g, (all, prefix, n) =>
    items.some((m) => m.name.toLowerCase() === prefix + n) ? prefix + n : all,
  );
}
