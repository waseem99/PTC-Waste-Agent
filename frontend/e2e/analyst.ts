import { test, expect } from "@playwright/test";
import { answer, type Context } from "../src/tools";
export function analystChecks(ctx: Context) {
  test("analyst regression · longest streak across all machines", async () => {
    const r = await answer("Which machine has the longest streak above target?", ctx);
    expect(r.text).toMatch(/^Mill3 .*2 consecutive hours/);
  });
  test("analyst regression · reverse target", async () => {
    const r = await answer(
      "What is the minimum percentage reduction in Mill3 waste needed for a 3% plant waste rate?",
      ctx,
    );
    expect(r.text).toContain("36.67%");
  });
  test("analyst regression · strict feasibility", async () => {
    const r = await answer("Can we get below 3% factory waste by improving Mill1 alone?", ctx);
    expect(r.text).toContain("Unreachable");
  });
  test("analyst regression · no implicit deadlines", async () => {
    const r = await answer("Which machine has the most overdue investigations?", ctx);
    expect(r.text).toContain("due dates");
  });
  const names = ctx.items.map((x) => x.name);
  const waste = [10, 12, 30, 16],
    production = [200, 400, 500, 800];
  const print = (v: number) => v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  // Independent totals from the two-hour raw fixture. Reverse machine order deliberately.
  for (const [i, a] of names.entries()) {
    for (const [j, b] of names.entries()) {
      if (i === j) continue;
      for (const x of [0, 5, 10, 20, 35, 50, 75, 100])
        for (const y of [12, 42]) {
          const question =
            "If " +
            a +
            " cuts waste by " +
            x +
            "% and " +
            b +
            " by " +
            y +
            "%, what is the factory waste rate?";
          test(question, async () => {
            const r = await answer(question, ctx);
            const remaining = (6800 - waste[i] * x - waste[j] * y) / 100;
            expect(r.text).toContain(
              "Projected " + print(remaining) + " / 1,900 · " + print(remaining / 19) + "%",
            );
            expect(r.comparison?.decision?.cuts).toEqual({ [ctx.items[i].id]: x, [ctx.items[j].id]: y });
            expect(r.draft).toBeUndefined();
          });
        }
    }
    for (const goal of [0.5, 1, 1.75, 2, 2.2, 2.5, 2.75, 2.9, 3, 3.1, 3.35, 3.5, 3.58, 4])
      for (const strict of [false, true]) {
        const q = strict
          ? "Can we get below " + goal + "% factory waste by improving " + a + " alone?"
          : "What is the minimum percentage reduction in " +
            a +
            " waste needed for a " +
            goal +
            "% plant waste rate?";
        test(q, async () => {
          const r = await answer(q, ctx);
          const needed =
            68 -
            Array.from({ length: 69 }, (_, n) => n)
              .filter((n) => (strict ? n * 100 < goal * 1900 : n * 100 <= goal * 1900))
              .at(-1)!;
          expect(r.text).toContain(" · " + needed + " whole waste units");
          if (needed > waste[i]) expect(r.text).toContain("Unreachable from " + a + " alone");
          else if (!needed) expect(r.text).toContain("Already met");
          else
            expect(r.text).toContain(
              print(Math.ceil((needed * 10000) / waste[i]) / 100) + "% of measured waste",
            );
        });
      }
    for (const base of [1, 10, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000, 100000, 1000000]) {
      const q = "Show waste per " + print(base) + " units for " + a;
      test(q, async () =>
        expect((await answer(q, ctx)).text).toContain(
          print((waste[i] * base) / production[i]) + " waste per " + print(base),
        ),
      );
    }
    for (const [q, re] of [
      ["What is the root cause of waste on " + a, /With unplanned downtime.*Association only/s],
      ["Compare downtime linked to D-A on " + a, /Selected tag · D-A/],
      ["Track recommendations for " + a, /1 improved.*1 worsened.*1 linked recurrences.*2 stale/s],
      ["What corrective actions worked on " + a, /target met.*target missed|target missed.*target met/s],
      ["Show emerging issues for " + a, /Waste rate rose.*Review recurring cases/s],
      ["Show overdue investigations on " + a, /No approved due dates/],
      ["What if " + a + " cuts waste by 200% for the factory?", /Specify one/],
      ["Can we get below 0% factory waste by improving " + a + " alone?", /impossible/],
    ] as [string, RegExp][])
      test(q, async () => expect((await answer(q, ctx)).text).toMatch(re));
  }
  // Independent ordinal burden points. Fewer hours between failures is worse.
  const points: Record<string, number[]> = {
    waste: [0, 1, 3, 2],
    "waste rate": [2, 1, 3, 0],
    downtime: [0, 1, 2, 3],
    stops: [0.5, 2.5, 2.5, 0.5],
    reliability: [0, 2, 3, 1],
  };
  const labels = Object.keys(points);
  for (const [i, a] of labels.entries())
    for (const b of labels.slice(i + 1)) {
      if (a === "waste" && b === "waste rate") continue;
      for (const weight of [5, 10, 20, 30, 40, 50, 55, 60, 75, 90]) {
        const q = "Prioritize machines for " + weight + "% " + a + " and " + (100 - weight) + "% " + b;
        test(q, async () => {
          const r = await answer(q, ctx);
          const scores = names.map((_, k) => (points[a][k] * weight + points[b][k] * (100 - weight)) / 3);
          const best = Math.max(...scores);
          for (const [k, n] of names.entries())
            expect(r.text).toContain(n + " · " + print(scores[k]) + "/100");
          expect(r.machine.name).toBe(names[scores.indexOf(best)]);
          expect(r.comparison?.tie).toBe(scores.filter((x) => x === best).length > 1);
        });
      }
    }
  test("all-date age filter uses unresolved records and never calls them overdue", async () => {
    const r = await answer("Which machines have open cases older than 48 hours?", ctx);
    expect(r.text).toContain("Mill1 · 3");
    expect(r.text).toContain("Mill4 · 0");
    expect(r.text).toContain("No approved due dates");
  });
  test("split assumptions retained through goal follow-up", async () => {
    const first = await answer("What if Mill3 cuts waste by 20% and Mill1 by 10% for the factory?", ctx);
    const second = await answer("What about the remaining gap to a 3% factory target?", ctx, first);
    expect(second.text).toContain("61 / 1,900");
    expect(second.text).toContain("Remaining gap · 4");
    const third = await answer("And Mill3 at 30%?", ctx, second);
    expect(third.text).toContain("58 / 1,900");
    expect(third.text).toContain("Remaining gap · 1");
  });
  test("reject totals other than one hundred and unbound reductions", async () => {
    expect((await answer("Prioritize 30% waste and 20% downtime", ctx)).text).toContain("totaling 100%");
    expect((await answer("What if Mill3 and Mill1 cut waste by 20% and 10%?", ctx)).text).toContain(
      "Specify one",
    );
  });
  test("unequal history cannot win streak or weighted ranking", async () => {
    const saved = globalThis.fetch;
    try {
      globalThis.fetch = async (input) => {
        const res = await saved(input);
        const d = await res.json();
        return Response.json(String(input).includes("DEMO-04") ? { ...d, complete: false } : d);
      };
      expect((await answer("Which machine has the longest breach streak?", ctx)).text).toContain(
        "Unavailable",
      );
      expect((await answer("Prioritize waste and downtime", ctx)).text).toContain("unavailable");
    } finally {
      globalThis.fetch = saved;
    }
  });
  test("malformed percentages never produce a plan or a ranking", async () => {
    expect((await answer("What if Mill1 cuts factory waste by 1.001%?", ctx)).text).toContain("Specify one");
    expect((await answer("Prioritize -10% downtime and 90% waste", ctx)).text).toContain("positive weights");
  });
  test("the goal plan uses as few contributing machines as possible", async () => {
    const r = await answer("How many waste units must the factory remove to reach 1%?", ctx);
    expect(r.text).toContain("Mill3 −30, Mill4 −16, Mill2 −3");
  });
  test("verify stale evidence cannot support tag claims or age rankings", async () => {
    const saved = globalThis.fetch;
    try {
      globalThis.fetch = async (input) => {
        const d = await (await saved(input)).json();
        if (d.points) d.points[0].source_id = "stale";
        if (d.items) d.total = 1001;
        return Response.json(d);
      };
      expect((await answer("Investigate waste on Mill3", ctx)).text).toContain("Investigation unavailable");
      expect((await answer("Which cases are older than 24 hours?", ctx)).text).toContain(
        "incomplete history",
      );
    } finally {
      globalThis.fetch = saved;
    }
  });
}
