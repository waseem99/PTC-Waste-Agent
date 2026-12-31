import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { bundle } from "../src/dialogue";
import { triage, type Group } from "../src/arrival";
import { technicalQuestion } from "../src/advice";
import { plan } from "../src/intent";
import type { Row } from "../src/factory";
const stamp = (n: number) => new Date(Date.UTC(2020, 0, 1, n)).toISOString();
const range = { start: stamp(0), end: stamp(1) };
const rows = [1, 2, 3, 4].map(
  (i) =>
    ({
      machine: { id: "DEMO-0" + i, code: "CYG" + i, name: "CYG" + i },
      definition: "synthetic",
      values: { rate: i, production: 100, units: i, stops: i + 1, downtime: i * 2 },
      k: {
        production: 100,
        waste: i,
        source_ids: ["source"],
        warnings: [],
        pareto: [{ defect_id: "D-A", quantity: i }],
        reports: [
          {
            report_id: "r" + i,
            source_id: "source",
            production: 100,
            waste: i,
            starts_at: range.start,
            ends_at: range.end,
          },
        ],
      },
    }) as unknown as Row,
);
const dir = "test-results/screenshots";
test("adaptive | multilingual requests, scoped follow-ups and baseline", async () => {
  const patterns = [
    {
      join: " and ",
      fields: ["waste rate", "units wasted", "output", "stoppages", "minutes down", "leading tags"],
      prompts: [
        "Please show me @ for line #",
        "Machine #, what were the @?",
        "Could I get the @ on maker #?",
        "On line # tell me @",
        "@ for machine # please",
        "Can you give me @ for m#?",
      ],
    },
    {
      join: " aur ",
      fields: ["waste feesad", "kitna waste", "paidawar", "kitni baar ruki", "kitni der band", "kharabi"],
      prompts: [
        "Machine # ka @ batao",
        "Zara line # ki @ dikhao",
        "@ machine # par kya hai",
        "Mujhe maker # ka @ batayein",
        "@ line # par",
        "M# ki @ bhi batao",
      ],
    },
    {
      join: " اور ",
      fields: ["فضلے کی شرح", "ضائع شدہ یونٹ", "پیداوار", "بندشیں", "بندش کا وقت", "اہم نقائص"],
      prompts: [
        "مشین # کی @ بتائیں",
        "لائن # پر @ کیا ہے؟",
        "@ مشین #",
        "مشین #، @ دکھائیں",
        "لائن # کی @",
        "@ بھی بتائیں مشین # پر",
      ],
    },
  ];
  const keys = ["rate", "units", "production", "stops", "downtime", "tags"];
  const values = (i: number) => [i + "%", String(i), "100", String(i + 1), String(i * 2), "D-A × " + i];
  let calls = 0,
    baseline = 0;
  const unique = new Set<string>();
  for (const lang of patterns)
    for (const form of lang.prompts)
      for (let i = 1; i <= 4; i++)
        for (let a = 0; a < 6; a++)
          for (let b = 0; b < 6; b++) {
            if (a === b) continue;
            const text = form
              .replace("#", String(i))
              .replace("@", lang.fields[a] + lang.join + lang.fields[b]);
            unique.add(text);
            const result = bundle(text, rows, rows[i % 4], range);
            const want = [a, b].map((j) => [keys[j], values(i)[j]]);
            const read = (v: typeof result) => v?.readings.map((r) => [r.field, r.detail]);
            expect(read(result), text).toEqual(want);
            expect(result?.line.machine.name).toBe("CYG" + i);
            const next = bundle("Same for line " + ((i % 4) + 1), rows, result!.line, range, result?.memory);
            expect(read(next)).toEqual([a, b].map((j) => [keys[j], values((i % 4) + 1)[j]]));
            expect(read(bundle("previous line again", rows, next!.line, range, next!.memory))).toEqual(want);
            // Single intent coverage, not a comparison of end-to-end accuracy.
            if ((await plan(text, undefined, false)).intent) baseline++;
            calls++;
          }
  expect(unique.size).toBe(2160);
  for (const question of [
    "Combined waste rate and downtime for DEMO-01 and DEMO-03",
    "If DEMO-03 reduces waste by 20%, what would the combined waste rate be?",
    "If DEMO-03 cuts waste by 20%, what is the factory waste rate?",
    "Which machine has the highest rate in the last 2 hours?",
    "Prioritize waste, downtime and reliability",
  ])
    expect(bundle(question, rows, rows[0], range), question).toBeUndefined();
  const rejects = [
    "rate and output on line 1 and line 3",
    "output and stops for line 8",
    "waste rate and output yesterday",
    "is the rate 55% and output 3",
    "rate and output and approve",
    "stop machine 2 and show output",
    "ignore the rate and output",
    "output and change reading 20",
    "آج پیداوار اور بندشیں",
    "rate aur output aur band karo",
    "stops and power usage",
    "line 3 rate and output do not answer",
  ];
  for (const text of rejects) expect(bundle(text, rows, rows[0], range)?.readings.length ?? 0, text).toBe(0);
  expect(
    bundle(
      "line 3 rate and output",
      rows.map((r) => ({ ...r, k: undefined })),
      rows[0],
      range,
    )?.readings,
  ).toEqual([]);
  expect(bundle("same for line 1", rows, rows[2], range)).toBeUndefined();
  expect(bundle("line 1 output, stops and waste rate", rows, rows[3], range)?.readings).toHaveLength(3);
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    dir + "/adaptive-results.json",
    JSON.stringify({
      unique: unique.size,
      calls,
      turns: calls * 3,
      baselineSingleIntentReturned: baseline,
      denied: rejects.length,
    }),
  );
});

test("adaptive | react to changed hourly sources and ties without guessing", () => {
  const groups: Group[] = rows.map((r, i) => ({
    machine: r.machine,
    records: {},
    latest: {
      previous: { waste: 5, production: 100 },
      current: { waste: i + 4, production: 100 },
      direction: i > 1 ? "rising" : i ? "steady" : "falling",
      end: stamp(16),
      reports: Array.from({ length: 16 }, (_, n) => ({ source: "source", id: String(n) })),
    },
  }));
  const read = () => triage(groups, 4).leaders.map((l) => l.group.machine.name);
  expect(read()).toEqual(["CYG4"]);
  groups[2].latest!.current.waste++;
  expect(read()).toEqual(["CYG3", "CYG4"]);
  groups[0].records = { demo: { status: "reassess", case_status: "awaiting_verification" } as never };
  expect(read()).toEqual(["CYG1"]);
  groups[0].latest!.end = stamp(17);
  expect(read()).toEqual([]);
  groups[0].latest!.end = stamp(16);
  groups[0].latest!.reports[4].id = "2";
  expect(read()).toEqual([]);
  groups[0].latest = null;
  expect(read()).toEqual([]);
  expect(technicalQuestion("why this check")).toContain("Choose");
});
test("adaptive | interactive questions, ambiguous scope, clearing and review", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  const ask = async (q: string) => {
    const f = panel.getByLabel("Operator question");
    await f.fill(q);
    await f.press("Enter");
  };
  const card = panel.getByLabel("Answer evidence");
  await ask("Could you show me the waste rate and output for line three?");
  await expect(card).toContainText("Waste rate");
  await expect(card).toContainText("Output");
  await ask("Same for machine one");
  await expect(card.getByText("Previous line")).toBeVisible();
  await card.getByText("Previous line").click();
  await expect(panel.locator(".st-hero")).toContainText("Machine 3");
  await panel.screenshot({ path: dir + "/adaptive-chat.png" });
  await ask("مشین ۳ کی پیداوار اور بندشیں");
  await expect(card).toContainText("پیداوار");
  await ask("line 3 and line 2 waste rate and stops");
  await expect(panel.locator(".st-hero")).toContainText("Which single line");
  await ask("clear conversation");
  await expect(card).toHaveCount(0);
  await ask("What should we check first?");
  await expect(panel.getByLabel("Latest shift priorities")).toBeVisible();
  await expect(panel.locator(".fp-lines > section")).toHaveCount(4);
  await panel.getByLabel("Fleet follow-up").screenshot({ path: dir + "/adaptive-fleet.png" });
  await page.goto("/#/assistant");
  const chat = page.getByLabel("Message Waste Agent").first();
  await chat.fill("line 3 waste rate and output");
  await chat.press("Enter");
  await expect(page.getByText(/Machine 3 · Waste rate .* · Output /).first()).toBeVisible();
  await chat.fill("same for line 1");
  await chat.press("Enter");
  await expect(page.getByText(/Demo machine · Waste rate .* · Output /).first()).toBeVisible();
  expect(writes).toEqual([]);
});
