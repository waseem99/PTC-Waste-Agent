import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function show(page: Page) {
  await page.goto("/#/studio");
  await expect(button(page, "All tools")).toBeVisible();
}
async function ask(page: Page, q: string) {
  await page.getByLabel("Ask the assistant").fill(q);
  await button(page, "Send").click();
}
test("An idle breach hands off once without starting a case", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  await show(page);
  // The local briefing completes before the ten seconds of idle time begin.
  await expect(page.getByText(/Quality in \d+s/)).toBeVisible({
    timeout: 40000,
  });
  await expect(page.locator(".subtitle")).toHaveCount(0);
  if (process.env.LOCAL_VIEW_REVIEW !== "1") {
    mkdirSync("test-results/screenshots", { recursive: true });
    await page.screenshot({ path: "test-results/screenshots/shift-auto.png" });
  }
  await expect(page.getByLabel("Defect diagnosis")).toBeVisible({
    timeout: 16000,
  });
  await expect(page.locator(".uc.command")).toHaveAttribute(
    "data-agent",
    "Quality",
  );
  await expect(page.getByLabel("Defect diagnosis")).toContainText(
    "2 above target",
  );
  await button(page, "Review manually").click();
  await expect(
    page.getByRole("dialog", { name: "Technical check" }),
  ).toBeVisible();
  await expect(page.getByLabel("Machine", { exact: true })).toHaveValue(
    "DEMO-03",
  );
  await expect(
    page.getByRole("region", { name: "Operator conversation" }),
  ).toHaveAttribute("data-agent", "Technical");
  await expect(page.getByText(/checked the Action Library/)).toBeVisible();
  await button(page, "← Back").click();
  await expect(page.getByText(/Quality in \d+s/)).toHaveCount(0);
  expect(writes).toEqual([]);
});
test("Monitoring follows the operator without taking over a comparison or draft", async ({
  page,
}) => {
  await show(page);
  await ask(page, "Show me current waste of all LINE lines");
  const watch = page.getByRole("region", { name: "Shift watch" });
  await expect(watch).toContainText("LINE3");
  await expect(watch).toContainText("D-A");
  await page.getByLabel("Ask the assistant").fill("Keep this draft");
  await expect(page.getByLabel("Line waste comparison")).toBeVisible();
  await expect(page.getByText(/Quality in \d+s/)).toHaveCount(0);
  await expect(page.getByLabel("Ask the assistant")).toHaveValue(
    "Keep this draft",
  );
  if (process.env.LOCAL_VIEW_REVIEW !== "1") {
    mkdirSync("test-results/screenshots", { recursive: true });
    await page.screenshot({
      path: "test-results/screenshots/shift-monitor.png",
    });
  }
  await button(page, "All tools").click();
  const global = page.getByRole("button", { name: /Open shift alerts/ });
  await expect(global).toBeVisible();
  await button(page, "Workspace").click();
  await expect(global).toBeVisible();
  await global.click();
  await expect(page.getByLabel("Defect diagnosis")).toBeVisible();
  await button(page, "Review manually").click();
  await expect(
    page.getByRole("dialog", { name: "Technical check" }),
  ).toBeVisible();
});

import { advance, suggest, type Track } from "../src/incidents";
import type { State } from "../src/ReferenceReview";
test("A gap, duplicate, old report, threshold change or recurrence cannot close an incident", () => {
  const row = (
    previous: Track | undefined,
    hour: number,
    high: boolean,
    limit = 4,
  ) =>
    advance(
      previous,
      {
        end: hour * 3600000,
        limit,
        critical: false,
        start: "early",
        defect: "",
      },
      high,
    );
  const high = row(undefined, 10, true);
  const first = row(high, 11, false);
  expect(first.phase).toBe("checking");
  expect(row(first, 11, false)).toEqual(first);
  expect(row(first, 10, false)).toEqual(first);
  expect(row(first, 13, false).phase).toBe("checking");
  expect(row(first, 12, false, 5).phase).toBe("checking");
  const good = row(first, 12, false);
  expect(good.phase).toBe("recovered");
  const returned = row(good, 13, true);
  expect(returned.serial).toBe(high.serial + 1);
  expect(returned.phase).toBe("high");
  expect(row(returned, 14, true).serial).toBe(returned.serial);
});
test("Defect matching stays scoped, explicit and conflict aware", () => {
  const rows = [1, 2].map((channel) => ({
    machines: ["LINE3"],
    channel,
    family: "Sample Issue",
    flags: [],
  })) as State["book"]["rows"];
  const select = (
    name: string,
    channels: number[] = [],
    hold = false,
    machine = "LINE3",
  ) =>
    suggest(
      rows,
      machine,
      name,
      channels.map((n) => ({ tag: name, channel: "Channel " + n })),
      hold,
    );
  expect(select("sample-issue")).toEqual({
    channel: 0,
    family: "Sample Issue",
  });
  expect(select("sample issue", [2])).toEqual({
    channel: 2,
    family: "Sample Issue",
  });
  expect(select("channel 2 sample issue")).toEqual({
    channel: 2,
    family: "Sample Issue",
  });
  expect(select("sample issue", [1, 2])).toBeUndefined();
  expect(select("sample issue", [1], true)).toBeUndefined();
  expect(select("sample issue", [2], false, "LINE1")).toBeUndefined();
  expect(select("sample")).toBeUndefined();
  expect(select("sample issue", [3])).toBeUndefined();
  rows[0].flags.push("channel difference");
  expect(select("sample issue", [1])).toBeUndefined();
});

// Simulate successive published cutoffs. Keep all changes local to the page.
test("Quality can lead a handover, preselect a supported route and recover with two distinct updates", async ({
  page,
}) => {
  let hour = 4;
  let spike = true;
  const iso = (minutes: number) =>
    new Date(Date.UTC(2020, 0, 1, 10, minutes)).toISOString();
  const rows = (id: string) =>
    Array.from({ length: hour }, (_, i) => ({
      id: id + "-" + i,
      source: "fixture-" + id,
      at: iso(60 * i),
      tags: ["Sample issue"],
    }));
  const events = (id: string) =>
    Array.from({ length: hour * 4 }, (_, i) => ({
      start: iso(15 * i),
      defects: {
        "Sample issue": id === "DEMO-02" && spike && i >= 12 ? 10 : 1,
      },
    }));
  const totals = (id: string) => ({
    "Sample issue": events(id).reduce(
      (n, x) => n + x.defects["Sample issue"],
      0,
    ),
  });
  let reads = 0;
  await page.route("**/api/v1/studio/team?*", async (r) => {
    const team = await (await r.fetch()).json();
    for (const id of Object.keys(team.lines)) {
      const l = team.lines[id];
      Object.assign(l, {
        start: iso(0),
        end: iso(hour * 60),
        state: "normal",
        rate: 2,
        production: 100 * hour,
        waste: 2 * hour,
        remaining: 8 - hour,
        reports: rows(id),
        quality: {
          counts: totals(id),
          matches: [
            { tag: "Sample issue", report: rows(id).at(-1)!.id, stop: false },
          ],
        },
        paths: [
          { tag: "Sample issue", channel: "Channel 1", component: "Indicator" },
        ],
      });
      l.decision.hold = null;
    }
    await r.fulfill({ json: team });
  });
  await page.route("**/api/v1/kpis?*", async (r) => {
    const params = new URL(r.request().url()).searchParams;
    if (params.get("start") !== iso(0)) return r.continue();
    const id = params.get("equipment_id")!;
    const reports = rows(id).map((row, i) => ({
      report_id: row.id,
      source_id: row.source,
      starts_at: row.at,
      ends_at: iso(60 * (i + 1)),
      production: 100,
      waste: 2,
    }));
    await r.fulfill({
      json: {
        complete: true,
        production: hour * 100,
        waste: hour * 2,
        waste_percent: 2,
        reports,
        source_ids: [],
        warnings: [],
      },
    });
  });
  await page.route("**/api/v1/quality?*", async (r) => {
    const params = new URL(r.request().url()).searchParams;
    if (params.get("start") !== iso(0)) return r.continue();
    const id = params.get("equipment_id")!;
    const result = await (await r.fetch()).json();
    Object.assign(result.quality, {
      observations: hour * 4,
      intervals: events(id),
      defect_quantities: totals(id),
    });
    await r.fulfill({ json: result });
    reads++;
  });
  await show(page);
  const home = page.getByRole("region", { name: "Operator conversation" });
  await expect(home.getByRole("alert")).toContainText("Quality · LINE2");
  await expect(page.getByText(/Quality in \d+s/)).toBeVisible({
    timeout: 40000,
  });
  await expect(home).toHaveAttribute("data-panel", "quality", {
    timeout: 16000,
  });
  await button(page, "Investigate quality").click();
  await expect(
    home.getByRole("dialog", { name: "Technical check" }),
  ).toBeVisible({ timeout: 21000 });
  await expect(
    home.getByText(/Suggested · Sample issue · Channel 1/),
  ).toBeVisible();
  await button(page, "Check it with me").click();
  await expect(button(page, "Confirm · Sample issue")).toBeVisible();
  await button(page, "Choose manually").click();
  await expect(button(page, "Channel 2")).toBeVisible();
  await ask(page, "Send Waste Agent");
  const publish = async (n: number, high = false) => {
    const start = reads;
    hour = n;
    spike = high;
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect.poll(() => reads).toBeGreaterThanOrEqual(start + 4);
  };
  await publish(5);
  await expect(home).toContainText("Recovery 1/2");
  await publish(5);
  await expect(home).toContainText("Recovery 1/2");
  await publish(6);
  await expect(home).toContainText("Back on target");
  await expect(home).toHaveAttribute("data-state", "resolved");
  await publish(7, true);
  await expect(home.getByRole("alert")).toContainText("Quality · LINE2");
  await expect(home).toHaveAttribute("data-state", "calm");
  await button(page, "Dismiss alert").click();
  await expect(page.getByText(/Quality in \d+s/)).toHaveCount(0);
});
