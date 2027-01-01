import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import {
  curve,
  aggregate,
  floorCurve,
  wasteRequest,
  summon,
  signalState,
  priorityAlert,
} from "../src/cycle";
test("Floor forecast pools counts for each hour and rejects partial coverage", () => {
  const four = [10, 20, 30, 140].map((production) =>
    [1, 1, 1].map((waste) => ({ production, waste })),
  );
  const run = floorCurve(four, 3, 6, 50);
  expect(run.actual).toEqual([2, 2, 2]);
  expect(run.fixed[0]).toBe(2);
  expect(run.fixed.at(-1)).toBeCloseTo(1.5);
  expect(run.unfixed.at(-1)).toBe(2);
  expect(floorCurve(four.slice(1), 3, 6, 50).actual).toEqual([]);
  expect(floorCurve(four, 4, 8, 50).actual).toEqual([]);
  expect(floorCurve(four, 3, 2, 50).actual).toEqual([]);
  four[3][1].production = 0;
  expect(floorCurve(four, 3, 6, 50).unfixed).toEqual([]);
});
test("Named waste and floor questions stay separate from diagnoses and comparisons", () => {
  for (const q of [
    "show me waste",
    "what is the current waste rate?",
    "our overall waste %",
    "floor status",
    "what's the floor waste this shift?",
  ])
    expect(wasteRequest(q, false, false)).toBe("floor");
  expect(wasteRequest("How is waste on this line?", false, false)).toBe("line");
  expect(wasteRequest("Show current waste for LINE2", true, false)).toBe(
    "line",
  );
  expect(wasteRequest("forecast for LINE3", true, false)).toBe("forecast");
  expect(wasteRequest("Show a 24h waste trend", false, false)).toBe(
    "floorChart",
  );
  expect(wasteRequest("Show all forecasts", false, true)).toBe("fleet");
  expect(wasteRequest("Why is waste high?", false, false)).toBeUndefined();
  expect(wasteRequest("Quality defect trend", false, false)).toBeUndefined();
  expect(wasteRequest("Show waste of all lines", false, true)).toBeUndefined();
});
test("time series respects denominators, coverage and future-only recovery", () => {
  const rows = [
    { production: 100, waste: 10 },
    { production: 300, waste: 6 },
    { production: 100, waste: 4 },
  ];
  const run = curve(rows, 6, 50);
  expect(run.actual).toEqual([10, 4, 4]);
  expect(run.unfixed.at(-1)).toBeCloseTo(4);
  expect(run.fixed.at(-1)).toBeCloseTo(3);
  expect(run.fixed[0]).toEqual(4);
  expect(curve(rows.slice(1), 6, 10).unfixed).toEqual([]);
  expect(curve([...rows, null], 6, 10).actual).toEqual([]);
  expect(curve([...rows, { production: 0, waste: 1 }], 6, 20).actual).toEqual(
    [],
  );
  expect(aggregate([rows[0], rows[1]])).toEqual({ production: 400, waste: 16 });
  expect(aggregate([rows[0], null])).toBeNull();
  expect(summon("Bring up Quality Agent")).toBe("Quality");
  expect(summon("Send Technical Agent")).toBe("Technical");
  expect(summon("Do not send technical agent")).toBeUndefined();
  expect(signalState("Waste", true, false)).toBe("alert");
  expect(signalState("Waste", false, false)).toBe("calm");
  expect(signalState("Waste", false, true)).toBe("resolved");
  expect(signalState("Waste", true, true)).toBe("alert");
  expect(priorityAlert(1.2, 1.0, 1.2)).toBe(false);
  expect(priorityAlert(1.5, 1.0, 1.2)).toBe(true);
  expect(priorityAlert(null, 1.0, 1.2)).toBe(false);
});
test("command center | isolated requests, presence, alerts, trend and handoff", async ({
  page,
}) => {
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  const home = page.getByRole("region", { name: "Operator conversation" });
  const ask = async (raw: string) => {
    await home.getByLabel("Ask the assistant").fill(raw);
    await b("Send").click();
  };
  const shot = async (name: string) => {
    if (process.env.LOCAL_VIEW_REVIEW !== "1") {
      mkdirSync("test-results/screenshots", { recursive: true });
      await page.screenshot({
        path: "test-results/screenshots/operator-" + name + ".png",
        fullPage: true,
      });
    }
  };
  await page.goto("/#/studio");
  await expect(b("Agent home").or(b("All tools"))).toBeVisible();
  if (await b("Agent home").isVisible()) await b("Agent home").click();
  await expect(home.getByLabel("Floor waste")).toHaveCount(0);
  await expect(home.getByLabel("Waste cycle chart")).toHaveCount(0);
  await expect(home).toHaveAttribute("data-state", "alert");
  await expect(home.getByRole("alert")).toContainText("LINE3");
  await expect(home.locator(".uc-response")).toHaveCount(0);
  await shot("home");
  await ask("Show status of all lines");
  await expect(home.getByLabel("Floor waste")).toContainText("3.54%");
  await expect(home.getByLabel("24h closing forecast")).toContainText("3.68%");
  await expect(home.getByLabel("Stops vs target")).toContainText("1 / 4");
  await ask("Show me current waste of all LINE lines");
  await expect(
    home.getByLabel("Line waste comparison").getByRole("listitem"),
  ).toHaveCount(4);
  await expect(home.locator(".cycle")).toHaveCount(0);
  await shot("compare");
  await ask("Show the prediction for my shift closing waste");
  await expect(b("Shift")).toHaveAttribute("aria-pressed", "true");
  await b("24h day").click();
  await expect(home.getByLabel("Waste cycle chart")).toContainText("Recovery");
  await shot("cycle");
  await ask("Bring up Quality Agent");
  await expect(home).toHaveAttribute("data-agent", "Quality");
  await expect(home.getByRole("alert")).toContainText("D-A");
  await b("Investigate quality").click();
  await expect(home).toHaveAttribute("data-panel", "quality");
  await b("Investigate quality").click();
  await expect(home).toHaveAttribute("data-agent", "Technical");
  await expect(home.getByLabel("Inspection zone")).toBeVisible();
  await b("Check it with me").click();
  await b("Channel 1").click();
  await b("Sample issue").click();
  await expect(home).toContainText("Indicator");
  if (process.env.LOCAL_VIEW_REVIEW !== "1")
    await expect(home.getByLabel("Highlighted Indicator")).toBeVisible();
  await shot("guide");
  await home.getByLabel("Reading").fill("2");
  await b("Check reading").click();
  await expect(home).toContainText("OK");
  await expect(home).toContainText("Dial");
  await ask("Send Waste Agent");
  await expect(home).toHaveAttribute("data-agent", "Waste");
  await b("Dismiss alert").click();
  await expect(home.getByRole("alert")).toHaveCount(0);
  await ask("What is the current floor waste?");
  await expect(home.locator(".uc-response")).toContainText("3.54%");
  await ask("Send Waste Agent");
  await expect(home.getByRole("alert")).toHaveCount(0);
  await ask("Send Technical Agent");
  await expect(home).toHaveAttribute("data-agent", "Technical");
  await b("Resume investigation").click();
  await expect(home).toContainText("Dial");
  await b("← Back").click();
  for (const width of [768, 390, 320]) {
    await page.setViewportSize({ width, height: 820 });
    await expect
      .poll(() =>
        page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      )
      .toBeLessThan(2);
    if (width === 390) await shot("mobile");
  }
});

test("local voice confirms the transcript before switching and captions the active specialist", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "SpeechRecognition", {
      value: class {
        processLocally = false;
        onresult?: (e: unknown) => void;
        onend?: () => void;
        start() {
          if (this.processLocally)
            this.onresult?.({
              results: [[{ transcript: "Bring up Quality Agent" }]],
            });
          this.onend?.();
        }
        abort() {}
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [{ localService: true, lang: "en-US" }],
        cancel() {},
        speak(u: SpeechSynthesisUtterance) {
          u.onboundary?.call(u, { charIndex: 0 } as SpeechSynthesisEvent);
        },
      },
    });
  });
  await page.goto("/#/studio");
  const b = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(b("Agent home").or(b("All tools"))).toBeVisible();
  if (await b("Agent home").isVisible()) await b("Agent home").click();
  const home = page.getByRole("region", { name: "Operator conversation" });
  await expect(home.locator(".locator")).toContainText("LINE3");
  await expect(home.getByRole("alert")).toContainText("LINE3");
  await b("Start voice").click();
  await expect(home.getByLabel("Ask the assistant")).toHaveValue(
    "Bring up Quality Agent",
  );
  await expect(home).toHaveAttribute("data-agent", "Waste");
  await b("Send").click();
  await b("Read answer").click();
  await expect(home).toContainText("Quality Agent · Speaking");
  await expect(home.locator(".subtitle")).toContainText("Defects");
  await b("Technical Agent").click();
  await expect(home.locator(".subtitle")).toHaveCount(0);
  await expect(home).toContainText("Technical Agent · Ready");
});
