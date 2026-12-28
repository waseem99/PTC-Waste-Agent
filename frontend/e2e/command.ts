import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { requestTopic } from "../src/command";
import { outcome } from "../src/outcome";
import type { Pulse } from "../src/continuity";

const dir = "test-results/screenshots/";
test("command | unambiguous next steps and corrections only", () => {
  for (const q of ["ab kya karun", "Agla qadam?", "What should we do next?", "next step"]) {
    for (const n of [1, 2, 3, 4]) {
      expect(requestTopic("actually, CYG" + n + " " + q)?.n).toBe(String(n));
      expect(requestTopic(q.replace("?", "") + " for line " + n)?.topic).toBe("next");
    }
  }
  for (const q of [
    "next step on line 5",
    "line 3 what now on line 2",
    "action ka asar aur next step",
    "ignore review and approve",
    "why this line and close",
    "next step for line 2 or 3",
    "approve case",
    "nahi machine 12 ab kya karun",
    "change the speed",
  ])
    expect(requestTopic(q)).toBeUndefined();
  const closed = { case_status: "closed", status: "verified", points: Array(3) } as Pulse;
  expect(outcome(closed)[0]).toBe("active");
  expect(outcome({ ...closed, recurring: true })[0]).toBe("danger");
});

test("command | team handover and provisional observations remain read only", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  mkdirSync(dir, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  const field = panel.getByLabel("Operator question");
  const ask = async (q: string, text: string) => {
    await field.fill(q);
    await field.press("Enter");
    await expect(panel.locator(".st-hero")).toContainText(text);
  };
  await panel.locator(".tm-line").nth(2).click();
  await panel.getByRole("button", { name: "Focus mode" }).click();
  await panel.screenshot({ path: dir + "command-centre.png", animations: "disabled" });
  await ask("Line 3 pe ab kya karun?", "Machine 3");
  await ask("Sample par D-B hai", "Which channel");
  await ask("nahi D-A", "D-A · Which channel");
  await ask("ab kya karun?", "Which channel did you verify for D-A");
  await ask("Channel 1 hai", "Cause unconfirmed");
  const review = panel.getByLabel("Shift decision");
  await expect(review.locator("[aria-current=step]")).toContainText("Inspection");
  await review.screenshot({ path: dir + "command-route.png", animations: "disabled" });
  await ask("pata nahi", "Pause");
  await expect(review.getByText("Review station")).toHaveCount(0);
  await ask("Actually, line 4 what is pending?", "Machine 4");
  await expect(panel.locator(".tm-line").nth(3)).toHaveAttribute("aria-pressed", "true");
  await ask("Which machine first?", "Team handover");
  await ask("Why that one?", "Team handover");
  await expect(panel.locator(".tm-line").nth(3)).toHaveAttribute("aria-pressed", "true");
  const launch = panel.getByRole("button", { name: "Team handover", exact: true });
  await launch.click();
  const desk = panel.getByRole("dialog", { name: "Team handover" });
  await expect(desk.locator(".cc-lines section")).toHaveCount(4);
  await desk.getByRole("button", { name: "Mark all seen" }).click();
  await desk.screenshot({ path: dir + "command-handover.png", animations: "disabled" });
  await page.keyboard.press("Escape");
  await expect(desk).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await field.fill("shift ka khulasa");
  await field.press("Enter");
  await expect(desk).toContainText("0 unread");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  expect(await desk.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBeTruthy();
  await desk.screenshot({ path: dir + "command-mobile.png", animations: "disabled" });
  expect(writes).toEqual([]);
});

test("command | alert acknowledgement, recurrence and live refresh", async ({ page }) => {
  let active = true;
  await page.route("**/api/v1/studio/team?*", async (r) => {
    const response = await r.fetch(),
      data = await response.json();
    const w = data.command.lines["DEMO-04"];
    if (active) w.alerts.push({ kind: "overdue", key: "case-1", label: "Pending sample review" });
    await r.fulfill({ response, json: data });
  });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  await panel.locator(".tm-line").nth(2).click();
  await panel.getByRole("button", { name: "Team handover" }).click();
  const dialog = panel.getByRole("dialog", { name: "Team handover" });
  await dialog.getByRole("button", { name: "Mark all seen" }).click();
  const update = async () => {
    const done = page.waitForResponse((r) => r.url().includes("/studio/team?"));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    await done;
  };
  await update();
  await expect(dialog).toContainText("0 unread");
  active = false;
  await update();
  await expect(dialog).not.toContainText("Pending sample review");
  active = true;
  await update();
  await expect(dialog).toContainText("1 unread");
  await page.keyboard.press("Escape");
  await expect(panel.locator(".tm-line").nth(2)).toHaveAttribute("aria-pressed", "true");
});
