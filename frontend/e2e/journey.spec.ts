import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const ask = async (p: Page, text: string) => {
  await p.getByLabel("Ask the assistant").fill(text);
  await button(p, "Send").click();
};
async function shot(p: Page, n: string) {
  if (process.env.LOCAL_VIEW_REVIEW === "1") return;
  mkdirSync("test-results/screenshots", { recursive: true });
  await p.screenshot({
    path: "test-results/screenshots/journey-" + n + ".png",
    animations: "disabled",
    fullPage: true,
  });
}

test("Connection speaks once, captions advance by word and returning Home stays quiet", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const recorded: SpeechSynthesisUtterance[] = [];
    Object.defineProperty(window, "utterances", { value: recorded });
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
          recorded.push(u);
          u.onstart?.call(u, {} as SpeechSynthesisEvent);
        },
      },
    });
  });
  await p.goto("/#/studio");
  const cue = p.locator(".subtitle");
  await expect(cue).toContainText("Floor waste");
  await expect(cue).toContainText("3.54%");
  await expect(p.getByText(/Quality in \d+s/)).toHaveCount(0);
  await expect(cue).not.toContainText("4.29%");
  await p.evaluate(() => {
    const u = (window as any).utterances[0];
    u.onboundary({ charIndex: u.text.indexOf("4.29%") });
  });
  await expect(cue).toContainText("4.29%");
  await expect(cue).not.toContainText("Floor waste");
  await button(p, "Status").click();
  await expect(cue).toContainText("LINE3");
  await p.evaluate(() => {
    const u = (window as any).utterances[0];
    u.onboundary({ charIndex: 0 });
    u.onend();
  });
  await expect(cue).toContainText("LINE3");
  await button(p, "← Back").click();
  await expect(button(p, "Play briefing")).toBeVisible();
  await p.waitForTimeout(550);
  const spoken = await p.evaluate(() =>
    (window as any).utterances.map((s: SpeechSynthesisUtterance) => s.text),
  );
  expect(spoken).toHaveLength(2);
  expect(spoken[0]).toMatch(/LINE3 at 5.33%.*LINE1 at 4.29%/);
  await button(p, "Play briefing").click();
  await expect(cue).toContainText("Floor waste");
});
test("Floor briefing lists all breaches and separates scope from the active machine", async ({
  page: p,
}) => {
  await p.goto("/#/studio");
  const breaches = p.getByRole("group", { name: "Lines above waste target" });
  await expect(breaches).toContainText("LINE3");
  await expect(breaches).toContainText("LINE1");
  await expect(breaches).not.toContainText(/LINE2|LINE4/);
  await shot(p, "floor-briefing");
  await breaches.getByRole("button", { name: /LINE1/ }).click();
  await expect(p.getByLabel("Selected line status")).toContainText("4.29%");
  await ask(p, "What's the current waste?");
  await expect(p.locator(".uc-response")).toContainText("3.54%");
  await expect(p.locator(".uc-response")).not.toContainText("LINE1");
  await ask(p, "Show me the floor waste forecast");
  const floor = p.getByLabel("Waste cycle chart");
  await expect(floor).toHaveCount(1);
  await expect(floor).toContainText("Floor");
  await expect(floor).toContainText("3.68%");
  await expect(floor).toContainText("Recovery");
  await expect(floor.locator(".target-level")).toHaveCount(1);
  await button(p, "Shift").click();
  await expect(floor).toContainText("Actual 3.54%");
  await shot(p, "floor-shift");
  await p.setViewportSize({ width: 360, height: 800 });
  await expect(p.getByLabel("Machine", { exact: true })).toHaveValue("");
  await expect
    .poll(() =>
      p.locator(".uc-body").evaluate((e) => e.scrollWidth - e.clientWidth),
    )
    .toBeLessThan(2);
  await expect(floor.locator(".time-axis")).toBeInViewport({ ratio: 1 });
  await shot(p, "floor-mobile");
  await p.setViewportSize({ width: 1280, height: 800 });
  await ask(p, "Show current waste for LINE3");
  await expect(p.getByLabel("Selected line status")).toContainText("5.33%");
  await ask(p, "Show me current waste of all lines");
  await expect(
    p.getByLabel("Line waste comparison").getByRole("listitem"),
  ).toHaveCount(4);
});

test("Missing hourly evidence holds the floor while intact lines stay available", async ({
  page: p,
}) => {
  await p.route("**/api/v1/kpis?*", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("equipment_id") !== "DEMO-04") return route.continue();
    const response = await route.fetch();
    const json = await response.json();
    json.reports = json.reports.slice(1);
    await route.fulfill({ response, json });
  });
  await p.goto("/#/studio");
  await expect(p.getByLabel("Lines above waste target")).toContainText("LINE3");
  await ask(p, "What is our current waste rate?");
  await expect(p.getByLabel("Floor status")).toContainText(
    "Waiting for aligned reports",
  );
  await button(p, "Floor forecast").click();
  await expect(p.locator(".uc-panel")).toContainText(
    "Waiting for complete hourly reports",
  );
  await expect(p.getByLabel("Waste cycle chart")).toHaveCount(0);
  await ask(p, "Show LINE3 waste");
  await expect(p.getByLabel("Selected line status")).toContainText("5.33%");
});
test("One line, one turn, confirmed library check and interrupted draft", async ({
  page: p,
}) => {
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await p.goto("/#/studio");
  await expect(button(p, "Status")).toBeVisible();
  await expect(p.getByLabel("Waste cycle chart")).toHaveCount(0);
  await expect(p.locator(".locator")).toContainText("LINE3");
  await shot(p, "idle");
  await ask(p, "Show current status of line 3");
  const pane = p.getByLabel("Selected line status");
  await expect(pane).toContainText("5.33%");
  await expect(pane).toContainText("Recovery");
  await expect(pane.locator(".target-level")).toHaveCount(1);
  await shot(p, "status");
  await button(p, "LINE2").click();
  await expect(p.locator(".locator")).toContainText("LINE2");
  await expect(button(p, "Diagnose LINE2")).toBeVisible();
  await ask(p, "What about LINE3?");
  await button(p, "Diagnose LINE3").click();
  const quality = p.getByLabel("Defect diagnosis");
  await expect(quality).toContainText("2 above target");
  await expect(quality).toContainText("34 rejects");
  await expect(quality).toContainText("85.00% of rejects");
  await expect(quality).toContainText("4.53%");
  await expect(p.locator(".uc.command")).toHaveAttribute(
    "data-agent",
    "Quality",
  );
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await shot(p, "quality");
  await p
    .getByLabel("Defect and channel")
    .selectOption({ label: "Channel 1 · Sample issue" });
  await button(p, "Continue to Forge").click();
  await expect(p.locator(".uc.command")).toHaveAttribute(
    "data-agent",
    "Technical",
  );
  await expect(p.getByLabel("Inspection zone")).toBeVisible();
  expect(writes).toEqual([]);
  await button(p, "Confirm · Sample issue").click();
  const reading = p.getByRole("textbox", { name: "Reading mm" });
  await expect(reading).toBeVisible();
  await ask(p, "2 bar");
  await expect(p.locator(".uc-response")).toContainText("expects mm");
  await expect(reading).toHaveValue("");
  await ask(p, "2 mm");
  await expect(reading).toHaveValue("2");
  await expect(
    p.getByLabel("Inspection zone").locator(".focus-part"),
  ).toContainText("Indicator");
  await expect(
    p.getByLabel("Inspection zone").locator(".focus-part"),
  ).toContainText("Standard");
  await p.setViewportSize({ width: 1440, height: 1024 });
  await shot(p, "check");
  await ask(p, "What about LINE2?");
  await expect(button(p, "Diagnose LINE2")).toBeVisible();
  await ask(p, "Resume LINE3");
  await expect(reading).toHaveValue("2");
  await button(p, "Check reading").click();
  await expect(p.getByLabel("Technical check")).toContainText("OK");
  await expect(p.getByLabel("Technical check")).toContainText("Dial");
  await expect(
    p.getByLabel("Inspection zone").locator(".focus-pin"),
  ).toHaveCount(0);
  if (process.env.LOCAL_VIEW_REVIEW !== "1") {
    await expect(button(p, "Confirm component location")).toBeVisible();
    await expect(button(p, "Check reading")).toHaveCount(0);
    await button(p, "Confirm component location").click();
    await expect(button(p, "Confirm component location")).toHaveCount(0);
  }
});
test("Mobile, day scope, incomplete evidence and motion preference", async ({
  page: p,
}) => {
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.setViewportSize({ width: 390, height: 844 });
  await p.goto("/#/studio");
  await button(p, "Status").click();
  await button(p, "24h day").click();
  await expect(p.getByLabel("Selected line status")).toContainText("5.50%");
  await shot(p, "small");
  await button(p, "Diagnose LINE3").click();
  await expect(p.getByLabel("Defect diagnosis")).toContainText("110 rejects");
  await button(p, "← Back").click();
  await p.route("**/studio/diagnosis?*", (r) =>
    r.fulfill({ json: { hold: "Missing defect counts" } }),
  );
  await button(p, "Diagnose LINE3").click();
  await expect(p.getByLabel("Defect diagnosis")).toContainText(
    "Missing defect counts",
  );
  await expect(button(p, "Continue to Forge")).toHaveCount(0);
  for (const width of [320, 390, 768]) {
    await p.setViewportSize({ width, height: 810 });
    await expect
      .poll(() =>
        p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      )
      .toBeLessThan(2);
  }
});
import { practiceRoutes } from "../src/practice";
import type { State } from "../src/ReferenceReview";
test("Practice links require a scoped, matching pair and the pinned revision", () => {
  const rev = "ab".repeat(8);
  const book = {
    rev,
    rows: [1, 2].map((channel) => ({
      id: channel,
      channel,
      machines: ["LINE3"],
      family: "Sample issue",
    })),
  } as State["book"];
  expect(practiceRoutes(rev + ":1:2", book, "LINE3")["D-B"].channel).toBe(2);
  expect(practiceRoutes(rev + ":1:2", book, "LINE1")).toEqual({});
  expect(practiceRoutes(rev + ":2:1", book, "LINE3")).toEqual({});
  expect(
    practiceRoutes(rev + ":1:2", { ...book, rev: "replaced" }, "LINE3"),
  ).toEqual({});
  book.rows[1].family = "Different family";
  expect(practiceRoutes(rev + ":1:2", book, "LINE3")).toEqual({});
});
test("A unique match is editable without silently creating a case", async ({
  page: p,
}) => {
  await p.route("**/studio/diagnosis?*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.rows[0].tag = json.leader = "Channel 1 Sample issue";
    await route.fulfill({ response, json });
  });
  await p.goto("/#/studio");
  await button(p, "Status").click();
  await button(p, "Diagnose LINE3").click();
  await expect(p.locator(".route-match")).toContainText(
    "Channel 1 · Sample issue",
  );
  await shot(p, "matched");
  await button(p, "Change match").click();
  const choice = p.getByLabel("Defect and channel");
  await expect(choice).toHaveValue("");
  await choice.selectOption({ label: "Channel 2 · Sample issue" });
  await button(p, "Continue to Forge").click();
  await expect(p.getByLabel("Technical check")).toContainText("Channel 2");
  await expect(button(p, "Confirm · Sample issue")).toBeVisible();
  await expect(p.getByLabel("Reading mm")).toHaveCount(0);
});
test("Finish speaking as Quality before Forge opens, without creating a case", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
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
          setTimeout(() => u.onend?.call(u, {} as SpeechSynthesisEvent), 1050);
        },
      },
    });
  });
  await p.route("**/studio/diagnosis?*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.rows[0].tag = json.leader = "Channel 1 Sample issue";
    await route.fulfill({ json });
  });
  let writes = 0;
  p.on("request", (r) => {
    if (r.method() === "POST") writes++;
  });
  await p.goto("/#/studio");
  await button(p, "Status").click();
  await expect(p.getByLabel("Selected line status")).toContainText("5.33%");
  await button(p, "Diagnose LINE3").click();
  await expect(p.locator(".speaker-heading")).toContainText(
    "Quality Agent · Speaking",
  );
  await expect(p.locator(".subtitle")).toContainText("LINE3");
  await expect(button(p, "Change match")).toBeVisible();
  await expect(p.getByLabel("Defect and channel")).toHaveCount(0);
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await expect(button(p, "Confirm · Sample issue")).toBeVisible();
  await expect(
    p.getByRole("region", { name: "Operator conversation" }),
  ).toHaveAttribute("data-agent", "Technical");
  expect(writes).toBe(0);
});
test("A late Quality reply cannot reopen a previous machine", async ({
  page: p,
}) => {
  let finish!: () => void;
  const hold = new Promise<void>((done) => {
    finish = done;
  });
  await p.route("**/studio/diagnosis?*", async (route) => {
    const response = await route.fetch();
    await hold;
    await route.fulfill({ response });
  });
  await p.goto("/#/studio");
  await expect(button(p, "Status")).toBeVisible();
  await p.keyboard.press("/");
  await expect(p.getByLabel("Ask the assistant")).toBeFocused();
  await ask(p, "Show the current status of line 3");
  await button(p, "Mute narration").click();
  await button(p, "Diagnose LINE3").click();
  await expect(p.getByLabel("Defect diagnosis")).toContainText(
    "Checking report evidence",
  );
  await ask(p, "What about LINE2?");
  await expect(button(p, "Diagnose LINE2")).toBeVisible();
  const arrived = p.waitForResponse("**/studio/diagnosis?*");
  finish();
  await arrived;
  await expect(p.getByLabel("Defect diagnosis")).toHaveCount(0);
  await expect(p.locator(".speaker-bar")).toContainText("LINE2");
  await expect(p.locator(".speaker-bar")).not.toContainText("LINE3");
  await expect(p.getByLabel("Enable narration")).toBeVisible();
});

async function pendingReview(p: Page) {
  await p.goto("/#/studio");
  await button(p, "Status").click();
  await button(p, "Mute narration").click();
  await button(p, "Diagnose LINE3").click();
  await p
    .getByLabel("Defect and channel")
    .selectOption({ label: "Channel 1 · Sample issue" });
  await button(p, "Continue to Forge").click();
  await button(p, "Confirm · Sample issue").click();
  await expect(p.getByRole("textbox", { name: "Reading mm" })).toBeVisible();
  await ask(p, "What about LINE2?");
  await button(p, "LINE3").click();
  await button(p, "Diagnose LINE3").click();
  await p.getByRole("button", { name: /^D-B / }).click();
  await p
    .getByLabel("Defect and channel")
    .selectOption({ label: "Channel 2 · Sample issue" });
  await button(p, "Continue to Forge").click();
  await expect(p.getByLabel("Technical check")).toContainText("Channel 2");
  await ask(p, "What about LINE2?");
  await expect(button(p, "Diagnose LINE2")).toBeVisible();
}

test("Resume the unconfirmed channel instead of an older case", async ({
  page: p,
}) => {
  const writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() === "POST") writes.push(r.url());
  });
  await pendingReview(p);
  await ask(p, "Resume LINE3");
  const card = p.getByLabel("Technical check");
  await expect(card).toContainText("Signal · D-B", { timeout: 4500 });
  await expect(card).toContainText("Channel 2");
  await expect(button(p, "Confirm · Sample issue")).toBeVisible();
  await expect(p.getByLabel("Reading mm")).toHaveCount(0);
  await shot(p, "resume-proposal");
  await button(p, "← Back").click();
  await expect(p.getByRole("button", { name: /^D-B / })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(
    p.getByLabel("Defect and channel").locator("option:checked"),
  ).toHaveText("Channel 2 · Sample issue");
  expect(writes).toHaveLength(1);
});

test("Resume fails closed when the source revision changes", async ({
  page: p,
}) => {
  await pendingReview(p);
  await p.route("**/studio/diagnosis?*", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      json: { ...(await response.json()), revision: "changed" },
    });
  });
  await ask(p, "Resume LINE3");
  await expect(button(p, "Evidence changed · Review again")).toBeVisible({
    timeout: 4500,
  });
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
});

test("A silent engine cannot advance Quality to Technical", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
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
          if (u.text.includes("Channel 1"))
            setTimeout(() => u.onend?.call(u, {} as SpeechSynthesisEvent), 150);
        },
      },
    });
  });
  await p.route("**/studio/diagnosis?*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.rows[0].tag = json.leader = "Channel 1 Sample issue";
    await route.fulfill({ response, json });
  });
  await p.goto("/#/studio");
  await button(p, "Status").click();
  await button(p, "Diagnose LINE3").click();
  await expect(p.getByText(/Local playback unavailable/)).toBeVisible({
    timeout: 4600,
  });
  await expect(button(p, "Continue to Forge")).toBeVisible();
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await button(p, "Read answer").click();
  await expect(p.locator(".speaker-bar")).toContainText(
    "Quality Agent · Speaking",
  );
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await expect(p.locator(".speaker-bar")).toContainText(
    "Technical Agent · Speaking",
    { timeout: 40000 },
  );
});

test("Keep a paused Quality selection and ask which case after reload", async ({
  page: p,
}) => {
  await pendingReview(p);
  await ask(p, "Resume LINE3");
  await expect(button(p, "Confirm · Sample issue")).toBeVisible();
  await button(p, "← Back").click();
  await ask(p, "What about LINE2?");
  await expect(button(p, "Diagnose LINE2")).toBeVisible();
  await ask(p, "Resume LINE3");
  await expect(p.getByRole("button", { name: /^D-B / })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await button(p, "Continue to Forge").click();
  await button(p, "Confirm · Sample issue").click();
  await expect(p.getByLabel("Technical check")).toContainText("Channel 2");
  await expect(p.getByRole("textbox", { name: "Reading mm" })).toBeVisible();
  await p.reload();
  await button(p, "Resume investigation").click();
  const choices = p.getByRole("region", { name: "Resume investigation" });
  const one = choices
    .getByRole("button", { name: /Channel 1 · Sample issue/ })
    .first();
  await expect(one).toBeVisible();
  await expect(
    choices.getByRole("button", { name: /Channel 2 · Sample issue/ }).first(),
  ).toBeVisible();
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await shot(p, "resume-choices");
  await one.click();
  await expect(p.getByLabel("Technical check")).toContainText("Channel 1");
});

test("Late speech callbacks cannot resume a cancelled Quality handoff", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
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
          u.onstart?.call(u, {} as SpeechSynthesisEvent);
          window.addEventListener(
            "finish-previous",
            () => {
              u.onboundary?.call(u, { charIndex: 0 } as SpeechSynthesisEvent);
              u.onend?.call(u, {} as SpeechSynthesisEvent);
            },
            { once: true },
          );
        },
      },
    });
  });
  await p.route("**/studio/diagnosis?*", async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    json.rows[0].tag = json.leader = "Channel 1 Sample issue";
    await route.fulfill({ response, json });
  });
  await p.goto("/#/studio");
  await button(p, "Status").click();
  await button(p, "Diagnose LINE3").click();
  await expect(p.locator(".speaker-heading")).toContainText(
    "Quality Agent · Speaking",
  );
  await button(p, "Mute narration").click();
  await expect(button(p, "Enable narration")).toBeVisible();
  await p.evaluate(() => window.dispatchEvent(new Event("finish-previous")));
  await expect(p.locator(".speaker-heading")).toContainText(
    "Quality Agent · Ready",
  );
  await expect(p.locator(".subtitle")).toHaveCount(0);
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await button(p, "Continue to Forge").click();
  await expect(p.getByLabel("Technical check")).toBeVisible();
  await expect(p.locator(".speaker-heading")).toContainText(
    "Technical Agent · Ready",
  );
});

test("Built-in English playback works without system voices or a speech service", async ({
  page: p,
}) => {
  const network: string[] = [],
    writes: string[] = [];
  p.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
    if (
      r.url().startsWith("http") &&
      new URL(r.url()).origin !== new URL(p.url()).origin &&
      !r.isNavigationRequest()
    )
      network.push(r.url());
  });
  await p.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", { value: undefined });
  });
  await p.route("**/studio/diagnosis?*", async (r) => {
    const response = await r.fetch(),
      json = await response.json();
    json.rows[0].tag = json.leader = "Channel 1 Sample issue";
    await r.fulfill({ response, json });
  });
  await p.goto("/#/studio");
  await button(p, "Status").click();
  const bar = p.locator(".speaker-bar");
  await expect(bar).toContainText("Waste Agent · Speaking", { timeout: 20000 });
  await expect(bar.locator(".subtitle")).not.toBeEmpty();
  await button(p, "Diagnose LINE3").click();
  await expect(bar).toContainText("Quality Agent · Speaking");
  await expect(p.getByLabel("Technical check")).toHaveCount(0);
  await expect(bar).toContainText("Technical Agent · Speaking", {
    timeout: 40000,
  });
  await expect(bar.locator(".subtitle")).not.toBeEmpty();
  await expect(button(p, "Confirm · Sample issue")).toBeVisible();
  await button(p, "Mute narration").click();
  await expect(bar).toContainText("Technical Agent · Ready");
  expect(network).toEqual([]);
  expect(writes).toEqual([]);
});

test("Cancelling the built-in voice download cannot revive a former line", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", { value: undefined });
  });
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await p.route("**/*.wasm", async (r) => {
    await pending;
    await r.fulfill({ status: 503 });
  });
  await p.goto("/#/studio");
  const loading = p.waitForRequest("**/*.wasm", { timeout: 12000 });
  await button(p, "Status").click();
  await loading;
  await button(p, "Mute narration").click();
  await button(p, "LINE2").click();
  const received = p.waitForResponse("**/*.wasm");
  release();
  await received;
  await expect(button(p, "Diagnose LINE2")).toBeVisible();
  await expect(p.locator(".speaker-bar")).not.toContainText("Speaking");
  await expect(p.getByText(/Local playback unavailable/)).toHaveCount(0);
});
