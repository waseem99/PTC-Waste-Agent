import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

async function setup(page: Page) {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  await page.setViewportSize({ width: 1440, height: 1120 });
  await page.goto("/#/studio");
  const dialog = page.getByRole("dialog", { name: "Factory demonstration" });
  await page
    .getByLabel("Operator console")
    .getByRole("button", { name: "Factory demo", exact: true })
    .click();
  await dialog.getByRole("button", { name: "Open shift", exact: true }).click();
  const panel = dialog.getByRole("region", { name: "Unscripted shift" });
  const btn = (name: string) => panel.getByRole("button", { name, exact: true });
  const click = (name: string) => btn(name).click();
  const hour = (n: number) => expect(panel.locator(".fd-clock")).toContainText("Hour " + n + " of 8");
  await hour(1);
  const shot = async (label: string) => {
    mkdirSync("test-results/screenshots", { recursive: true });
    await dialog.evaluate((e) => e.scrollTo(0, 0));
    await expect.poll(() => dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
    await dialog.screenshot({
      path: "test-results/screenshots/open-shift-" + label + ".png",
      animations: "disabled",
    });
  };
  return { panel, btn, click, hour, shot, writes };
}

test("open shift | change a response, rewind, recover a late file and finish the run", async ({ page }) => {
  const { panel, btn, click, hour, shot, writes } = await setup(page);
  await expect(panel.locator(".fd-fleet button")).toHaveCount(4);
  const impact = panel.locator(".os-impact");
  await click("Simulate D-A response");
  await hour(2);
  await expect(impact).toContainText("· -4");
  const outcome = await impact.innerText();
  await shot("response");
  await click("Undo hour");
  await hour(1);
  await click("Observe next hour");
  await hour(2);
  await expect(impact).not.toContainText("· -4");
  await click("Restart shift");
  await hour(1);
  await click("Simulate D-A response");
  await hour(2);
  expect(await impact.innerText()).toBe(outcome);
  await click("Observe next hour");
  await hour(3);
  await expect(panel.locator(".os-actions")).toContainText("Quality report delayed");
  await expect(btn("Simulate D-A response")).toHaveCount(0);
  await panel.locator(".os-log summary").click();
  await expect(panel.locator(".os-log")).toContainText("quality · delayed");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot("phone");
  await click("Observe next hour");
  await hour(4);
  await expect(panel.locator(".os-log")).toContainText("Delayed quality file received at hour 4");
  await panel.locator(".fd-fleet button").nth(3).click();
  await expect(panel.locator(".iq")).toContainText("contested");
  for (let h = 5; h <= 8; h++) {
    await click("Observe next hour");
    await hour(h);
    await expect(panel.locator(".fd-fleet button").nth(3)).toHaveAttribute("aria-pressed", "true");
  }
  await expect(btn("Observe next hour")).toHaveCount(0);
  await expect(panel.locator(".os-actions")).toContainText("SHIFT COMPLETE");
  await click("Return to hour 3");
  await hour(3);
  await expect(panel.locator(".os-actions")).toContainText("Quality report delayed");
  await panel.getByLabel("Shift seed").fill("0");
  await expect(btn("Load seed")).toBeDisabled();
  await click("New shift");
  await hour(1);
  await expect(panel.getByLabel("Shift seed")).not.toHaveValue("109");
  expect(writes).toEqual([]);
});

test("open shift | score rules separately from outcomes and reproduce a miss", async ({ page }) => {
  const { panel, click, hour, shot, writes } = await setup(page);
  await click("Agent benchmark");
  const results = panel.getByLabel("Agent benchmark results");
  await expect(results).toContainText("256 synthetic shifts", { timeout: 80000 });
  await expect(results).toContainText("8192 / 8192");
  await expect(results).toContainText("2048 / 2048");
  await expect(results).toContainText("5120 forecasts");
  await shot("benchmark");
  const miss = results.locator(".os-examples button").first();
  const text = await miss.innerText();
  const m = text.match(/Seed (\d+) · Hour (\d+)/)!;
  const predicted = text.match(/(\d+\.\d+%) predicted/)![1];
  await miss.click();
  await hour(Number(m[2]));
  await expect(panel.getByLabel("Shift seed")).toHaveValue(m[1]);
  const chosen = panel.locator(".fd-fleet button[aria-pressed=true]");
  await expect(chosen).toContainText(predicted);
  for (let i = Number(m[2]) + 1; i <= 8; i++) {
    await click("Observe next hour");
    await hour(i);
  }
  await expect(chosen).toContainText(text.match(/(\d+\.\d+%) actual/)![1]);
  expect(writes).toEqual([]);
});

test("open shift | explain the response, challenge a conflict and withhold unsupported ranges", async ({
  page,
}) => {
  const { panel, click, hour, writes } = await setup(page);
  const evidence = panel.getByLabel("Automatic evidence review");
  await expect(evidence).toContainText("Critical waste measured");
  await evidence.locator("summary").click();
  await expect(evidence).toContainText("Shift and latest hour agree");
  await expect(evidence).toContainText("4 output units");
  await expect(evidence).toContainText("26 of 36 paired trials improved.");
  await click("Work with agents");
  await click("Compare responses");
  await expect(panel.getByRole("log")).toContainText("if delayed an hour");
  await click("Simulate D-A response");
  await hour(2);
  await click("Observe next hour");
  await hour(3);
  await expect(evidence).toContainText("Limited evidence");
  await expect(evidence).not.toContainText("Saved now");
  await panel.locator(".fd-fleet button").nth(2).click();
  await expect(evidence).toContainText("90% target");
  await evidence.locator("summary").click();
  await expect(evidence).toContainText("160 calibration shifts");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => evidence.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await evidence.screenshot({ path: "test-results/screenshots/predictive-phone.png" });
  await click("Observe next hour");
  await hour(4);
  await panel.locator(".fd-fleet button").nth(3).click();
  await evidence.locator("summary").click();
  await expect(evidence).toContainText("Quality challenges");
  await expect(evidence).not.toContainText("Saved now");
  await expect.poll(() => evidence.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1280, height: 1080 });
  await evidence.screenshot({ path: "test-results/screenshots/predictive-challenge.png" });
  await click("Restart shift");
  await hour(1);
  await evidence.locator("summary").click();
  await evidence.screenshot({ path: "test-results/screenshots/predictive-options.png" });
  expect(writes).toEqual([]);
});

test("strategy lab | four autonomous runs, report holds and after-shift audit", async ({ page }) => {
  const { panel, click, hour, writes } = await setup(page);
  await click("Simulate D-A response");
  await hour(2);
  await click("Strategy lab");
  const lab = panel.getByRole("region", { name: "Strategy lab" });
  await expect(lab.getByRole("button", { name: "Coordinated", exact: true })).toContainText(
    "39 waste units avoided",
  );
  await expect(lab).toContainText("24 units");
  await click("Review hour 2");
  await expect(lab.getByRole("status")).toContainText("Multiple defects");
  await expect(lab.getByRole("status")).toContainText("Shared across machines");
  mkdirSync("test-results/screenshots", { recursive: true });
  await page.setViewportSize({ width: 1440, height: 1800 });
  await lab.screenshot({ path: "test-results/screenshots/strategy-comparison.png", animations: "disabled" });
  await click("Review hour 4");
  await expect(lab.getByRole("status")).toContainText("Quality delayed");
  await lab.locator(".sr-replay summary").click();
  await expect(lab.locator(".sr-evidence").first()).toContainText("Pending");
  await click("Review hour 5");
  await expect(lab.getByRole("status")).toContainText("recovered");
  await expect(lab.locator(".sr-evidence").first()).toContainText("Delayed H4 inspections");
  await click("Review hour 7");
  await expect(lab.getByRole("status")).toContainText("Intermittent");
  await click("Review hour 8");
  await click("Play shift");
  await expect(lab.getByRole("heading", { name: /Hour 1 of 8/ })).toBeVisible();
  await click("Pause replay");
  await lab.locator(".sr-audit summary").click();
  await expect(lab.locator(".sr-audit button")).toHaveCount(9);
  await expect(lab.locator(".sr-audit button").filter({ hasText: "Missed" })).toHaveCount(2);
  await click("Sustained");
  await expect(lab.locator(".sr-facts")).toContainText("12 units");
  await click("Back to open shift");
  await hour(2);
  await expect(panel.locator(".os-impact")).toContainText("· -4");
  expect(writes).toEqual([]);
});

test("strategy lab | mobile benchmark, reserved replay and retry", async ({ page }) => {
  const { panel, btn, click, writes } = await setup(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/studio/strategy-lab?*", (r) => r.abort(), { times: 1 });
  await click("Strategy lab");
  await click("Retry comparison");
  const lab = panel.locator(".sr");
  await expect(lab.locator(".sr-cards")).toBeVisible();
  await lab.getByLabel("Strategy seed").fill("0");
  await expect(btn("Run comparison")).toBeDisabled();
  await lab.getByLabel("Strategy seed").fill("109");
  await click("Reserved shifts");
  await expect(lab).toContainText("64 RESERVED SHIFTS", { timeout: 80000 });
  await expect(btn("Coordinated")).toContainText("1701 waste units avoided");
  await expect(btn("Immediate")).toContainText("114 unnecessary");
  await expect.poll(() => lab.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  mkdirSync("test-results/screenshots", { recursive: true });
  await page.mouse.move(1, 1);
  await page.setViewportSize({ width: 390, height: 1700 });
  await lab.screenshot({ path: "test-results/screenshots/strategy-mobile.png", animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await lab.getByRole("button", { name: /Replay seed 810008/ }).click();
  await expect(lab.getByLabel("Strategy seed")).toHaveValue("810008");
  await expect(btn("Coordinated")).toContainText("2 missed");
  await expect.poll(() => lab.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await click("New scenario");
  await expect(lab.getByLabel("Strategy seed")).not.toHaveValue("810008");
  await expect(lab.locator(".sr-cards")).toBeVisible();
  expect(writes).toEqual([]);
});
