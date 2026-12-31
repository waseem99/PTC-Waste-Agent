import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { carry, contextReply, recall } from "../src/conversation";
import type { Team } from "../src/Team";
import type { Plan, Step } from "../src/inquiry";

const dir = "test-results/screenshots/";
test("operator thread | private history boundaries, ambiguity and recurrence", () => {
  const team = {
    lines: { m: { state: "critical", end: "2021", edition: 1 } },
    command: { lines: { m: { tasks: [{ id: "one" }] } } },
  } as unknown as Team;
  const old = { id: "m", role: "operator", team, turns: [{ label: "Test", reply: "a" }], open: true };
  expect(carry(old, "m", "operator", team)?.turns[0].past).toBe(true);
  expect(carry(old, "m", "manager", team)).toBeUndefined();
  expect(carry(old, "b", "operator", team)).toBeUndefined();
  const next = structuredClone(team);
  next.command.lines.m.tasks = [];
  expect(carry(old, "m", "operator", next)).toBeUndefined();
  const step = { component: "Intake", earlier: { count: 2, latest: "2026-01-15T14:00:00Z" } } as Step;
  expect(recall(step)).toContain("2 verified prior");
  expect(recall({ ...step, repeated: 1 })).toContain("recurrence");
  const plan = { routes: [{}] } as Plan;
  expect(contextReply(plan, { excluded: [] }, [step], "pehle bhi hua tha", "")?.reply).toContain("14:00 UTC");
  expect(contextReply(plan, { excluded: [], paused: true }, [step], "earlier shifts", "paused")?.reply).toBe(
    "paused",
  );
  expect(contextReply(plan, { excluded: [] }, [], "d-a ya d-b", "Confirm defect")?.label).toBe(
    "Clarification",
  );
});
test("operator thread | one guided question, corrections and handoff on mobile", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.method());
  });
  mkdirSync(dir, { recursive: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#/studio");
  const panel = page.getByLabel("Operator console");
  await panel.locator(".tm-line").nth(2).click();
  const iq = panel.locator(".iq").first();
  const q = panel.getByLabel("Operator question", { exact: true });
  await q.fill("step by step batao");
  await q.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Guided sample check" });
  const press = (name: string) => dialog.getByRole("button", { name, exact: true }).click();
  await press("D-A");
  await press("Channel 1");
  await press("Sample A");
  await expect(dialog.getByRole("heading")).toContainText("Inspection");
  await expect.poll(() => dialog.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await dialog.screenshot({ path: dir + "operator-guide.png" });
  await press("Unsure");
  await press("Resume check");
  await press("On standard");
  await expect(dialog.getByRole("heading")).not.toContainText("Inspection ·");
  await press("Undo observation");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(iq.locator(".iq-map [aria-current=step]")).toContainText("Inspection");
  const say = async (text: string) => {
    const input = iq.getByLabel("Investigation reply", { exact: true });
    await input.fill(text);
    await input.press("Enter");
  };
  await say("haan");
  await expect(iq.getByRole("log")).toContainText("one explicit observation");
  await say("pehle bhi hua tha?");
  await expect(iq.getByRole("log")).toContainText("earlier shift");
  await say("sorry, D-B");
  await expect(iq.locator(".iq-prompt")).toContainText("D-B");
  await say("mujhe D-A nazar aa raha hai");
  await say("yeh channel 1 hai");
  await say("it is sample A");
  await say("yeh standard par nahi hai");
  await expect(iq.locator(".iq-prompt")).toContainText("measured case");
  await say("pichla jawab badlo");
  await expect(iq.locator(".iq-prompt")).toContainText("Is it on standard?");
  await expect(iq.locator(".oc-strip")).toContainText("Inspecting");
  await expect.poll(() => iq.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  expect(writes).toEqual([]);
});
test("operator thread | old answers expire and delayed follow-ups re-evaluate", async ({ page }) => {
  mkdirSync(dir, { recursive: true });
  await page.setViewportSize({ width: 1440, height: 1120 });
  await page.goto("/#/studio");
  await page
    .getByLabel("Operator console")
    .getByRole("button", { name: "Factory demo", exact: true })
    .click();
  const panel = page.getByRole("dialog", { name: "Factory demonstration" });
  const click = (name: string) => panel.getByRole("button", { name, exact: true }).click();
  await click("Open shift");
  await click("Work with agents");
  await click("D-A");
  await click("Simulate D-A response");
  const iq = panel.locator(".iq").first(),
    follow = iq.getByLabel("Report follow-ups");
  await expect(follow).toContainText("Improvement observed");
  await expect(iq.locator(".oc-past")).toContainText("D-A");
  await expect(iq.locator(".iq-prompt")).toContainText("Which defect");
  await click("Follow-up result");
  await expect(iq.getByRole("log")).toContainText("21.28% → 11.63%");
  const reply = iq.getByLabel("Investigation reply", { exact: true });
  await reply.fill("kaise pata chala?");
  await reply.press("Enter");
  await expect(iq.getByRole("log")).toContainText("Reports · 109-1-DEMO-01");
  await click("Observe next hour");
  await expect(follow).toContainText("Awaiting evidence");
  await expect(iq.locator(".oc-strip")).toContainText("Waiting");
  await expect(iq.locator(".iq-map")).toHaveCount(0);
  await click("Observe next hour");
  await expect(follow).toContainText("two hours");
  await follow.locator("summary").click();
  await expect(follow).toContainText("2 of 2 reports");
  await expect(follow.locator('[data-state="verified"]')).toHaveCount(0);
  await page.setViewportSize({ width: 1440, height: 2300 });
  await panel.evaluate((e) => e.scrollTo(0, 0));
  await iq.screenshot({ path: dir + "operator-thread.png", animations: "disabled" });
  await panel.locator(".fd-fleet button").nth(3).click();
  await expect(follow).toHaveCount(0);
  await expect(iq.locator(".oc-past")).toHaveCount(0);
  await expect(iq.locator(".oc-strip")).toContainText("Challenging");
});
