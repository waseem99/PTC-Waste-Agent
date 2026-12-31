import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

async function factory(page: Page) {
  const dir = "test-results/screenshots/";
  mkdirSync(dir, { recursive: true });
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  await panel.getByRole("button", { name: "Factory demo", exact: true }).click();
  const dlg = page.getByRole("dialog", { name: "Factory demonstration" });
  const btn = (name: string) => dlg.getByRole("button", { name, exact: true });
  const click = (name: string) => btn(name).click({ timeout: 25000 });
  const title = dlg.locator(".fd-guide h2");
  const clock = dlg.locator(".fd-clock");
  const status = dlg.locator(".fd-controls [role=status]");
  const hour = async (n: number) => expect(clock).toContainText("Hour " + n + " of");
  const snap = async (label: string) => {
    await dlg.evaluate((d) => d.scrollTo(0, 0));
    await expect.poll(() => dlg.evaluate((d) => d.scrollWidth - d.clientWidth)).toBeLessThanOrEqual(1);
    await dlg.screenshot({ path: dir + "factory-demo-" + label + ".png", animations: "disabled" });
  };
  await hour(1);
  await expect(dlg.locator(".fd-fleet button")).toHaveCount(4);
  const next = () => click("Next hour");
  const act = async (failure = false) => {
    await click("Confirm sample A1");
    await click("Record simulated intervention");
    await expect(title).toHaveText("Intervention recorded");
    await hour(3);
    await next();
    await expect(title).toHaveText(failure ? "First follow-up above target" : "Waiting for a second report");
    await expect(btn("Simulate independent approval")).toHaveCount(0);
    await next();
    await hour(5);
    await expect(dlg.locator(".fd-evidence > div small:last-child")).toHaveText(
      (failure ? [16, 12, 10] : [16, 2, 2]).map((n) => "D-A count · " + n),
    );
    await expect(status).toHaveText("Decision needed");
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await expect(dlg).toHaveCount(0);
    await expect(panel.locator(".tm-line")).toHaveCount(4);
    expect(writes).toEqual([]);
  };
  return { btn, click, dlg, title, clock, hour, status, snap, next, act, close };
}

test("factory demo | operator to reviewer, brief and reset", async ({ page }) => {
  const { btn, click, dlg, title, hour, status, snap, next, act, close } = await factory(page);
  await dlg.getByLabel("Demo speed").selectOption("1");
  await click("Play");
  await expect(title).toHaveText("Inspect the sample", { timeout: 30000 });
  await expect(btn("Next hour")).toBeDisabled();
  await expect(btn("Play")).toBeDisabled();
  await snap("inspection");
  await click("Unsure");
  await expect(btn("Record simulated intervention")).toHaveCount(0);
  await click("Recheck sample");
  await act();
  await expect(title).toHaveText("Independent review required");
  await expect(dlg.locator(".fd-guide.good")).toHaveCount(0);
  await click("Simulate independent approval");
  await expect(title).toHaveText("Improvement verified");
  await click("Did it work?");
  await expect(dlg.locator(".fd-answer")).toContainText("Verified improvement");
  await snap("recovery");
  await dlg.locator(".fd-ledger summary").click();
  await expect(dlg.locator(".fd-ledger")).toContainText("reviewer · Closure approved");
  for (const n of [6, 7, 8]) {
    await next();
    await hour(n);
  }
  await expect(status).toHaveText("Shift complete");
  await expect(dlg.locator(".fd-summary")).toContainText("32 machine reports");
  await click("Team handover");
  await expect(dlg.locator(".fd-answer")).toContainText("Machine 4");
  await click("Reset demo");
  await hour(1);
  await expect(title).toHaveText("Establishing the baseline");
  await expect(dlg.locator(".fd-ledger")).not.toContainText("Closure approved");
  await close();
});

test("factory demo | escalation and withdrawal of verified credit on mobile", async ({ page }) => {
  test.setTimeout(160000);
  const { btn, click, dlg, title, hour, snap, next, act, close } = await factory(page);
  await click("Failed response");
  await next();
  await next();
  await act(true);
  await expect(title).toHaveText("Response unsuccessful");
  await expect(btn("Simulate independent approval")).toHaveCount(0);
  await click("Escalate simulated case");
  await expect(title).toHaveText("Escalated for review");
  await snap("failure");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("Returning defect");
  await next();
  await next();
  await act();
  await click("Simulate independent approval");
  await expect(title).toHaveText("Improvement verified");
  await next();
  await hour(6);
  await next();
  await hour(7);
  await expect(title).toHaveText("Defect returned");
  await expect(dlg.locator(".fd-guide.good")).toHaveCount(0);
  await click("Did it work?");
  await expect(dlg.locator(".fd-answer")).toContainText("Improvement unconfirmed");
  await snap("mobile");
  await close();
});

test("factory demo | uninterrupted monitoring stops on missing report and retries in sequence", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/studio/factory?**", (r) => {
    if (fail && r.request().url().includes("story=watch&frame=2")) {
      fail = false;
      return r.fulfill({ status: 503, json: { detail: "Unavailable" } });
    }
    return r.continue();
  });
  const { click, dlg, hour, status, snap, close } = await factory(page);
  await click("Continuous day");
  await dlg.getByLabel("Demo speed").selectOption("1");
  await click("Play");
  await expect(status).toHaveText("Playback paused");
  await hour(1);
  await click("Retry report");
  await hour(2);
  await click("Play");
  await hour(3);
  await click("Pause");
  await expect(status).toHaveText("Paused");
  await dlg.getByLabel("Demo speed").selectOption("30");
  await click("Play");
  await dlg.locator(".fd-fleet button").first().click();
  await expect(status).toHaveText("Paused");
  await click("Play");
  const input = dlg.getByLabel("Demo question");
  await input.fill("quality agent");
  await expect(status).toHaveText("Paused");
  await input.press("Enter");
  await expect(dlg.locator(".fd-answer")).toBeVisible();
  await snap("day");
  await click("Play");
  await click("Reset demo");
  await hour(1);
  await expect(status).toHaveText("Paused");
  await close();
});
