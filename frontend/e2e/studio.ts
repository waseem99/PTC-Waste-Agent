import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { recovery } from "../src/reasoning";
import { routeCommand, horizon, opening } from "../src/operatorModel";
import type { Row } from "../src/factory";
const date = (i: number) => new Date(Date.UTC(2020, 0, 1, i)).toISOString();
const range = { start: date(0), end: date(16) };
function line(id: string, waste: number): Row {
  const reports = Array.from({ length: 16 }, (_, i) => ({
    starts_at: date(i),
    ends_at: date(i + 1),
    production: 100,
    waste,
    source_id: "s",
    report_id: id + i,
  }));
  return {
    machine: { name: id, id },
    definition: "test",
    values: { rate: waste, production: 1600, units: waste * 16 },
    k: { production: 1600, waste: waste * 16, reports, source_ids: ["s"] },
  } as Row;
}
export function studioTests(history: boolean) {
  test("console | variable leadership, ties, incomplete readings and hourly benchmark", () => {
    for (const n of [1, 2, 3, 4]) {
      const rows = [4, 1, 2, 3].map((i) => line("Unit" + i, i === n ? 7 : 2));
      const result = opening(rows, range);
      expect(result.row.machine.id).toBe("Unit" + n);
      const forecast = horizon(rows, range, 20)!;
      expect(forecast.forecasts).toHaveLength(8);
      expect(forecast.forecasts[7]).toMatchObject({ n: 3, base: 0, model: 0, rate: 3.25, useTrend: false });
      const estimate = recovery(rows, range, 20)!;
      expect(estimate.output).toBe(400);
      expect(estimate.projected).toBeCloseTo(104);
      expect(estimate.difference).toBeCloseTo(20.8);
      expect(forecast.forecasts[7].scenario).toBeCloseTo(2.6);
      rows[0].k!.reports[3] = rows[0].k!.reports[1];
      expect(horizon(rows, range, 20)).toBeUndefined();
      expect(opening(rows, range).text).toContain("ranking withheld");
    }
    expect(opening([line("X", 4), line("Y", 4)], range).text).toContain("Equal waste");
    expect(routeCommand("close investigation")).toBe("hold");
    expect(routeCommand("Bring in technical agent")).toBe("Diagnose");
  });
  test("console | voice transcript, scoped handoff, mobile and charts", async ({ page }) => {
    mkdirSync("test-results/screenshots", { recursive: true });
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST") writes.push(r.url());
    });
    await page.addInitScript(() => {
      class Local {
        processLocally = false;
        start() {
          if (!this.processLocally) throw Error();
          this.onresult({ results: [[{ transcript: "Bring in technical agent" }]] });
          this.onend();
        }
        abort() {}
      }
      Object.defineProperty(window, "SpeechRecognition", { value: Local, configurable: true });
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/#/studio");
    const panel = page.getByRole("region", { name: "Operator console" });
    const button = (name: string) => panel.getByRole("button", { name, exact: true });
    await expect(panel).toContainText(history ? "ranking withheld" : "110 waste units");
    await button("Focus mode").click();
    await page.screenshot({ path: "test-results/screenshots/studio" + (history ? "" : "-fleet") + ".png" });
    await button("Dictate locally").click();
    await expect(panel.getByLabel("Operator question")).toHaveValue("Bring in technical agent");
    await expect(panel.getByLabel("Measured case")).toHaveCount(0);
    await button("Send question").click();
    await panel.getByLabel("Observed tag and channel").selectOption("1-D-A");
    await expect(panel.getByRole("img")).toHaveAccessibleName(/Training schematic · Intake/);
    await expect(panel).toContainText("4 possible causes");
    await page.screenshot({ path: "test-results/screenshots/diagnose" + (history ? "" : "-fleet") + ".png" });
    await page.evaluate(() => {
      Object.defineProperty(window, "SpeechRecognition", { value: class {} });
    });
    await button("Dictate locally").click();
    await expect(panel).toContainText("On-device recognition unavailable");
    await expect(panel.getByLabel("Operator question")).toBeEditable();
    await button("Forecast").click();
    await panel.locator(".st-lines button").nth(2).click();
    await expect(panel).toContainText("At +8 hours");
    await button("Categories").click();
    await expect(panel).toContainText("Channel 2");
    await button("Log").click();
    await expect(panel).toContainText("Review history");
    await button("Briefing").click();
    await panel.getByLabel("Operator question").fill("Close this case");
    await button("Send question").click();
    await expect(panel).toContainText("No changes made");
    await button("Diagnose").click();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(panel.getByLabel("Measured case")).toBeVisible();
    expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBeTruthy();
    await page.screenshot({
      path: "test-results/screenshots/console-mobile" + (history ? "" : "-fleet") + ".png",
    });
    await page.keyboard.press("Escape");
    await expect(button("Focus mode")).toBeVisible();
    expect(writes).toEqual([]);
  });
  if (history)
    test("console | publish synthetic revision and resume only the measured case", async ({ page }) => {
      mkdirSync("test-results/screenshots", { recursive: true });
      const api = page.request;
      expect(
        (
          await api.post("/api/v1/demo/scan", {
            headers: { Origin: "http://127.0.0.1:8000", "X-Demo-Command": "synthetic-only" },
            data: { equipment_id: "DEMO-03" },
          })
        ).ok(),
      ).toBeTruthy();
      const cases = (await (await api.get("/api/v1/cases?equipment_id=DEMO-03")).json()).items;
      const id = cases.find(
        (c: { origin: string; row_version: number }) => c.origin === "automatic" && c.row_version === 1,
      ).id;
      for (const [operation, expected_version] of [
        ["assign", 1],
        ["start", 2],
      ] as const) {
        const r = await api.post("/api/v1/demo/cases/" + id + "/commands", {
          headers: { Origin: "http://127.0.0.1:8000", "X-Demo-Command": "synthetic-only" },
          data: {
            role: "manager",
            operation,
            expected_version,
            command_key: "operator-training-" + operation,
            ...(operation === "assign" ? { owner: "demo-operator" } : {}),
          },
        });
        expect(r.ok(), await r.text()).toBeTruthy();
      }
      await page.setViewportSize({ width: 1440, height: 1080 });
      await page.goto("/#/library");
      await page.getByLabel("Equipment", { exact: true }).selectOption("DEMO-03");
      const library = page.getByRole("region", { name: "Training library" });
      let sent = 0;
      page.on("request", (r) => {
        if (r.url().endsWith("/studio/revisions")) sent++;
      });
      await library.getByLabel("Training workbook").setInputFiles({
        name: "other.xlsx",
        mimeType: "application/octet-stream",
        buffer: Buffer.from("other"),
      });
      await library.getByText("Stage revision").click();
      await expect(library).toContainText("No file was sent");
      expect(sent).toBe(0);
      const sample = await api.get("/api/v1/studio/sample.xlsx?revision=true");
      await library.getByLabel("Training workbook").setInputFiles({
        name: "revision.xlsx",
        mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        buffer: await sample.body(),
      });
      await library.getByText("Stage revision").click();
      await expect(library).toContainText("Version 1 · pending");
      await page.getByLabel("Demo persona").selectOption("reviewer");
      await library.getByText("approve v1").click();
      await expect(library).toContainText("Version 1 · approved");
      await page.getByLabel("Demo persona").selectOption("manager");
      await library.getByText("publish v1").click();
      await expect(library).toContainText("Published v1");
      await library.screenshot({ path: "test-results/screenshots/revision.png" });
      await page.goto("/#/studio");
      const panel = page.getByRole("region", { name: "Operator console" });
      const click = (name: string) => panel.getByRole("button", { name, exact: true }).click();
      await click("Diagnose");
      await panel.getByLabel("Measured case").selectOption(id);
      await panel.getByLabel("Observed tag and channel").selectOption("1-D-A");
      await panel.getByLabel("Reported event").selectOption("Restart");
      await click("Confirm and begin review");
      await expect(panel).toContainText("Edition 1");
      await click("Physical defect confirmed");
      await expect(panel.getByLabel("Evidence reference")).toBeVisible();
      await click("Pause");
      await expect(panel).toContainText("Review paused");
      await panel.locator(".st-lines button").last().click();
      await expect(panel.getByLabel("Measured case")).toHaveValue("");
      await panel.locator(".st-lines button").nth(2).click();
      await expect(panel.getByLabel("Measured case")).toHaveValue(id);
      await click("Resume review");
      await expect(panel.getByLabel("Evidence reference")).toBeVisible();
      await panel.getByLabel("Evidence reference").fill("Sample review");
      await panel.getByLabel("Update reported event").selectOption("Batch change");
      await expect(panel.getByText("Record supporting evidence")).toBeDisabled();
      await click("Reassess evidence");
      await expect(panel).toContainText("Batch change · Edition 1");
      await panel.getByLabel("Operator question").fill("Why this check?");
      await panel.getByLabel("Operator question").press("Enter");
      await expect(panel.locator(".st-hero p")).toContainText("Batch change");
      await click("Focus mode");
      await page.mouse.move(0, 0);
      await page.screenshot({ path: "test-results/screenshots/session.png" });
    });
}
