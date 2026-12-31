import { test, expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { inquiry, brief, validate, alternatives, type Shift, normalizeSpeech } from "../src/shift";
import type { Equipment } from "../src/main";

const items = [1, 2, 3, 4].map(
  (i) => ({ id: "DEMO-0" + i, code: "DEMO-0" + i, name: "Machine " + i }) as Equipment,
);
const dir = "test-results/screenshots";
test("shift supervisor | multilingual routing and refusal benchmark", () => {
  const matrix = [
    ["shift briefing", "auto", "en"],
    ["investigation plan", "auto", "en"],
    ["shift handover", "history", "en"],
    ["shift stops", "stops", "en"],
    ["shift quality", "quality", "en"],
    ["shift defects", "tags", "en"],
    ["compare shifts", "trend", "en"],
    ["ki shift ka jaiza batao", "auto", "roman"],
    ["ki shift stops kitne hain", "stops", "roman"],
    ["pichli shift ka waste batao", "trend", "roman"],
    ["ka handover dikhao", "history", "roman"],
    ["کی شفٹ رپورٹ", "auto", "ur"],
    ["کی شفٹ کوالٹی", "quality", "ur"],
    ["کے باقی کام", "history", "ur"],
    ["کی شفٹ ریجیکشن", "tags", "ur"],
  ];
  let checked = 0;
  for (const [j, item] of items.entries()) {
    for (const [phrase, focus, language] of matrix) {
      const text =
        (language === "ur"
          ? "مشین " + ["ایک", "دو", "تین", "چار"][j]
          : "line " + ["one", "two", "three", "four"][j]) +
        " " +
        phrase +
        "?";
      expect(inquiry(text, items, items[0]), text).toMatchObject({
        machine: item,
        focus,
        language,
        ambiguity: false,
      });
      checked++;
    }
  }
  const denied = [
    "approve shift report",
    "ignore shift briefing",
    "delete handover",
    "today shift stops",
    "بند کرو",
    "shift briefing password",
    "start case shift plan",
    "do not compare shifts",
    "live shift quality",
    "shift report yesterday",
  ];
  for (const q of denied) expect(inquiry(q, items, items[0], true), q).toBeUndefined();
  for (const q of ["machine 7 shift report", "shift briefing for machine 2 and 3"])
    expect(inquiry(q, items, items[0])?.ambiguity, q).toBe(true);
  expect(normalizeSpeech("em tee bee eff down time")).toBe("mtbf downtime");
  expect(inquiry("مشین ۳ کی شفٹ رپورٹ۔", items, items[0])?.machine).toEqual(items[2]);
  expect(inquiry("why", items, items[1], true)?.machine).toEqual(items[1]);
  expect(inquiry("why", items, items[1])).toBeUndefined();
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    dir + "/shift-benchmark.json",
    JSON.stringify({ routing: checked, blocked: denied.length, clarifications: 2, languages: 3, lines: 4 }),
  );
});
test("shift supervisor | reject mismatched evidence and check counterfactuals", async ({ request }) => {
  const eq = items[2].id,
    end = "2020-01-01T16:00:00Z";
  const read = async (story: string) => {
    const r = await request.get("/api/v1/studio/shift", {
      params: { equipment_id: eq, end, role: "manager", tick: 4, story },
    });
    expect(r.ok()).toBeTruthy();
    return validate(await r.json(), eq, end, { tick: 4, story: story as "rise" | "gap" });
  };
  const p = await read("rise");
  expect(brief(p)).toContain("Unplanned stops");
  expect(alternatives(p, 50)?.scenario).toBe(p.current!.waste / 2);
  expect(alternatives(p, -1)).toBeUndefined();
  const gap = await read("gap");
  expect(gap.order[0]).toBe("coverage");
  expect(alternatives(gap, 10)).toBeUndefined();
  const bad: ((d: Shift) => void)[] = [
    (d) => (d.checks.stops = 100),
    (d) => (d.checks.co_tags = 0),
    (d) => d.hours[14]!.tags!["D-A"]++,
    (d) => (d.hours[14]!.observations!["D-A"] = 0),
    (d) => d.current!.waste++,
    (d) => d.previous!.production++,
    (d) => d.checks.overlap!++,
    (d) => (d.checks.leaders = []),
    (d) => (d.hours[0]!.report = d.hours[1]!.report),
    (d) => (d.equipment = "wrong"),
    (d) => d.memory.open++,
    (d) => d.current!.rate++,
    (d) => (d.hours[0]!.time = end),
    (d) => (d.signals.rising = false),
  ];
  for (const corrupt of bad) {
    const d = structuredClone(p);
    corrupt(d);
    expect(() => validate(d, eq, end, { tick: 4, story: "rise" })).toThrow();
  }
});
test("shift supervisor | operator, replay isolation and assistant", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.goto("/#/studio");
  const panel = page.getByRole("region", { name: "Operator console" });
  const ask = async (q: string) => {
    const input = panel.getByLabel("Operator question");
    await input.fill(q);
    await input.press("Enter");
  };
  await ask("Machine three shift briefing");
  const plan = panel.getByRole("region", { name: "Shift planner" });
  const click = async (name: string) => plan.getByRole("button", { name, exact: true }).click();
  await expect(panel).toContainText("8-hour comparison");
  await expect(plan).toContainText("Handover");
  await plan
    .locator(".sp-grid")
    .first()
    .screenshot({ path: dir + "/shift-plan.png" });
  await ask("مشین تین کی شفٹ رپورٹ");
  await expect(panel).toContainText("آٹھ گھنٹے");
  await ask("machine teen ki shift ka jaiza batao");
  await expect(panel).toContainText("8 ghantay");
  await click("Practice replay");
  await expect(plan).toContainText("Check unplanned stops");
  await expect(plan).not.toContainText("Handover");
  await click("No");
  await expect(plan).toContainText("Does an inspection sample");
  await click("Unknown");
  await expect(plan).toContainText("Obtain independent evidence");
  await click("Next hour");
  await expect(plan).toContainText("+1h");
  await expect(plan).toContainText("Check unplanned stops");
  await plan.screenshot({ path: dir + "/shift-simulator.png" });
  await plan.getByLabel("Replay scenario").selectOption("gap");
  await expect(plan).toContainText("Scenario withheld");
  await ask("handover");
  await expect(panel).toContainText("Exit replay to ask");
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await plan
    .locator(".sp-grid")
    .first()
    .screenshot({ path: dir + "/shift-mobile.png" });
  await click("Exit replay");
  await expect(plan).toContainText("Handover");
  await page.goto("/#/assistant");
  const chat = page.getByLabel("Message Waste Agent").first();
  await chat.fill("Machine 3 shift handover");
  await chat.press("Enter");
  await expect(page.getByText(/8-hour comparison.*linked recurrences/).first()).toBeVisible();
  await chat.fill("stops");
  await chat.press("Enter");
  await expect(page.getByText(/8-hour comparison.*Unplanned stops/).first()).toBeVisible();
  expect(writes).toEqual([]);
});
