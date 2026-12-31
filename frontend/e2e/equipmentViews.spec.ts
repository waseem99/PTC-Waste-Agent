import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
test("Equipment views | agent to reference to measurement, local only", async ({
  page,
}) => {
  const real = process.env.LOCAL_VIEW_REVIEW === "1";
  const posts: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") posts.push(r.url());
  });
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  await page.goto("/#/studio");
  const entry = b("Agent home");
  const tools = page.getByRole("button", { name: "All tools", exact: true });
  await expect(entry.or(tools)).toBeVisible();
  if (await entry.isVisible()) await entry.click();
  await tools.click();
  await b("Repair").click();
  const view = page.getByRole("region", { name: "Machine views" });
  await expect(view).toBeVisible();
  const angles = view
    .getByRole("group", { name: "Choose machine view" })
    .getByRole("button");
  await expect(angles).toHaveCount(7);
  for (const angle of await angles.all()) {
    await angle.click();
    await expect(view.getByRole("img")).toHaveJSProperty("naturalWidth", 1254);
    await expect(
      view.getByRole("group", { name: "Visible features" }).getByRole("button"),
    ).toHaveCount(4);
  }
  await angles.first().click();
  await b("Home").click();
  const ask = async (q: string) => {
    await page.getByLabel("Ask an agent").fill(q);
    await b("Send to agent").click();
  };
  const feature = real ? "Hopper" : "Indicator";
  await ask("Show me the " + feature);
  await expect(
    view.getByRole("button", { name: feature, exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await b("Zoom").click();
  await b("Fit").click();
  mkdirSync("test-results/screenshots", { recursive: true });
  const snap = async (file: string) =>
    view.screenshot({
      path:
        "test-results/screenshots/" +
        (real ? "local-" : "fixture-") +
        file +
        ".png",
    });
  await snap("equipment");
  await b("Check Action library").click();
  const ref = page.getByRole("region", { name: "Private action library" });
  await expect(ref).toContainText(feature);
  await ref.getByLabel("Defect family").selectOption({ index: 1 });
  if (!real) await b("Filter by Indicator").click();
  else await expect(ref).toContainText("No unique label match");
  await b("View machine schematic").click();
  await expect(
    ref.getByRole("region", { name: "Machine views" }),
  ).toBeVisible();
  await b("Return to Repair").click();
  await b("Home").click();
  await ask("Where is the knife unit?");
  await expect(
    page.getByRole("heading", { name: "Channel 2 cut offset" }),
  ).toBeVisible();
  await expect(view.locator(".eqv-dot[aria-pressed=true]")).toHaveCount(0);
  await b("Mark stations").click();
  const marker = b("Place draft point for Knife unit");
  await marker.click({ position: { x: 88, y: 67 } });
  const promise = page.waitForEvent("download");
  await b("Save draft").click();
  expect((await promise).suggestedFilename()).toContain("station-review-LINE");
  await b("Clear point").click();
  await expect(b("Save draft")).toBeDisabled();
  await b("Features").click();
  await page.getByLabel("Training reading").fill("0.30");
  await b("Check reading").click();
  await expect(page.getByRole("region", { name: "Agent home" })).toContainText(
    "Outside range",
  );
  await page.setViewportSize({ width: 375, height: 820 });
  await angles.last().click();
  await view
    .getByRole("group", { name: "Visible features" })
    .getByRole("button")
    .first()
    .click();
  await snap("equipment-mobile");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBeTruthy();
  await b("Training schematic").click();
  await expect(
    page.getByRole("group", { name: "Four-station training schematic" }),
  ).toBeVisible();
  expect(posts).toEqual([]);
});
