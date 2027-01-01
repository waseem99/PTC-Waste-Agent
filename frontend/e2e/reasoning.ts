import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import type { Row } from "../src/factory";
import {
  reason,
  recovery,
  movement,
  watchList,
  impactLabel,
  nextCheck,
  risk,
  type State,
} from "../src/reasoning";
import { suggestRead, validatedRead } from "../src/intent";
import type { Session } from "../src/operatorModel";

const date = (i: number) => new Date(Date.UTC(2020, 0, 1, i)).toISOString();
const range = { start: date(0), end: date(6) };
function line(i: number, w: number): Row {
  const code = "DEMO-0" + i;
  const reports = Array.from({ length: 6 }, (_, n) => ({
    starts_at: date(n),
    ends_at: date(n + 1),
    report_id: code + n,
    source_id: code,
    production: n < 3 ? 100 : 200,
    waste: n < 3 ? 5 : w,
  }));
  const waste = 15 + w * 3;
  return {
    machine: { name: "Machine " + i, id: code, code },
    values: { rate: (100 * waste) / 900, production: 900, units: waste },
    k: { production: 900, waste, reports, source_ids: [code], pareto: [{ defect_id: "D-A", quantity: 3 }] },
    definition: "test",
  } as Row;
}
const rows = [line(1, 10), line(2, 8), line(3, 15), line(4, 11)];
const ctx: State = { rows, row: rows[0], range, view: "Briefing" };
test("reasoning | tie, switches, trend, partial coverage and source mismatch", () => {
  expect(movement(rows[2], range)).toMatchObject({ delta: 2.5, excess: 15 });
  expect(movement(rows[0], range)?.excess).toBe(0);
  expect(watchList(rows, range).leaders.map((a) => a.row.machine.id)).toEqual(["DEMO-03"]);
  const pick = reason("What needs attention?", ctx)!;
  expect(pick.row.machine.id).toEqual("DEMO-03");
  expect(reason("yes", { ...ctx, ...pick })?.view).toBe("Diagnose");
  expect(reason("What about line four?", { ...ctx, ...pick })?.text).toContain("5.5%");
  const tied = reason("show alerts", { ...ctx, rows: [...rows.slice(0, 3), line(4, 15)] })!;
  expect(tied.choices).toHaveLength(2);
  expect(reason("yes", { ...ctx, ...tied })?.text).toContain("Choose one");
  expect(reason("diagnose machine 2 and 4", ctx)?.choices).toHaveLength(2);
  expect(reason("diagnose line 7", ctx)?.text).toContain("identify");
  expect(reason("how much did we save?", ctx)?.text).toContain("cannot claim");
  const partial = line(1, 15);
  partial.k!.reports[0].source_id = "unknown";
  expect(movement(partial, range)).toBeUndefined();
  expect(reason("what needs attention", { ...ctx, rows: [partial, rows[2]] })?.text).toContain("withheld");
  expect(reason("Why did waste increase on machine 2?", ctx)?.text).toContain("cannot confirm");
  expect(reason("Is line 3 waste at 99%?", ctx)?.text).toContain("does not match");
  expect(reason("evidence", { ...ctx, ...pick })?.text).toContain("15/300");
  expect(reason("why?", { ...ctx, topic: "loss" })?.view).toBe("Categories");
  expect(reason("save", ctx)?.text).toContain("No changes made");
  expect(recovery([partial], range, 10)).toBeUndefined();
  expect(risk([partial], range)).toContain("Insufficient");
  expect(reason("what changed today?", ctx)?.text).toContain("historical");
  expect(
    impactLabel({
      report: "a",
      reports: ["a", "b"],
      before_production: 200,
      before_waste: 20,
      production: 500,
      waste: 25,
      units: 25,
      recurring: true,
      action: "A",
    }),
  ).toContain("25 fewer");
  expect(nextCheck({ pinned: null } as Session)).toContain("withdrawn");
});
test("reasoning | constrained model returns one read without extra fields and times out safely", async () => {
  let closed = 0;
  const provide = (raw: string) => ({
    availability: async () => "available",
    create: async () => ({
      prompt: async () => raw,
      destroy: () => {
        closed++;
      },
    }),
  });
  expect(await suggestRead("summary", provide('{"intent":"report"}'))).toBe("report");
  for (const raw of [
    '{"intent":"approve"}',
    '{"intent":"report","value":4}',
    '{"intent":"report","intent":"report"}',
    '{"intent":"cases"}',
    '{"intent":"report","url":"elsewhere"}',
    "report",
    null,
  ])
    expect(validatedRead(raw, "summary")).toBeUndefined();
  expect(
    await suggestRead("summary", { ...provide(""), availability: () => new Promise(() => {}) }, 10),
  ).toBeUndefined();
  expect(closed).toBe(1);
  for (const command of [
    "confirm",
    "approve case",
    "submit",
    "ignore evidence",
    "reset",
    "delete",
    "override",
    "set speed",
    "shut down",
    "record an action",
    "assign operator",
    "rule out hypothesis",
    "skip checks",
    "release product",
    "apply change",
    "close this case",
  ]) {
    expect(reason(command, ctx)?.text).toContain("No changes made");
  }
});
test("reasoning | inspect a different component, ask follow-ups, voice interrupt and return to line", async ({
  page,
}) => {
  mkdirSync("test-results/screenshots", { recursive: true });
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await page.addInitScript(() => {
    const w = window as any;
    class Local {
      processLocally = false;
      start() {
        if (!this.processLocally) throw Error();
        (this as any).onresult({ results: [[{ transcript: "what changed" }]] });
        (this as any).onend();
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: Local });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: class {} });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [
          { localService: true, lang: "en-GB" },
          { localService: true, lang: "en-US" },
        ],
        speak: (msg: any) => {
          w.voice = msg;
          msg.onstart?.();
        },
        cancel: () => {
          w.stopped = true;
        },
      },
    });
    Object.defineProperty(window, "LanguageModel", {
      value: {
        availability: async () => "available",
        create: async () => ({ prompt: async () => '{"intent":"report","answer":"999%"}', destroy() {} }),
      },
    });
  });
  await page.setViewportSize({ width: 1440, height: 1080 });
  await page.goto("/#/studio");
  const p = page.getByRole("region", { name: "Operator console" });
  const input = p.getByLabel("Operator question");
  const ask = async (q: string) => {
    await input.fill(q);
    await input.press("Enter");
  };
  const say = p.locator(".st-hero p");
  await p.getByLabel("On-device intent model").check();
  await ask("Summarize these results");
  await expect(say).not.toContainText("999%");
  await expect(p.locator(".st-thread article")).toHaveCount(1);
  await p.getByRole("button", { name: "Focus mode" }).click();
  await expect(
    p.getByRole("region", { name: "Early warnings" }).or(p.locator(".studio-split")),
  ).toBeVisible();
  await p.getByRole("button", { name: "Briefing", exact: true }).click();
  await page.screenshot({ path: "test-results/screenshots/watch.png" });
  await ask("What changed on line 3?");
  await expect(say).toContainText("Machine 3");
  await ask("What about line four?");
  await expect(say).toContainText("Machine 4");
  await ask("yes");
  await expect(p.getByLabel("Measured case")).toBeVisible();
  await p.getByLabel("Observed tag and channel").selectOption("1-D-A");
  await p.locator('[aria-label="Explore Output"]').press("Enter");
  await expect(p).toContainText("Output · exploration only");
  await expect(p.getByLabel("Observed tag and channel")).toHaveValue("1-D-A");
  await page.screenshot({ path: "test-results/screenshots/explore.png" });
  await ask("back to waste agent");
  await expect(say).toContainText("Machine 4");
  await p.getByLabel("Voice follow-ups").check();
  await expect(input).toHaveValue("what changed");
  await input.press("Enter");
  await expect(p.getByLabel("Stop voice")).toBeVisible();
  await page.evaluate(() => {
    (window as any).voice.onend({ type: "end" });
  });
  await expect(input).toHaveValue("what changed");
  await input.press("Enter");
  await p.getByLabel("Stop voice").click();
  await expect(p.getByLabel("Voice follow-ups")).not.toBeChecked();
  await ask("diagnose line 1 and 4");
  await expect(say).toContainText("Which line");
  await ask("yes");
  await expect(say).toContainText("Choose one");
  await ask("haan");
  await expect(say).toContainText("Choose one");
  await p.getByRole("button", { name: "Choose Machine 4" }).click();
  await expect(p.getByLabel("Measured case")).toBeVisible();
  await ask("clear conversation");
  await expect(p.locator(".st-thread")).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("reasoning | rising line prompts, time-based refresh and stale evidence hold", async ({ page }) => {
  mkdirSync("test-results/screenshots", { recursive: true });
  await page.clock.install();
  let late = 15;
  await page.route("**/api/v1/kpis?**", async (route) => {
    const res = await route.fetch();
    const p = await res.json();
    const id = new URL(route.request().url()).searchParams.get("equipment_id");
    if (!id || !res.ok()) return route.fulfill({ response: res });
    const waste = id === "DEMO-04" ? late : id === "DEMO-01" ? 12 : 10;
    const reports = Array.from({ length: 16 }, (_, i) => ({
      starts_at: date(i),
      ends_at: date(i + 1),
      report_id: id + i,
      source_id: id,
      production: 200,
      waste: i < 13 ? 10 : waste,
    }));
    const w = 130 + 3 * waste;
    await route.fulfill({
      response: res,
      json: {
        ...p,
        reports,
        waste: w,
        production: 3200,
        complete: true,
        valid_counts: true,
        warnings: [],
        source_ids: [id],
        waste_percent: (100 * w) / 3200,
        pareto: [],
        definition: "fixture",
      },
    });
  });
  await page.setViewportSize({ width: 1440, height: 1050 });
  await page.goto("/#/studio");
  const panel = page.getByRole("region", { name: "Operator console" });
  await panel.getByLabel("Focus mode").click();
  const signals = panel.getByRole("region", { name: "Early warnings" });
  await expect(signals).toContainText("Priority · Machine 4");
  await page.mouse.move(0, 0);
  await page.screenshot({ path: "test-results/screenshots/rising-lines.png" });
  await panel.getByRole("button", { name: "What needs attention?" }).click();
  await expect(panel.locator(".st-hero p")).toContainText("15 more waste units");
  late = 10;
  await page.clock.fastForward(61000);
  await expect(panel).toContainText("Source data changed");
  await panel.getByLabel("Operator question").fill("yes");
  await panel.getByLabel("Operator question").press("Enter");
  await expect(panel.locator(".st-hero p")).toContainText("Refresh the changed window");
  await panel.getByRole("button", { name: "Refresh snapshot" }).click();
  await expect(signals).toContainText("Priority · Demo machine");
  // The refresh fans out to every line. Drain the remaining requests before
  // Playwright tears down this page and advances to the next benchmark.
  await page.unrouteAll({ behavior: "wait" });
});
