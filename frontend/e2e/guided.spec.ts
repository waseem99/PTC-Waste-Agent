import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
test("Unified investigation | trend, scope, automatic verification and recurrence", async ({
  page,
}) => {
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  const start = async () => {
    await page.goto("/#/studio");
    await expect(b("Agent home").or(b("All tools"))).toBeVisible();
    if (await b("Agent home").isVisible()) await b("Agent home").click();
    await expect(b("All tools")).toBeVisible();
  };
  const ask = async (text: string) => {
    await page.getByLabel("Ask the assistant").fill(text);
    await b("Send").click();
  };
  const shot = async (id: string) => {
    if (process.env.LOCAL_VIEW_REVIEW !== "1") {
      mkdirSync("test-results/screenshots", { recursive: true });
      await page.screenshot({
        path:
          "test-results/screenshots/" +
          (id === "evidence" ? "journey-correction" : "unified-" + id) +
          ".png",
        animations: "disabled",
      });
    }
  };
  await start();
  const home = page.getByRole("region", { name: "Operator conversation" });
  await expect(home.locator(".locator")).toContainText("LINE3");
  await shot("home");
  await ask("Show 24h forecast for all lines");
  await expect(home.getByLabel("Waste cycle chart")).toHaveCount(4);
  await page.setViewportSize({ width: 1280, height: 1200 });
  await shot("forecast");
  await ask("Show the last 24 hour defect trend for LINE1");
  await expect(home).toContainText("16 of 24 hours observed");
  await b("← Back").click();
  await b("Technical Agent").click();
  await b("Inspect").click();
  await b("Check it with me").click();
  await b("Channel 1").click();
  await b("Sample issue").click();
  await expect(home).toContainText("Indicator");
  await ask("what standard?");
  await expect(home).toContainText("Source standard");
  await home.getByLabel("Reading").fill("5");
  await b("Check reading").click();
  await expect(b("Action completed in rehearsal")).toBeDisabled();
  await page.getByLabel("New reading").fill("4");
  await expect(b("Action completed in rehearsal")).toBeDisabled();
  await page.getByLabel("New reading").fill("2");
  await b("Action completed in rehearsal").click();
  await expect(home).toContainText("Awaiting evidence");
  await expect(home.getByLabel("Rehearsal progress")).toContainText(
    "Monitoring · 0/2",
  );
  await expect(home.getByLabel("Action history")).toContainText(
    "Recheck passed",
  );
  await expect(home.getByLabel("Action history")).toContainText("Monitoring");
  const receipt = home.getByRole("group", { name: "Saved recheck" });
  await expect(receipt).toContainText("5 mm → 2 mm");
  await expect(receipt).toContainText("Reviewer 1");
  await expect(receipt).toContainText("UTC");
  await receipt.getByText("Action and standard").click();
  await expect(receipt).toContainText("Training record only");
  await expect(receipt).toContainText("1 - 3 mm");
  await expect(
    receipt.getByText(/Indicator · Training record only/),
  ).toBeVisible();
  await shot("evidence");
  await page.reload();
  await start();
  await home
    .getByLabel("Machine", { exact: true })
    .selectOption({ label: "LINE1" });
  await b("Resume investigation").click();
  await expect(home).toContainText("Independent review required", {
    timeout: 26000,
  });
  await expect(home.getByLabel("Rehearsal progress")).toContainText(
    "2/2 · Review pending",
  );
  await expect(b("Confirm rehearsal evidence")).toHaveCount(0);
  await b("Timeline").click();
  await expect(home).toContainText("+30 min");
  await expect(home).toContainText("5 mm → 2 mm");
  await page.setExtraHTTPHeaders({ "x-test-principal": "two" });
  await page.reload();
  await start();
  await home
    .getByLabel("Machine", { exact: true })
    .selectOption({ label: "LINE1" });
  await b("Technical Agent").click();
  await b("Inspect").click();
  await home.getByText(/Resume a rehearsal/).click();
  await home
    .getByRole("button", {
      name: /Ch 1 .*Sample issue.*Independent review required/,
    })
    .first()
    .click();
  await expect(receipt).toContainText("5 mm → 2 mm");
  await expect(receipt).toContainText("Reviewer 1");
  await b("Confirm rehearsal evidence").click();
  await expect(home).toContainText("Verified in rehearsal");
  await expect(home.getByLabel("Rehearsal progress")).toHaveAttribute(
    "data-tone",
    "verified",
  );
  await expect(home.getByLabel("Action history")).toContainText(
    "Verified in rehearsal",
  );
  await b("Report recurrence").click();
  await expect(home.getByLabel("Action history")).toContainText(
    "Loss returned",
  );
  await expect(home.getByLabel("Rehearsal progress")).toHaveAttribute(
    "data-tone",
    "high",
  );
  await expect(home).toContainText("Dial");
  await page.setViewportSize({ width: 375, height: 800 });
  await expect
    .poll(() => home.evaluate((e) => e.scrollWidth - e.clientWidth))
    .toBeLessThan(2);
  if (process.env.LOCAL_VIEW_REVIEW !== "1") {
    await expect(
      home.getByRole("img", { name: "Illustrative area for Dial" }),
    ).toBeVisible();
    await expect(home.getByLabel("Inspection zone")).toContainText(
      "Confirm on site",
    );
    await expect(home.getByLabel("Highlighted Dial")).toHaveCount(0);
  }
  await shot("mobile");
  await b("Timeline").click();
  await expect(home).toContainText("recurrence");
  await expect(home).toContainText("5 mm → 2 mm");
});

test("Persistence routes to the next check without model calls", async ({
  page,
}) => {
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  const planner: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/demo/assistant")) planner.push(r.url());
  });
  await page.goto("/#/studio");
  await expect(b("Agent home").or(b("All tools"))).toBeVisible();
  if (await b("Agent home").isVisible()) await b("Agent home").click();
  await b("Technical Agent").click();
  await b("Inspect").click();
  await b("Check it with me").click();
  await page.getByLabel("Ask the assistant").fill("Channel 2 Sample issue");
  await b("Send").click();
  await b("Yes, continue").click();
  await page.getByText("Simulation settings").click();
  await page.getByLabel("Test feed").selectOption("persistent");
  await b("Sample issue").click();
  await page.getByLabel("Reading", { exact: false }).fill("6");
  await b("Check reading").click();
  await expect(b("Action completed in rehearsal")).toBeDisabled();
  await page.getByLabel("New reading").fill("4");
  await expect(b("Action completed in rehearsal")).toBeDisabled();
  await page.getByLabel("New reading").fill("2");
  await b("Action completed in rehearsal").click();
  await expect(page.getByText("Dial · Inspect")).toBeVisible({
    timeout: 20000,
  });
  await expect(page.getByText(/defect persisted/)).toBeVisible();
  const prior = page.getByLabel("Action history");
  await expect(prior).toContainText("Loss persists");
  await expect(prior).toContainText("6 mm → 2 mm");
  await expect(page.getByLabel("Inspection zone")).toContainText("Dial");

  await b("Timeline").click();
  await expect(page.getByText(/persistent.*15 min/)).toBeVisible();
  await expect(
    page.getByText(/Training record only.*6 mm → 2 mm/),
  ).toBeVisible();
  expect(planner).toEqual([]);
});

test("Conversation and planner use the visible six-hour shift", async ({
  page,
}) => {
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  await page.route("**/api/v1/workspace", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), assistant_azure: true },
    });
  });
  await page.route("**/api/v1/demo/assistant", async (route) =>
    route.fulfill({ json: { status: "unavailable" } }),
  );
  await page.goto("/#/studio");
  await expect(b("Agent home").or(b("All tools"))).toBeVisible();
  if (await b("Agent home").isVisible()) await b("Agent home").click();
  const home = page.getByRole("region", { name: "Operator conversation" });
  await b("Status").click();
  await expect(home).toContainText("10:00 – 2020-01-01 16:00 UTC");
  const ask = async (text: string) => {
    await home.getByLabel("Ask the assistant").fill(text);
    await b("Send").click();
  };
  await ask("What is the current waste rate?");
  await expect(home.locator(".uc-response")).toContainText("3.54%");
  await ask("What is the current waste rate for LINE3?");
  await expect(home.locator(".uc-response")).toContainText("5.33%");
  const post = page.waitForRequest("**/api/v1/demo/assistant", {
    timeout: 12000,
  });
  await ask("Which machine should I focus on first?");
  const request = (await post).postDataJSON();
  expect(new Date(request.start).toISOString()).toEqual(
    "2020-01-01T10:00:00.000Z",
  );
  expect(new Date(request.end).toISOString()).toEqual(
    "2020-01-01T16:00:00.000Z",
  );
});
