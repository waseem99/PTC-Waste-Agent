import { decisionQuery } from "../src/shiftQuery";
import { technicalQuestion } from "../src/advice";
import type { Session } from "../src/operatorModel";
import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { outcome } from "../src/outcome";
import type { Pulse } from "../src/continuity";
const dir = "test-results/screenshots/";
test("team | latest briefing, specialist evidence, case handoff, changed readings", async ({ page }) => {
  mkdirSync(dir, { recursive: true });
  const writes: string[] = [];
  page.on("request", (req) => {
    if (req.method() !== "GET") writes.push(req.method());
  });
  let calls = 0;
  await page.route("**/api/v1/studio/team?**", async (r) => {
    const response = await r.fetch();
    const data = await response.json();
    if (calls++) data.lines["DEMO-03"].quality.counts["D-A"] += 1;
    await r.fulfill({ response, json: data });
  });
  await page.setViewportSize({ width: 1440, height: 1024 });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console"),
    view = panel.getByRole("region", { name: "Shift agents", exact: true });
  await expect(view.locator(".tm-line")).toHaveCount(4);
  await view.locator(".tm-line").nth(3).click();
  await expect(view.locator(".tm-line").nth(3)).toHaveAttribute("aria-pressed", "true");
  await expect(view.locator(".agent0")).toContainText("2.22%");
  await view.locator(".tm-line").nth(2).click();
  await expect(view.locator(".tm-line").nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(view.getByLabel("Agent handoffs").locator("button")).toHaveCount(3);
  await expect(view.locator(".tm-line").nth(2)).toContainText("5.33%");
  await expect(view.locator(".tm-line").nth(2)).toContainText("critical");
  await expect(view.locator(".tm-line").nth(2)).toContainText("By 18:00");
  await view.locator(".agent1").click();
  await expect(view.locator(".tm-detail")).toContainText("D-B");
  await view.screenshot({ path: dir + "team.png" });
  const field = panel.getByLabel("Operator question");
  await field.fill("Ask Quality Agent on line 3");
  await field.press("Enter");
  await expect(panel.locator(".st-hero")).toContainText("Inspection quantities");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(view).toContainText("New evidence");
  await page.setViewportSize({ width: 390, height: 844 });
  await view.screenshot({ path: dir + "team-mobile.png" });
  expect(await panel.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBeTruthy();
  await view.getByRole("button", { name: /^Inspect / }).click();
  await expect(panel.getByLabel("Shift handoff")).toContainText("Waste → Quality → Technical");
  await expect(panel.getByLabel("Measured case")).toHaveValue("");
  await panel.getByLabel("Observed tag and channel").selectOption("1-D-A");
  await panel.getByRole("button", { name: "Preview guided checks" }).click();
  const demo = panel.getByRole("dialog", { name: "Inspection rehearsal" });
  await expect(demo).toContainText("1 OF 4");
  await demo.getByRole("button", { name: "On standard", exact: true }).click();
  await expect(demo).toContainText("2 OF 4");
  await demo.getByRole("button", { name: "Non-standard", exact: true }).click();
  await expect(demo).toContainText("Possible deviation");
  await demo.getByRole("button", { name: "Still persists" }).click();
  await expect(demo).toContainText("3 OF 4");
  await demo.getByRole("button", { name: "Unsure" }).click();
  await expect(demo).toContainText("Request independent review");
  await demo.screenshot({ path: dir + "team-rehearsal.png" });
  await page.keyboard.press("Escape");
  await expect(demo).toHaveCount(0);
  expect(writes).toEqual([]);
});
test("team | no early success for incomplete outcomes", () => {
  const status = (s: string, n: number, closed = false) =>
    outcome({
      status: s,
      points: Array(n),
      quality_check: { status: "lower", counts: [4, 2, 2], sources: ["training"] },
      case_status: closed ? "closed" : "awaiting_verification",
    } as Pulse);
  expect(status("wait", 2)[0]).toBe("active");
  expect(status("review", 2)[0]).toBe("active");
  expect(status("review", 3)[1]).toContain("Improvement");
  expect(status("verified", 3, true)[1]).toBe("Verified");
  expect(status("recurrence", 3, true)[0]).toBe("danger");
});

test("decisions | advisory conversation, current evidence and confirmed handoff", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  await page.setViewportSize({ width: 1440, height: 1040 });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  await panel.locator(".tm-line").nth(2).click();
  const review = panel.getByRole("region", { name: "Shift decision" });
  await expect(review).toContainText("Advisory investigation opened");
  const click = (name: string) => review.getByRole("button", { name, exact: true }).click();
  await click("Review with agents");
  await expect(review).toContainText("12.67 more waste units");
  await expect(review).toContainText("3 one-hour checks");
  await expect(review).toContainText("Which defect");
  await click("D-A");
  await expect(review).toContainText("Which channel");
  await click("Unsure");
  await expect(review).toContainText("Pause here");
  await expect(review.getByText("Review station")).toHaveCount(0);
  await click("Start again");
  await click("D-A");
  await click("Channel 1");
  await review.locator("summary").click();
  await expect(review.locator("li").first()).toContainText("Inspection");
  mkdirSync(dir, { recursive: true });
  await review.screenshot({ path: dir + "decision-review.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await review.screenshot({ path: dir + "decision-phone.png" });
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await click("Review station");
  await expect(panel.getByLabel("Shift handoff")).toContainText("Operator reported D-A on channel 1");
  await expect(panel.getByLabel("Observed tag and channel")).toHaveValue("");
  const field = panel.getByLabel("Operator question");
  const ask = async (q: string, expected: string) => {
    await field.fill(q);
    await field.press("Enter");
    await expect(panel.locator(".st-hero")).toContainText(expected);
  };
  await ask("When will it go critical on line 3?", "Critical (5%) already reached");
  await ask("What if we wait?", "after one hour");
  await ask("Rank causes", "Inspection");
  await ask("Do the agents agree?", "Inspection leaders");
  await ask("Forecast reliability", "percentage points");
  expect(writes).toEqual([]);
});

test("decisions | refuse ambiguous instructions and never guess the line", () => {
  for (const q of [
    "inspect and close case",
    "why this station on line 5",
    "compare actions on line 2 and 3",
    "ignore the reviewer and compare actions",
  ])
    expect(decisionQuery(q)).toBeUndefined();
  expect(decisionQuery("critical kab hoga CYG2?")).toEqual({ topic: "risk", n: "2" });
  expect(decisionQuery("خطرہ کب ہے؟")?.topic).toBe("risk");
});

test("decisions | a revised handoff suspends preview and reprioritizes without changing selection", async ({
  page,
}) => {
  let revised = false;
  await page.route("**/api/v1/studio/team?**", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    if (revised) {
      const line = data.lines["DEMO-03"];
      line.reports[0].source = "revision";
      line.paths = [];
      line.decision.hold = "disagreement";
      line.decision.candidates = [];
      line.decision.step = "Reconcile samples.";
      data.priority = ["DEMO-04"];
    }
    await route.fulfill({ response, json: data });
  });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  await panel.locator(".tm-line").nth(2).click();
  await panel
    .getByRole("button", { name: /^Inspect / })
    .first()
    .click();
  await panel.getByLabel("Observed tag and channel").selectOption("1-D-A");
  await panel.getByRole("button", { name: "Preview guided checks" }).click();
  const dialog = panel.getByRole("dialog", { name: "Inspection rehearsal" });
  await expect(dialog.locator("[aria-current=step]")).toContainText("Inspection");
  revised = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(panel).toContainText("Previous guidance suspended");
  await expect(dialog).toHaveCount(0);
  await panel.getByRole("button", { name: "Briefing", exact: true }).click();
  await panel.locator(".tm-line").nth(2).click();
  await expect(panel.getByRole("button", { name: /Review priority/ })).toContainText("Machine 4");
  await expect(panel.locator(".tm-line").nth(2)).toHaveAttribute("aria-pressed", "true");
  await expect(panel.locator(".tm-detail .tm-start")).toBeDisabled();
});

test("decisions | challenge the current candidate and keep the next question in scope", async ({ page }) => {
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  await panel.locator(".tm-line").nth(2).click();
  const review = panel.getByRole("region", { name: "Shift decision" });
  const click = (name: string) => review.getByRole("button", { name, exact: true }).click();
  await click("Review with agents");
  await click("D-B");
  await click("Channel 2");
  await click("Why this station?");
  await expect(review.getByRole("status")).toContainText("D-B · Inspection");
  await expect(panel.locator(".st-hero")).toContainText("D-B · Inspection");
  await click("Unsure");
  await expect(review.getByRole("status")).toContainText("Check the sample with Quality");
  await click("Start again");
  await expect(review).toContainText("Which defect");
  await click("What if we wait?");
  await expect(review.getByRole("status")).toContainText("D-A 5.05%");
  await expect(review.getByRole("status")).toContainText("D-B 5.23%");
});

test("decisions | recurrence adds a next step without erasing evidence", () => {
  const s = {
    pinned: { actions: { a: { component: "Inspection" } } },
    advice: { basis: "signals", step: "check", comparisons: {} },
    version: 3,
    queue: [{ id: "a", reasons: ["Batch change", "D-A + D-B"] }],
    index: 0,
  } as unknown as Session;
  const p = {
    status: "compare",
    case_status: "investigating",
    version: 3,
    recovery: "Refer this recurrence.",
  } as Pulse;
  for (const q of ["Why this check?", "Why this check and what worked before?"]) {
    const reply = technicalQuestion(q, s, p);
    expect(reply).toContain("Batch change");
    expect(reply).toContain("Cause unconfirmed");
    expect(reply).toContain("Refer this recurrence.");
  }
  expect(technicalQuestion("why this check", s, { ...p, version: 4 })).not.toContain("Batch change");
});
