import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

async function setup(page: Page) {
  await page.goto("/#/studio");
  const studio = page.getByRole("region", { name: "Operator console" });
  const panel = studio.getByRole("region", { name: "Assisted shift investigation" });
  const open = studio.getByRole("button", { name: "Investigate this shift", exact: true });
  const ask = async (q: string) => {
    const input = studio.getByLabel("Operator question");
    await expect(input).toBeEnabled();
    await input.fill(q);
    await input.press("Enter");
  };
  return { studio, panel, open, ask };
}

test("assisted review | explicit conversation, follow-up, sources and clear", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") calls.push(new URL(r.url()).pathname);
  });
  const { panel, open, ask, studio } = await setup(page);
  if (process.env.DEMO_WRITE_ENABLED === "0") {
    await expect(studio.getByLabel("Operator question")).toBeVisible();
    await expect(open).toHaveCount(0);
    expect(calls).toEqual([]);
    return;
  }
  await open.click();
  await expect(panel).toContainText("Local evidence only");
  expect(calls).toEqual([]);
  await ask("Compare inspection results with unplanned stops");
  await expect(panel).toContainText("Local rules");
  await expect(panel).toContainText("distinct unplanned stops");
  await expect(panel).toContainText("Inspections matched");
  await panel.locator("summary").click();
  await expect(panel.locator("details")).toContainText("UTC");
  await panel.locator("summary").click();
  mkdirSync("test-results/screenshots", { recursive: true });
  await panel.screenshot({ path: "test-results/screenshots/assisted-desktop.png" });
  await ask("What supports that?");
  await expect(studio.getByLabel("Operator question")).toBeEnabled();
  await expect(panel.locator("li").first()).toContainText("Cross-check inspections");
  await ask("Waste kyun barha?");
  await expect(panel).toContainText("Pichlay 8 ghantay");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => panel.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await panel.screenshot({ path: "test-results/screenshots/assisted-mobile.png" });
  await ask("Approve the case");
  await expect(panel).toContainText("Clarification");
  await ask("clear conversation");
  await expect(panel).toHaveCount(0);
  expect(calls).toEqual(Array(4).fill("/api/v1/demo/studio/investigate"));
});

test("assisted review | snapshot invalidation and cancelled late reply", async ({ page }) => {
  test.skip(process.env.DEMO_WRITE_ENABLED === "0", "Write gate disabled");
  const { open, panel, ask, studio } = await setup(page);
  await open.click();
  await expect(panel).toContainText("Local evidence only");
  await page.route(
    "**/demo/studio/investigate",
    (r) => r.fulfill({ status: 409, json: { detail: { code: "version_conflict" } } }),
    { times: 1 },
  );
  await ask("Why did waste rise?");
  await expect(panel.getByRole("alert")).toContainText("evidence changed");
  await panel.getByRole("button", { name: "Reload evidence" }).click();
  await expect(panel).toContainText("Local evidence only");
  let release!: () => void;
  const wait = new Promise<void>((r) => (release = r));
  await page.route("**/demo/studio/investigate", async (r) => {
    const body = r.request().postDataJSON();
    await wait;
    await r.fulfill({
      json: {
        snapshot: body.snapshot,
        equipment_id: body.equipment_id,
        checks: [],
        summary: "Late result",
        step: "",
        status: "clarify",
        language: "en",
      },
    });
  });
  const pending = page.waitForRequest("**/demo/studio/investigate");
  await ask("What next?");
  await pending;
  const done = page.waitForResponse("**/demo/studio/investigate");
  await panel.getByRole("button", { name: "Cancel investigation" }).click();
  release();
  await done;
  await expect(panel).toHaveCount(0);
  await expect(studio).not.toContainText("Late result");
});
