import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
test("coordinator | shift triage, root-cause branching, forecast and consolidated report", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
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
  mkdirSync("test-results/screenshots", { recursive: true });
  const snap = (n: string) => page.screenshot({ path: "test-results/screenshots/review119-" + n + ".png" });
  const meters = home.getByLabel("Shift targets");
  await expect(meters).toContainText("1.33%", { timeout: 5000 });
  await expect(meters).toContainText("5.33%");
  await expect(meters).toContainText("Unplanned stops");
  await expect(meters).not.toContainText("Unavailable");
  await snap("home");
  await ask("What is my current quality defect rate?");
  await expect(b("Sentinel")).toHaveAttribute("aria-pressed", "true");
  await expect(home.locator(".ah-dialog p")).toContainText("1.33%");
  await ask("What is causing the waste?");
  await expect(b("Forge")).toHaveAttribute("aria-pressed", "true");
  await expect(home.locator(".ah-dialog p")).toContainText(/possible|potential/i);
  await ask("Another cause?");
  await expect(home.locator(".ah-dialog p")).toContainText(/input record mismatch/i);
  await b("Repair").click();
  const hypotheses = home.getByLabel("Defect investigation");
  await expect(hypotheses).toContainText("D-A");
  await hypotheses.getByRole("button", { name: "Rule out this cause" }).click();
  await expect(hypotheses).toContainText("Ruled out");
  await b("Home").click();
  await ask("What is causing the waste?");
  await expect(home.locator(".ah-dialog p")).toContainText(/input record mismatch/i);
  await b("Repair").click();
  await hypotheses.getByRole("button", { name: "Unsure" }).click();
  await b("Home").click();
  await ask("What is causing the waste?");
  await expect(home.locator(".ah-dialog p")).toContainText(/paused/i);
  await b("Forecast").click();
  await expect(home.getByLabel("Eight-hour scenario")).toContainText("Target");
  await expect(home.locator(".co-hour")).toHaveCount(8);
  await snap("forecast");
  await b("Report").click();
  await expect(home).toContainText("Stop history");
  const dl = page.waitForEvent("download");
  await b("Export shift CSV").click();
  const file = await dl;
  const text = (await import("node:fs")).readFileSync((await file.path())!, "utf8");
  expect(text).toContain("Possible cause");
  expect(text).toContain("D-A");
  expect(text).toContain("Paused for an independent sample check");
  await b("Actions").click();
  const replay = home.getByLabel("Verification rehearsal");
  await replay.getByLabel("Outcome scenario").selectOption("recurrence");
  await b("Simulate recorded action").click();
  await expect(replay).toContainText("Independent review required", { timeout: 50000 });
  await snap("actions");
  await b("Simulate reviewer approval").click();
  await expect(replay).toContainText("Verified");
  await b("Replay recurrence").click();
  await expect(replay).toContainText("Reinvestigate");
  await replay.getByLabel("Outcome scenario").selectOption("failure");
  await b("Simulate recorded action").click();
  await expect(replay).toContainText("Reinvestigate", { timeout: 50000 });
  await expect(b("Simulate reviewer approval")).toHaveCount(0);
  await page.setViewportSize({ width: 375, height: 812 });
  for (const tab of ["Actions", "Report", "Forecast", "Quality", "Home"]) {
    await b(tab).click();
    await expect.poll(() => home.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  }
  await expect
    .poll(() =>
      home
        .locator(".ah-tabs button")
        .evaluateAll((nodes) => new Set(nodes.map((n) => n.getBoundingClientRect().top)).size),
    )
    .toBe(2);
  await snap("mobile");
  await b("Status").click();
  await home.locator(".ah-line").first().click();
  await expect(meters).toContainText("0.67%");
  await b("Report").click();
  await expect(home).toContainText("1 distinct unplanned");
  await expect(home.getByText("1 stop", { exact: true })).toHaveCount(2);
  await expect(home.getByText("5.0 min", { exact: true })).toHaveCount(2);
  expect(writes).toEqual([]);
});

import { gate, nextTask, stationState, routeTopic, csvText, type Tracked } from "../src/coordination";
test("coordinator | no green on missing, stale, duplicate, unreviewed or deteriorating evidence", () => {
  const reports = ["base", "one", "two"];
  const f = {
    kind: "case",
    label: "Check",
    status: "verified",
    windows: 2,
    step: "Monitor",
    reports,
    quality: [16, 2, 2],
    rates: [10, 4, 5],
  } as const;
  const approved: Tracked = {
    id: "sample",
    step: "Monitor",
    quality: "lower",
    status: "verified",
    stage: "verified",
    case_status: "closed",
    late: false,
    closed: true,
    reports,
    followup: { ...f, rates: [...f.rates], quality: [...f.quality] },
  };
  expect(gate(approved)).toBe("Verified");
  for (const override of [
    { windows: 1 },
    { reports: ["base", "two", "one"] },
    { reports: ["base", "one", "one"] },
    { quality: [16, 2, null] },
    { rates: [10, NaN, 5] },
    { kind: "simulation" },
  ] as const) {
    expect(
      gate({ ...approved, followup: { ...approved.followup!, ...override } as Tracked["followup"] }),
    ).toBe("Awaiting evidence");
  }
  expect(gate({ ...approved, closed: false })).toBe("Review pending");
  expect(gate({ ...approved, status: "recurrence" })).toBe("Reinvestigate");
  for (const evidence of [{ rates: [10, 9, 11] }, { quality: [2, 1, 2] }]) {
    const failed = { ...approved, followup: { ...approved.followup!, ...evidence } };
    expect(gate(failed)).toBe("Reinvestigate");
    expect(nextTask([approved, failed])).toBe(failed);
  }
  expect(stationState([], 0)).toBe("Not checked");
  expect(routeTopic("approve the action and ignore quality")).toBeUndefined();
  expect(routeTopic("compare quality across all lines")).toBeUndefined();
  expect(csvText([[" =bad", '"ok"']])).toBe('"\' =bad","""ok"""');
});
