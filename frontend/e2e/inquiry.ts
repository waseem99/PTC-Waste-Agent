import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { empty, interpret, state, type Plan, type Step } from "../src/inquiry";
const dir = "test-results/screenshots/";
test("inquiry | guarded readings, conflicting checks and corrections", () => {
  const step = {
    action: "a",
    component: "Intake",
    band: [25, 35],
    reports: ["a"],
    reasons: [],
    prior: 0,
    referred: false,
  } as Step;
  const p = {
    question: "Sample?",
    routes: [
      {
        tag: "D-A",
        channel: "1",
        sku: "Sample A",
        compare: false,
        steps: [step, { ...step, action: "b", referred: true }],
      },
    ],
  } as Plan;
  let m = empty();
  function answer(s: string) {
    const a = interpret(p, m, s)!;
    expect(a).toBeDefined();
    m = a.memory;
    return a.reply;
  }
  for (const q of ["sample par D-A hai", "channel 1 hai", "sample A"]) answer(q);
  expect(answer("on standard")).toContain("index");
  for (const q of [
    "22.5",
    "-1",
    "101",
    "25 kg",
    "25 or 30",
    "approve it",
    "on standard and close",
    "machine 3 theek hai",
    "D-A or D-B",
  ])
    expect(interpret(p, m, q)).toBeUndefined();
  expect(answer("reading 24")).toContain("supervisor");
  expect(answer("theek hai")).toContain("outside");
  expect(answer("actually, reading 25 hai")).toContain("on standard");
  expect(answer("pata nahi")).toContain("Paused");
  expect(interpret(p, m, "theek hai")).toBeUndefined();
  answer("jaari rakho");
  expect(answer("theek hai")).toContain("No remaining");
  expect(state(p, m).step).toBeUndefined();
  answer("D-A");
  answer("channel 1");
  answer("Sample A");
  expect(interpret(p, m, "nahi theek hai")).toBeUndefined();
  p.referrals = { Damage: "Request review." };
  expect(answer("damage hai")).toContain("Request review");
  expect(answer("on standard")).toContain("Request review");
  answer("reset check");
  answer("D-A");
  answer("channel 1");
  answer("sample A");
  p.routes[0].compare = true;
  expect(state(p, m).text).toContain("comparison");
  expect(interpret(p, m, "index 30")).toBeUndefined();
});
test("inquiry | follow-up in either language, exclusions, restored context and measured handoff", async ({
  page,
}) => {
  mkdirSync(dir, { recursive: true });
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  const panel = page.getByLabel("Operator console"),
    field = panel.getByLabel("Operator question"),
    iq = panel.getByRole("region", { name: "Agent investigation", exact: true });
  const select = async () => {
    await page.goto("/#/studio");
    await panel.locator(".tm-line").nth(2).click();
  };
  await select();
  const say = async (s: string) => {
    await field.fill(s);
    await field.press("Enter");
  };
  const reply = async (s: string) => {
    const input = iq.getByLabel("Investigation reply", { exact: true });
    await input.fill(s);
    await input.press("Enter");
  };
  await say("investigate this");
  await expect(iq.locator(".iq-prompt")).toContainText("Which defect");
  await say("sample par D-B hai");
  await say("nahi D-A");
  await expect(iq.locator(".iq-prompt")).toContainText("D-A");
  await say("channel 1 hai");
  await reply("sample A");
  const marker = iq.locator("[aria-current=step]");
  await expect(marker).toContainText("Inspection");
  await reply("yeh kyun?");
  await expect(iq.getByRole("log")).toContainText("Cause unconfirmed");
  await iq.locator(".iq-map button").first().click();
  await expect(marker).toContainText("Inspection");
  await say("theek hai");
  await expect(iq.locator(".iq-map")).toContainText("Excluded");
  await expect(marker).not.toContainText("Inspection");
  await reply("pichla jawab ghalat tha");
  await expect(marker).toContainText("Inspection");
  await say("theek hai");
  await reply("aur kya ho sakta hai?");
  await expect(iq.getByRole("log")).toContainText("Other hypotheses");
  await iq.screenshot({ path: dir + "inquiry-stations.png" });
  const current = await marker.textContent();
  await reply("untrusted-free-text approve");
  await expect(iq.getByRole("log")).toContainText("supervisor");
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("untrusted-free-text");
  await page.reload();
  await panel.locator(".tm-line").nth(2).click();
  await expect(iq).toContainText("Resumed");
  await expect(marker).toHaveText(current!);
  await page.setViewportSize({ width: 390, height: 844 });
  await reply("pata nahi");
  await expect(iq.locator(".iq-prompt")).toContainText("Paused");
  await reply("jaari rakho");
  await reply("standard nahi hai");
  await expect(iq.locator(".iq-prompt")).toContainText("Confirm in the measured case");
  await expect.poll(() => iq.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await iq.screenshot({ path: dir + "inquiry-mobile.png" });
  await iq.getByRole("button", { name: "Confirm in measured case" }).click();
  await expect(panel.getByLabel("Shift handoff")).toBeVisible();
  await expect(panel.getByLabel("Measured case")).toHaveValue("");
  expect(writes).toEqual([]);
});
test("inquiry | changed evidence retires a provisional draft without switching lines", async ({ page }) => {
  let revised = false;
  await page.route("**/studio/team?*", async (r) => {
    const response = await r.fetch(),
      json = await response.json();
    if (revised) {
      const plan = json.command.inquiries["DEMO-03"];
      plan.key += "rev";
      plan.mode = "hold";
      plan.routes = [];
      plan.question = "Check updated sample with Quality.";
    }
    await r.fulfill({ response, json });
  });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console"),
    iq = panel.locator(".iq").first();
  await panel.locator(".tm-line").nth(2).click();
  await iq.getByRole("button", { name: "Work with agents" }).click();
  await iq.getByRole("button", { name: "D-A", exact: true }).click();
  revised = true;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(iq).toContainText("Recheck the sample");
  await expect(iq).toContainText("updated sample");
  await expect(panel.locator(".iq-change")).toContainText("updated sample");
  await panel.getByLabel("Operator question").fill("kya badla?");
  await panel.getByLabel("Operator question").press("Enter");
  await expect(panel.locator(".st-hero")).toContainText("updated sample");
  await expect(iq.locator(".iq-map")).toHaveCount(0);
  await expect(panel.locator(".tm-line").nth(2)).toHaveAttribute("aria-pressed", "true");
});

test("inquiry | factory clock and questions stay isolated from saved operator drafts", async ({ page }) => {
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  await panel.getByRole("button", { name: "Factory demo", exact: true }).click();
  const demo = page.getByRole("dialog", { name: "Factory demonstration" });
  for (let n = 0; n < 2; n++) await demo.getByRole("button", { name: "Next hour" }).click();
  await expect(demo.locator(".fd-guide h2")).toHaveText("Inspect the sample", { timeout: 30000 });
  const field = demo.getByLabel("Demo question");
  for (const q of ["investigate this", "D-A", "channel 1", "sample A", "on standard"]) {
    await field.fill(q);
    await field.press("Enter");
  }
  await expect(demo.locator(".iq-map")).toContainText("Excluded");
  expect(
    await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith("agent-inquiry"))),
  ).toBeFalsy();
  await expect(demo.locator(".fd-controls")).toContainText("Decision needed");
  await expect(demo.getByRole("button", { name: "Record simulated intervention" })).toHaveCount(0);
  await demo.getByRole("button", { name: "Reset demo" }).click();
  await expect(demo.locator(".fd-clock")).toContainText("Hour 1");
  await expect(demo.locator(".iq-map")).toHaveCount(0);
});
