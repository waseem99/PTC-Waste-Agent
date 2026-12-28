import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
const dir = "test-results/screenshots/";
test("shift lab | replay branches, recover delayed data and never save cases", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/#/studio");
  const panel = page.getByRole("region", { name: "Operator console" });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  await panel.locator(".tm-line").nth(2).click();
  await button("Focus mode").click();
  await expect(panel.locator(".sl-nav")).toContainText("Investigating");
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: dir + "operator-focus.png" });
  await button("Shift lab").click();
  const dialog = panel.getByRole("dialog", { name: "Operator tools" });
  const click = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  const at = async (hour: number) => click("Hour " + hour);
  await at(3);
  await expect(dialog).toContainText("Investigating");
  await click("Conflicting defects");
  await at(4);
  await expect(dialog).toContainText("Resolve disagreement");
  await click("Failed response");
  await at(8);
  await expect(dialog).toContainText("Escalation needed");
  await dialog.getByLabel("Response after hour 4").selectOption("effective");
  await at(6);
  await expect(dialog).toContainText("Independent review");
  await click("Delayed report");
  await at(5);
  await expect(dialog).toContainText("Waiting for data");
  await click("Next hour");
  await expect(dialog).toContainText("Delayed report reconciled");
  await click("Recurring defect");
  await at(7);
  await expect(dialog).toContainText("Repeat detected");
  await dialog.screenshot({ path: dir + "shift-replay.png" });
  await click("Successful response");
  await dialog.getByLabel("Playback speed").selectOption("1");
  await click("Play");
  await expect(dialog).toContainText("12:00 UTC");
  await click("Pause");
  await click("Restart shift");
  await expect(dialog).toContainText("11:00 UTC");
  await page.setViewportSize({ width: 390, height: 844 });
  await at(6);
  await expect(dialog).toContainText("Independent review");
  expect(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
  await dialog.screenshot({ path: dir + "shift-phone.png" });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button("Exit focus mode")).toBeVisible();
  await expect(panel.locator(".tm-line").nth(2)).toHaveAttribute("aria-pressed", "true");
  expect(writes).toEqual([]);
});
test("shift lab | line-scoped history and import monitor", async ({ page }) => {
  await page.goto("/#/studio");
  const panel = page.getByRole("region", { name: "Operator console" });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  const field = panel.getByLabel("Operator question");
  await field.fill("Shift risk for line 3");
  await field.press("Enter");
  await expect(panel.locator(".st-hero")).toContainText("Critical");
  await button("Session history").click();
  const dialog = panel.getByRole("dialog", { name: "Operator tools" });
  await expect(dialog).toContainText("Shift risk for line 3");
  await dialog.getByLabel("Tool machine").selectOption("DEMO-04");
  await expect(dialog).toContainText("No questions recorded");
  await dialog.getByRole("button", { name: "Prior cases" }).click();
  await expect(dialog).toContainText("Ranked by verified improvements");
  await dialog.getByRole("button", { name: "Imports" }).click();
  await expect(dialog.locator(".sl-feeds article")).toHaveCount(3);
  await dialog.screenshot({ path: dir + "shift-imports.png" });
  await dialog.getByRole("button", { name: "Close operator tools" }).click();
  await page.getByLabel("Demo persona").selectOption("operator");
  await expect(button("Shift lab")).toBeVisible();
  await expect(button("Imports")).toHaveCount(0);
});

test("shift lab | separates historical editions and flags recurring actions", async ({ page }) => {
  await page.route("**/api/v1/studio?*", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const action = {
      action: "A",
      component: "Intake",
      hypothesis: "Check sample",
      verified: 1,
      failed: 0,
      repeated: 0,
      pending: 1,
      flag: false,
      examples: [],
    };
    const group = {
      edition: 1,
      tag: "D-A",
      channel: "1",
      sku: "A",
      current: true,
      leaders: ["A"],
      review: true,
      actions: [action, { ...action, action: "B", verified: 0, repeated: 1, flag: true }],
    };
    await route.fulfill({
      response,
      json: {
        ...data,
        learning: [
          group,
          { ...group, edition: 0, tag: "D-B", current: false, leaders: [], review: false, actions: [action] },
        ],
      },
    });
  });
  await page.goto("/#/studio");
  await page.getByRole("button", { name: "Prior cases", exact: true }).click();
  const view = page.getByRole("region", { name: "Outcome learning" });
  await expect(view).toContainText("Best supported · A");
  await view.getByText("B · Intake").click();
  await expect(view.getByText(/Refer for review/)).toBeVisible();
  await view.getByLabel("Prior defect").selectOption("D-B");
  await expect(view).toContainText("Historical edition only");
  await expect(view).not.toContainText("Best supported");
});
