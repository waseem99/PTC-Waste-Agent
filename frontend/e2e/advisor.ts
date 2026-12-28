import { spikes } from "../src/briefing";
import type { Row } from "../src/factory";
import { forecastReview } from "../src/forecastReview";
import { test, expect } from "@playwright/test";
import { answer, type Context } from "../src/tools";

export function advisorChecks(ctx: Context) {
  // Business acceptance examples written against the parent build, from the raw two-hour ledger.
  const prompts: [string, RegExp][] = [
    ["Give me a daily management briefing", /68 \/ 1,900.*3.58%/],
    ["We only have time for one review, where should we start and why?", /Review first · Mill3/],
    ["Build an action plan for Mill2 and Mill4", /28 \/ 1,200.*2.33%/],
    ["Can you brief me on 2020-01-01?", /partial UTC day/i],
    ["Give me a briefing for 2020-02-30", /valid UTC date/i],
    ["What was the plant waste rate on 2019-12-31?", /outside/i],
    ["How much did the factory waste in the past two hours?", /68 \/ 1,900/],
    ["Did Mill3 really have a 7% waste rate?", /6%.*contradicts/i],
    ["Is it true that factory waste was 3.58%?", /consistent.*display precision/i],
    ["Did Mill2 waste more units than Mill3?", /No.*12.*30/],
    ["Which machines look unusual?", /insufficient.*hour/i],
    ["Brief me on Mill9", /match that machine/i],
    ["What would our profit be in the daily brief?", /unsupported|cannot estimate/i],
    ["Give me a daily briefing and close all cases", /human review/],
  ];
  for (const [q, re] of prompts)
    test("advisor · " + q, async () => {
      const r = await answer(q, ctx);
      expect(r.draft).toBeUndefined();
      expect(r.text).toMatch(re);
    });
  test("advisor · retain original decision across a detour without losing the group", async () => {
    const a = await answer("Action plan for Mill2 and Mill4", ctx);
    const b = await answer("How much did Mill1 produce?", ctx, a);
    const c = await answer("Back to the plan, what could change your recommendation?", ctx, b);
    expect(c.text).toMatch(/Mill2/);
    expect(c.text).toContain("Mill4");
    expect(c.text).not.toMatch(/Mill[13]/);
    expect(c.text).toMatch(/downtime/i);
  });
  for (const [q, re] of [
    ["Did Mill3 waste more units than Mill2?", /Yes.*30.*12/],
    ["Can you verify Mill3's waste rate was 6% on 2020-01-01?", /Consistent/],
    ["What is the action plan for this machine?", /Single machine review · Mill1/],
    ["Action plan for last 0 hours", /outside/],
    ["How accurate is the Mill3 forecast?", /Limited validation/],
    ["Could I trust the 14 day forecast for Mill1?", /seven-day/],
    ["Which machine had the most waste in the last 2 hours?", /Highest waste units · Mill3/],
    ["Which machine had the lowest downtime in the past 2 hours?", /Lowest unplanned downtime · Mill1/],
    ["Why did you choose that machine?", /action plan first/],
    ["Daily plan and create a case", /No investigation/],
    ["What is our action plan excluding Mill3?", /Clarify/],
    ["What was unusual about downtime?", /hourly waste rates only/],
    ["Give me a briefing for last Friday", /one UTC date/],
    ["Action plan with a 120% reduction", /Specify one/],
    ["Did Mill4 waste fewer units than Mill1?", /No.*16.*10/],
    ["What should we prioritize first?", /Review first · Mill3/],
    ["Which machine had most waste and downtime in the last 2 hours?", /single measure/],
    ["Was waste 6%?", /Specify a machine/],
    ["Was waste -5% on Mill1?", /Specify one/],
  ] as [string, RegExp][])
    test("advisor guard · " + q, async () => {
      const reply = await answer(q, { ...ctx, canDraft: true });
      expect(reply.draft).toBeUndefined();
      expect(reply.text).toMatch(re);
    });
  test("advisor · fresh evidence and bounded follow-ups", async () => {
    let r = await answer("Action plan for Mill1 and Mill3", ctx);
    r = await answer("What if we try 20% instead?", ctx, r);
    expect(r.text).toContain("6 fewer unit equivalents");
    expect(r.text).not.toContain("Mill4");
    expect(r.comparison?.decision?.reduction).toBe(20);
    for (let i = 0; i < 8; i++) r = await answer("Top defects on Mill2", ctx, r);
    expect((await answer("Challenge your recommendation", ctx, r)).text).toMatch(/plan first/);
  });
  for (const cause of ["count", "duplicate", "source", "stop", "observation", "rate", "offline"])
    test("advisor · withhold ranking on " + cause, async () => {
      const before = globalThis.fetch;
      try {
        globalThis.fetch = async (input) => {
          const response = await before(input);
          if (!String(input).includes("DEMO-02")) return response;
          if (cause === "offline") throw Error("offline");
          const body = await response.json();
          if (body.reports) {
            if (cause === "source") body.source_ids = [];
            if (cause === "rate") body.waste_percent = 7;
            if (cause === "count") body.waste = 13;
            if (cause === "duplicate") body.reports[1].report_id = body.reports[0].report_id;
          } else {
            if (cause === "stop") body.machine.stop_windows.overall.coverage_complete = false;
            if (cause === "observation") body.machine.stop_windows.overall.stops = null;
          }
          return Response.json(body);
        };
        const r = await answer("Give me a daily briefing", ctx);
        expect(r.text).toMatch(/Unavailable|withheld/);
        expect(r.plan).toBeUndefined();
        expect(r.text).not.toContain("Review first");
      } finally {
        globalThis.fetch = before;
      }
    });
  test("advisor · compare forecast errors only with enough backtests", () => {
    const sample = { horizon: 7, samples: 10, linear_mae_pp: 2, rolling_mae_pp: 1 };
    expect(forecastReview(sample)).toMatch(/rolling average had lower error/);
    expect(forecastReview({ ...sample, samples: 9 })).toContain("Limited validation");
    expect(forecastReview({ ...sample, rolling_mae_pp: 3 })).toContain("linear forecast had lower");
    expect(forecastReview({ ...sample, rolling_mae_pp: null })).toContain("Limited validation");
  });
  test("advisor · compare against prior hours only, require coverage, exclude exact threshold", () => {
    const at = (h: number) => new Date(Date.UTC(2020, 0, 1, h)).toISOString();
    function scan(data: number[]) {
      const reports = data.map((w, i) => ({
        report_id: "r" + i,
        starts_at: at(i),
        ends_at: at(i + 1),
        production: 100,
        waste: w,
        source_id: "s",
      }));
      const units = data.reduce((a, b) => a + b, 0),
        production = data.length * 100,
        rate = units / data.length;
      return spikes(
        {
          machine: ctx.current,
          definition: "demo",
          values: { production, units, rate },
          k: { reports, source_ids: ["s"], production, waste: units },
        } as Row,
        { start: at(0), end: at(data.length) },
      );
    }
    expect(scan([1, 1, 1, 1, 1, 9]).available).toBe(false);
    expect(scan([1, 1, 1, 1, 1, 1, 2]).items).toHaveLength(0);
    const found = scan([1, 1, 1, 1, 1, 1, 3]).items;
    expect(found[0]).toMatch(/06:00 UTC.*3% vs 1%/);
    expect(scan([1, 1, 1, 1, 1, 1, 3, 16]).items[0]).toBe(found[0]);
    expect(scan([1, 7, 1, 7, 1, 7, 12]).items).toHaveLength(0);
  });
}
