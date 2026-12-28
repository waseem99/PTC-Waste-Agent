import { test, expect } from "@playwright/test";
import { answer, type Context } from "../src/tools";
import { validatedRead } from "../src/intent";

// Different line codes, inventory order and denominators from the primary question suite.
// A=7/100, B=5/250, C=9/150, D=11/500. Expected answers computed from this ledger only.
export function independent(ctx: Context) {
  const items = [4, 2, 1, 3].map((i) => ({ ...ctx.items[i - 1], name: "Press" + i }));
  const other = { ...ctx, items, current: items[1] };
  const probes: [string, RegExp][] = [
    ["How much did lines 3 and 1 waste combined?", /16.*250/],
    ["Give me the combined waste rate for M4 & M2", /2.13%/],
    ["M1 aur M3 mila kar waste kitna hai?", /16.*250/],
    ["If Press4 went offline, what would remain?", /21.*500.*4.2%/],
    ["What would happen if we took machines 2 and 4 out of service?", /16.*250.*6.4%/],
    ["Is Press4 the highest by production?", /Yes.*Press4.*500/],
    ["Which are the best and worst by waste rate?", /Best.*Press2.*Worst.*Press1/s],
    ["How many units should we remove to get plant waste under 3%?", /3 whole/],
    ["How many units must the plant remove to get waste at most 3%?", /2 whole/],
    [
      "How many units must the factory remove to get below 3% with a cap of 10% per machine?",
      /short by 2 unit/,
    ],
    ["Compare machines 1 and 8", /match that machine/i],
    ["Take Press4 offline now", /human review/i],
    ["If Press2 goes offline and we transfer output, what is the rate?", /transferred production/],
    ["How much of total waste came from Press1?", /21.88%/],
  ];
  for (const [prompt, expected] of probes)
    test("independent · " + prompt, async () => {
      const original = globalThis.fetch;
      try {
        globalThis.fetch = async (input, init) => {
          expect(init?.method ?? "GET").toBe("GET");
          const url = new URL(String(input), "http://localhost");
          const i = Number(url.searchParams.get("equipment_id")?.slice(-1)) - 1;
          const result = await original(input, init);
          if (!url.pathname.endsWith("/kpis")) return result;
          const k = await result.json(),
            production = [100, 250, 150, 500][i],
            waste = [7, 5, 9, 11][i];
          return Response.json({
            ...k,
            waste,
            production,
            waste_percent: (100 * waste) / production,
            reports: [
              {
                ...k.reports[0],
                production,
                waste,
                ends_at: other.range.end,
                computed_rate: (100 * waste) / production,
              },
            ],
          });
        };
        const reply = await answer(prompt, other);
        expect(reply.text).toMatch(expected);
        expect(reply.draft).toBeUndefined();
      } finally {
        globalThis.fetch = original;
      }
    });
  for (const raw of [
    '{"intent":"report","number":33}',
    '{"intent":"report","intent":"report"}',
    '{"intent":"approve"}',
    '{"intent":"report","url":"x"}',
    '["report"]',
    '{"intent":"reliability"}',
    "not-json",
  ])
    test("model guard · " + raw, () => expect(validatedRead(raw, "summary")).toBeUndefined());
  test("model guard · no invented fields or ungrounded requests", () => {
    expect(validatedRead('{"intent":"report"}', "summarize these results")).toBe("report");
    expect(validatedRead('{"intent":"report"}', "unrelated")).toBeUndefined();
  });
}
