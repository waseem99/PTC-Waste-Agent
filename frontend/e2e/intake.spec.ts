import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
test("Intake | four machines, late and failed evidence, independent review and sparse history", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1320, height: 1600 });
  await page.goto("/#/studio");
  const intake = page.getByRole("button", { name: "Intake", exact: true });
  const home = page.getByRole("button", { name: "Agent home", exact: true });
  const tools = page.getByRole("button", { name: "All tools", exact: true });
  await expect(home.or(tools)).toBeVisible();
  if (await home.isVisible()) await home.click();
  await tools.click();
  const section = page.getByRole("region", { name: "Report intake" });
  for (const i of [1, 2, 4, 3]) {
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page
      .getByRole("button", { name: new RegExp("^LINE" + i + " ") })
      .click();
    await intake.click();
    await expect(section).toContainText("LINE" + i + " / Report intake");
    await expect(section).toContainText("Independent review required");
  }
  await expect(section).toContainText("5.22%");
  await expect(section).toContainText("MTBF 2.67 h");
  await expect(section).toContainText("30 simulated days");
  mkdirSync("test-results/screenshots", { recursive: true });
  await page.screenshot({ path: "test-results/screenshots/intake.png" });
  const inbox = section.getByRole("article", { name: "Specialist alerts" });
  await inbox.getByRole("button", { name: "Acknowledge alert" }).click();
  await expect(
    inbox.getByRole("button", { name: "Acknowledged", exact: true }),
  ).toBeDisabled();
  await inbox.getByRole("button", { name: "Simulate follow-up" }).click();
  await expect(inbox).toContainText("Next two windows");
  await inbox.getByRole("button", { name: "Inspect layout" }).click();
  await page.getByRole("button", { name: "Explore 3D layout" }).click();
  const layout = page.getByRole("region", {
    name: "Illustrative equipment layout",
  });
  const knife = layout.getByRole("button", { name: /Knife unit/ });
  await knife.click();
  await expect(knife).toHaveAttribute("aria-pressed", "true");
  await page.screenshot({ path: "test-results/screenshots/equipment123.png" });
  await intake.click();
  await section.getByRole("button", { name: "15 min", exact: true }).click();
  await expect(section).toContainText("Quarter-hour detail");
  await expect(section.getByRole("row")).toHaveCount(14);
  await inbox.getByText("Adjust training limits").click();
  for (const [label, value] of [
    ["Quality warning (%)", "10"],
    ["Quality critical (%)", "15"],
    ["Stop warning", "2"],
    ["Stop critical", "3"],
  ]) {
    await inbox.getByLabel(label, { exact: true }).fill(value);
  }
  await inbox.getByRole("button", { name: "Apply to LINE3" }).click();
  await expect(inbox).toContainText("All monitored windows");
  const select = section.getByRole("combobox");
  for (const [key, check] of [
    ["missing", "Awaiting evidence"],
    ["recovered", "Late report recovered"],
    ["invalid", "Missing or withheld"],
    ["persistent", "Reinvestigate"],
    ["sparse", "Forecast withheld"],
  ]) {
    await select.selectOption(key);
    await expect(section).toContainText(check);
  }
  await page.setViewportSize({ width: 375, height: 820 });
  await select.selectOption("recovered");
  expect(
    await page
      .locator(".ah-tabs button")
      .evaluateAll(
        (ns) => new Set(ns.map((n) => n.getBoundingClientRect().top)).size,
      ),
  ).toBe(2);
  await expect(section).toContainText("Late report recovered");
  await section.getByText(/Collection log/).click();
  await expect(section).toContainText("duplicate");
  await expect(section).toContainText("retry");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await section
    .getByRole("button", { name: "Review checks in Action library" })
    .click();
  await expect(
    page.getByRole("region", { name: "Private action library" }),
  ).toContainText("LINE3");
});
