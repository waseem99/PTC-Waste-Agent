import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
test("continuous | case retention, quality comparisons and decisions", async ({ page }) => {
  await page.goto("/#/studio");
  const home = page.getByRole("region", { name: "Agent home" });
  const entry = page.getByRole("button", { name: "Agent home", exact: true });
  const tools = page.getByRole("button", { name: "All tools", exact: true });
  await expect(entry.or(tools)).toBeVisible();
  if (await entry.isVisible()) await entry.click();
  await tools.click();
  const b = (name: string) => home.getByRole("button", { name, exact: true });
  const ask = async (q: string) => {
    await home.getByLabel("Ask an agent").fill(q);
    await b("Send to agent").click();
  };
  const reply = home.locator(".ah-dialog p");
  mkdirSync("test-results/screenshots", { recursive: true });
  const snap = (id: string) => page.screenshot({ path: "test-results/screenshots/pr120-" + id + ".png" });
  await expect(home.getByLabel("Shift targets")).toContainText("1.33%");
  await snap("home");
  await b("Actions").click();
  const select = home.getByLabel("Review case");
  const opt = select.locator("option").filter({ hasText: "T13:00" });
  const id = (await opt.innerText()).slice(0, 7);
  await select.selectOption({ label: await opt.innerText() });
  await b("Home").click();
  await ask("Did the action work?");
  await expect(reply).toContainText(id, { timeout: 2500 });
  await ask("Did the action at 00:00 work?");
  await expect(reply).toContainText("Choose a case");
  await ask("Has the quality defect rate increased?");
  await expect(reply).toContainText(/previous hour/i);
  await expect(reply).toContainText(/rolling/i);
  await expect(reply).toContainText(/unchanged|fell|rose/);
  await b("Actions").click();
  expect((await select.inputValue()).endsWith(id)).toBeTruthy();

  await b("Repair").click();
  const checks = home.getByLabel("Standard check", { exact: true });
  await expect(checks).toContainText(id);
  await b("Non-standard").click();
  await b("Adjustment required").click();
  await b("Completed").click();
  await expect(checks).toContainText("Awaiting evidence");
  await home.getByLabel("Case heat map", { exact: true }).scrollIntoViewIfNeeded();
  await snap("repair");
  await page.reload();
  await expect(tools.or(entry)).toBeVisible();
  if (await entry.isVisible()) await entry.click();
  await tools.click();
  await b("Repair").click();
  await expect(checks).toContainText("Awaiting evidence");
  await expect(checks).toContainText(id);
  await b("Restart question").click();
  await b("Unable to verify").click();
  await expect(checks).toContainText("Escalate");
  await b("Report").click();
  await expect(home.getByLabel("Machine state timeline")).toContainText("Running");
  await b("Home").click();
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await snap("mobile");
});

import { indicators, training, trendText, type Tracked } from "../src/coordination";
import { focusOn, chooseTopic, measured } from "../src/partnership";
import type { Line } from "../src/Team";
import type { Row } from "../src/factory";

test("continuous | stable, rising and incomplete inspections", () => {
  const clock = (i: number) => new Date(i * 900000).toISOString();
  function check(n: number, skip = false) {
    const intervals = Array.from({ length: 12 }, (_, i) => ({
      start: clock(skip && i === 2 ? 1 : i),
      defects: { A: i < 8 ? 3 : n },
    }));
    const counts = { A: 24 + 4 * n };
    const l = { start: clock(0), end: clock(12), quality: { counts } } as unknown as Line;
    const r = {
      quality: { quality: { observations: 12, defect_quantities: counts, intervals }, machine: {} },
    } as unknown as Row;
    return indicators(l, r, training);
  }
  expect(trendText(check(3))).toContain("unchanged");
  expect(trendText(check(6))).toContain("rose by 1.00 pp");
  expect(trendText(check(0))).toContain("fell by 1.00 pp");
  expect(check(6).trend?.rolling).toBeCloseTo(4 / 3);
  expect(check(6, true).trend).toBeUndefined();
  expect(check(6, true).quality).toBeNull();
});
test("continuous | distinct priority and case, ambiguous references, invalid recovery", () => {
  const tasks = [
    { id: "late", late: true },
    { id: "open", stage: "open" },
  ] as Tracked[];
  expect(focusOn(tasks, "open").active?.id).toBe("open");
  expect(focusOn(tasks, "open").alert?.id).toBe("late");
  expect(focusOn(tasks, "gone").active).toBeUndefined();
  expect(focusOn([tasks[1], { ...tasks[1], id: "other" }], "").ambiguous).toBe(true);
  expect(chooseTopic("what changed", "quality")).toBe("quality");
  expect(chooseTopic("what changed", "follow")).toBe("follow");
  expect(
    measured({
      ...tasks[0],
      reports: ["a", "a", "b"],
      followup: { reports: ["a", "a", "b"], rates: [3, 2, 1] },
    } as Tracked),
  ).toBeUndefined();
});
