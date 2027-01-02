import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const zone = (p: Page) => p.getByLabel("Inspection zone");
async function ask(p: Page, q: string) {
  await p.getByLabel("Ask the assistant").fill(q);
  await button(p, "Send").click();
}
async function start(p: Page, channel = 1) {
  await p.goto("/#/studio");
  await button(p, "Technical Agent").click();
  await button(p, "Inspect").click();
  await button(p, "Check it with me").click();
  await button(p, "Channel " + channel).click();
  await button(p, "Sample issue").click();
}
async function overlay(
  p: Page,
  machines = ["LINE1", "LINE2", "LINE3", "LINE4"],
  held = false,
) {
  await p.route("**/studio/equipment-views", async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    const area = { x: 0.4, y: 0.26, width: 0.13, height: 0.13 };
    data.views[0].componentMap = {
      machines,
      components: [
        {
          name: "Panel indicator",
          aliases: ["Indicator"],
          ...(held ? { status: "unmarked" } : { status: "shared", area }),
        },
        { name: "Dial", aliases: [], status: "shared", area },
        {
          name: "Upper arm",
          aliases: ["Upperarm"],
          status: "provisional",
          area: { x: 0.67, y: 0.12, width: 0.05, height: 0.09 },
        },
      ],
    };
    await route.fulfill({ response, json: data });
  });
}
test.beforeEach(() =>
  test.skip(process.env.LOCAL_VIEW_REVIEW === "1", "Synthetic geometry only"),
);

test("One active component and scoped voice prompt per step, including overlapping checks", async ({
  page: p,
}) => {
  await overlay(p);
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
          (window as any).playing = u;
          u.onstart?.call(u, {} as SpeechSynthesisEvent);
        },
      },
    });
  });
  await start(p);
  const current = zone(p);
  await expect(
    current.getByRole("img", { name: "Illustrative area for Panel indicator" }),
  ).toBeVisible();
  await expect(current.locator(".eqv-area")).toHaveCount(1);
  await expect(
    current.locator(".focus-pin,.other-point,.other-area"),
  ).toHaveCount(0);
  await expect(current).toContainText("Shared area");
  for (const [width, height] of [
    [390, 844],
    [1440, 900],
  ]) {
    await p.setViewportSize({ width, height });
    const confirm = button(p, "Confirm component location");
    await expect(confirm).toBeInViewport({ ratio: 1 });
    await expect
      .poll(async () => {
        const box = await confirm.boundingBox();
        const footer = await p.locator(".uc.command footer").boundingBox();
        return !!box && !!footer && box.y + box.height <= footer.y;
      })
      .toBe(true);
  }
  await p.setViewportSize({ width: 1440, height: 1000 });
  const target = button(p, "Review area Panel indicator");
  await expect(target).toHaveAttribute("aria-pressed", "true");
  await expect(p.locator(".subtitle")).toContainText("Panel indicator");
  await expect
    .poll(() => p.evaluate(() => (window as any).playing?.text))
    .toContain("Confirm");
  await target.click();
  await expect(target).toHaveAttribute("aria-pressed", "false");
  await ask(p, "2 mm");
  await expect(p.locator(".uc-response")).toContainText("Confirm");
  await button(p, "Confirm component location").click();
  const reading = p.getByLabel("Reading mm");
  await expect(reading).toHaveValue("");
  await expect
    .poll(() => p.evaluate(() => (window as any).playing?.text))
    .toContain("1 - 3 mm");
  await p.evaluate(() => {
    (window as any).prior = (window as any).playing;
  });
  await ask(p, "2 mm");
  await expect(reading).toHaveValue("2");
  await button(p, "Check reading").click();
  await expect(button(p, "Confirm component location")).toBeVisible();
  await expect(reading).toHaveCount(0);
  await expect(current).toContainText("2 bar");
  await expect(
    current.getByRole("img", { name: "Illustrative area for Dial" }),
  ).toBeVisible();
  await expect(current.locator(".eqv-area")).toHaveCount(1);
  await expect(current).not.toContainText("Panel indicator");
  await expect(p.locator(".subtitle")).toContainText("Dial");
  await p.evaluate(() => {
    const old = (window as any).prior;
    old.onboundary({ charIndex: 4 });
    old.onend();
  });
  await expect(p.locator(".subtitle")).toContainText("Dial");
  mkdirSync("test-results/screenshots", { recursive: true });
  await p.screenshot({
    path: "test-results/screenshots/journey-component.png",
    animations: "disabled",
  });
  await button(p, "Confirm component location").click();
  await expect(p.getByLabel("Reading bar")).toBeVisible();
  await p.reload();
  await button(p, "Technical Agent").click();
  await button(p, "Inspect").click();
  await p.getByText(/Resume a rehearsal/).click();
  await p
    .getByRole("button", { name: /Ch 1 .*Sample issue.*Inspect/ })
    .first()
    .click();
  await expect(current).toContainText("Dial");
  await expect(current).toContainText("2 bar");
  await expect(button(p, "Confirm component location")).toBeVisible();
});

for (const mode of ["no marker", "wrong machine", "image unavailable"]) {
  test("No guessed location for " + mode, async ({ page: p }) => {
    await overlay(
      p,
      mode === "wrong machine" ? ["LINE9"] : undefined,
      mode === "no marker",
    );
    if (mode === "image unavailable")
      await p.route("**/equipment-views/front", (route) => route.abort());
    await p.emulateMedia({ reducedMotion: "reduce" });
    await start(p, 2);
    await expect(p.getByLabel("Technical check")).toContainText("Channel 2");
    await expect(zone(p)).toContainText(
      mode === "image unavailable"
        ? "No location shown"
        : "Location unconfirmed",
    );
    await expect(zone(p).locator(".focus-pin,.eqv-area")).toHaveCount(0);
    await expect(button(p, "Check reading")).toHaveCount(0);
    await button(p, "Location unclear · Request review").click();
    await expect(p.getByLabel("Technical check")).toContainText("Escalated");
  });
}

test("Provisional component is scoped to one angle, aliases and narrow screens", async ({
  page: p,
}) => {
  await overlay(p);
  await p.emulateMedia({ reducedMotion: "reduce" });
  await p.goto("/#/studio");
  await expect(button(p, "Technical Agent")).toBeVisible();
  await ask(p, "Where is the Upperarm on LINE 2?");
  const view = p.getByRole("region", { name: "Machine views" });
  await expect(view).toContainText("LINE2");
  await expect(view).toContainText("Provisional");
  await expect(
    view.getByRole("img", { name: "Illustrative area for Upper arm" }),
  ).toBeVisible();
  await expect(view.locator(".eqv-dot")).toHaveCount(0);
  await button(p, "Zoom").click();
  for (const width of [1366, 768, 375, 320]) {
    await p.setViewportSize({ width, height: 840 });
    await expect
      .poll(() => view.evaluate((e) => e.scrollWidth - e.clientWidth))
      .toBeLessThan(2);
    const bounds = await view.locator(".eqv-area").boundingBox();
    const box = await view.locator(".eqv-square").boundingBox();
    expect(bounds!.x).toBeGreaterThanOrEqual(box!.x);
    expect(bounds!.y).toBeGreaterThanOrEqual(box!.y);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
      box!.x + box!.width + 1,
    );
  }
  await button(p, "Rear").click();
  await expect(view.locator(".eqv-area")).toHaveCount(0);
  await expect(view.getByLabel("Inspection component")).toHaveCount(0);
  await button(p, "Front").click();
  await expect(view.locator(".eqv-area")).toHaveCount(0);
  await ask(p, "Show me the Panel indicator on LINE3");
  await expect(view).toContainText("LINE3");
  await expect(view.getByLabel("Inspection component")).toHaveValue(
    "Panel indicator",
  );
  await expect(view.locator(".eqv-area")).toHaveCount(1);
});
