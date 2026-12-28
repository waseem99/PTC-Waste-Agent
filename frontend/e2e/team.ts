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
