import { test, expect, type Page } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";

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
  await expect(studio.locator(".st-hero")).toContainText("Evidence expired");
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

test("operator acceptance | direct entry, consistent forecasts and explicit evidence windows", async ({
  page,
}) => {
  const { studio, open, panel, ask } = await setup(page);
  const transcript: string[] = [];
  const jump = studio.getByRole("button", { name: "Ask agents", exact: true });
  const hero = studio.locator(".st-hero").first();
  mkdirSync("test-results/screenshots", { recursive: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(jump).toBeInViewport();
    await page.screenshot({ path: "test-results/screenshots/operator-entry-" + width + ".png" });
    await jump.click();
    await expect(studio.getByLabel("Operator question")).toBeFocused();
  }
  for (const q of ["Where will CYG3 finish this shift?", "How will the shift end?", "Shift end forecast"]) {
    if (q !== "Where will CYG3 finish this shift?" && process.env.DEMO_WRITE_ENABLED !== "0") {
      await open.click();
      await expect(panel).toContainText("54 waste / 1000");
      await expect(panel).toContainText("56 / 1000");
    }
    await ask(q);
    await expect(panel).toHaveCount(0);
    await expect(hero).toContainText("5.27%");
    await expect(hero).toContainText("40 / 750");
    await expect(hero).toContainText("18:00 UTC");
    transcript.push(q, await hero.innerText());
  }
  await hero.screenshot({ path: "test-results/screenshots/operator-forecast.png" });
  if (process.env.DEMO_WRITE_ENABLED !== "0") {
    await open.click();
    await expect(panel).toContainText("5.40%");
    await ask("What is the MTBF for CYG3?");
    await expect(hero).toContainText("MTBF");
    await expect(hero).toContainText("Machine states");
    await open.click();
    await expect(panel).toContainText("5.40%");
    await ask("Why did waste rise?");
    await expect(hero).toContainText("did not rise");
    await ask("What should I check next?");
    await expect(studio.getByLabel("Operator question")).toBeEnabled();
    const first = await hero.innerText();
    await ask("What should I check next?");
    await expect(studio.getByLabel("Operator question")).toBeEnabled();
    expect(await hero.innerText()).not.toBe(first);
    await ask("Waste kyun barha?");
    await expect(hero).toContainText("nahi barha");
    await ask("Compare inspection results with unplanned stops");
    await expect(hero).toContainText("54 / 1000");
    transcript.push("Compare inspection results with unplanned stops", await hero.innerText());
    await ask("Compare machine 3 and machine 2");
    await expect(panel).toHaveCount(0);
    await expect(hero).toContainText(/5\.50?%/);
    await expect(hero).toContainText("110 / 2000");
    transcript.push("Compare machine 3 and machine 2", await hero.innerText());
  }
  writeFileSync("test-results/screenshots/operator-transcript.txt", transcript.join("\n"));
});

test("operator | hourly answer, human boundary and return from comparison", async ({ page }) => {
  test.skip(process.env.DEMO_WRITE_ENABLED === "0", "Write gate disabled");
  const { studio, open, panel, ask } = await setup(page);
  const hero = studio.locator(".st-hero").first();
  await ask("Where will CYG3 finish this shift?");
  await expect(hero).toContainText("40 / 750");
  await open.click();
  await expect(panel).toContainText("54 waste / 1000");
  await ask("What was waste last hour?");
  await expect(hero).toContainText("6/125");
  await expect(hero).toContainText("4.80%");
  await expect(hero).not.toContainText("54 / 1000");
  await ask("Approve the case");
  await expect(panel).toContainText("human");
  await ask("Compare machine 3 and machine 2");
  await expect(hero).toContainText("110 / 2000");
  await ask("Where will CYG3 finish this shift?");
  await expect(hero).toContainText("40 / 750");
  await expect(hero).toContainText("5.27%");
});

test("general assistant | read planner, retained evidence, fallback, clear and human decisions", async ({
  page,
}) => {
  test.skip(process.env.DEMO_WRITE_ENABLED === "0", "No cloud review for read-only profile");
  const calls: Record<string, unknown>[] = [];
  await page.route("**/api/v1/workspace", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, json: { ...(await response.json()), assistant_azure: true } });
  });
  await page.route("**/api/v1/demo/assistant", async (route) => {
    const body = route.request().postDataJSON();
    calls.push(body);
    if (calls.length === 3)
      return route.fulfill({ status: 409, json: { detail: { code: "version_conflict" } } });
    await route.fulfill({
      json: {
        status: calls.length === 2 ? "limit" : "accepted",
        focus: "DEMO-03",
        snapshot: "a".repeat(64),
        check: calls.length === 2 ? "stops" : "tags",
        summary: "Review first by waste units. 110 / 2,000 · 5.50% waste.",
        finding: "Evidence on the selected machine",
        step: "Check the record with the operator.",
        reports: 16,
        definition: "synthetic-waste-v1",
      },
    });
  });
  await page.goto("/#/assistant");
  const input = page.getByLabel("Message Waste Agent");
  const reply = page.getByRole("log").locator("article").last();
  const ask = async (q: string, expected: string) => {
    await input.fill(q);
    await input.press("Enter");
    await expect(reply).toContainText(expected);
    await expect(input).toBeEnabled();
  };
  await expect(page.getByLabel("Use Azure OpenAI")).toBeChecked();
  expect(calls).toHaveLength(0);
  await ask("Where should I focus first?", "Azure OpenAI");
  await expect(reply).toContainText("110 / 2,000");
  expect(calls[0].equipment).toHaveLength(4);
  await ask("What else should I check?", "call limit");
  expect(calls[1].prior).toEqual(["tags"]);
  expect(calls[1].snapshot).toBe("a".repeat(64));
  await ask("What else should I check?", "Evidence changed");
  await ask("Approve this case", "human review");
  // In the extended history fixture, line two has no reports in this window.
  // An incomplete comparison must not request an Azure recommendation.
  const history = await page
    .locator('option[value="DEMO-02"]')
    .filter({ hasText: "Five-month synthetic history" })
    .count();
  if (history) {
    await ask("Which machine has the highest waste rate?", "No complete fleet ranking");
    expect(calls).toHaveLength(3);
  }
  await ask("Compare machine 1 and machine 3", "Azure OpenAI");
  expect(calls).toHaveLength(4);
  expect(calls[3].equipment).toEqual(expect.arrayContaining(["DEMO-01", "DEMO-03"]));
  expect(calls[3].equipment).toHaveLength(2);
  expect(calls[3].prior).toEqual([]);
  await expect(reply).toContainText("5.5%");
  await page.getByRole("button", { name: "Clear chat" }).click();
  await page.getByLabel("Use Azure OpenAI").uncheck();
  await ask("Which machine has the highest waste rate?", "5.5%");
  expect(calls).toHaveLength(4);
});
