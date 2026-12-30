import { test, expect } from "@playwright/test";
import { answer, type Context, type Reply } from "../src/tools";

// Expectations from the two-hour raw counts, before implementing the new routes.
export function operatorChecks(ctx: Context) {
  const cases: [string[], RegExp][] = [
    [["How much waste was there across all four machines?"], /Combined.*68 waste.*1,900 produced/s],
    [["What was the waste rate across all 4 machines?"], /Combined.*3.58%/s],
    [["Compare Mill1 and Mill3", "How much waste across all lines?"], /Combined.*68 waste.*1,900 produced/s],
    [["Compare waste rates across all four machines"], /highest first.*Mill3/s],
    [["How much waste across all 3 machines?"], /count does not match/],
    [["How much waste came from machines 1 and 3 combined?"], /40.*700/],
    [["Machines 3 & 1 ka total waste kitna hai?"], /40.*700/],
    [["What if we take Mill3 offline?"], /38.*1,400.*2.71%/],
    [["What if we shut down Mill1 and Mill3?"], /28.*1,200.*2.33%/],
    [
      ["Which machine wasted the most units?", "What percentage of all our waste came from that machine?"],
      /Mill3.*44.12%/,
    ],
    [["Which machine had the most stops?", "Which of those had higher waste?"], /Mill3.*6%/],
    [["Did Mill3 produce the most?"], /No.*Mill4.*800/],
    [["Show me the best and worst machines by waste rate."], /Best.*Mill4.*Worst.*Mill3/s],
    [["What machine had the most waste units?", "Why did you recommend that one?"], /Mill3.*30.*44.12%/s],
    [
      ["Compare Mill1 vs Mill3 for waste units and downtime", "Remove Mill1 and add Mill4 instead"],
      /Mill3.*30.*Mill4.*40 min/s,
    ],
    [["How many waste units do we need to remove to get factory waste below 3%?"], /12 whole/],
    [
      [
        "How many waste units do we need to remove to get factory waste below 3%?",
        "What if 20% is the most any one machine can reduce?",
      ],
      /Minimum machines · 4/,
    ],
    [["If I have one technician for two machines, which two should I look at first?"], /Mill3.*Mill4/s],
    [
      ["Do we have enough data to prove that downtime caused the waste on Mill3?"],
      /cannot establish.*With minus without.*alternative/is,
    ],
    [["Sab se zyada waste kis machine par hai?"], /Mill3.*30/],
    [["What if machine 9 goes offline?"], /match that machine/],
    [
      [
        "How many waste units do we need to remove to get factory waste below 3%?",
        "What if we can reduce at most 20% per machine on only three machines?",
      ],
      /short by 1 unit/,
    ],
    [
      ["How many units should the plant remove to get below 3% with a cap of 20% per machine on 2 machines?"],
      /short by 3 unit/,
    ],
    [["Take Mill2 offline"], /human review/],
  ];
  for (const [questions, pattern] of cases)
    test("operator · " + questions.join(" then "), async () => {
      let r: Reply | undefined;
      for (const q of questions) {
        r = await answer(q, ctx, r);
        expect(r.draft).toBeUndefined();
      }
      expect(r!.text).toMatch(pattern);
      if (questions.at(-1)?.includes("of those")) expect(r!.text).not.toMatch(/Mill[14]/);
    });
}
