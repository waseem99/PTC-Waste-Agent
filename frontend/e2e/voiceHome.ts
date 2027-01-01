import { mkdirSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
async function landing(page: Page) {
  await page.goto("/#/studio");
  const entry = page.getByRole("button", { name: "Agent home", exact: true });
  const home = page.getByRole("region", { name: "Agent home" });
  const tools = page.getByRole("button", { name: "All tools", exact: true });
  await expect(entry.or(tools)).toBeVisible();
  if (await entry.isVisible()) await entry.click();
  await tools.click();
  await expect(home).toBeVisible();
  return home;
}
test("agent home | scoped technical preview, uncertainty and independent review", async ({ page }) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.method() !== "GET") writes.push(r.url());
  });
  const home = await landing(page);
  const b = (name: string) => page.getByRole("button", { name, exact: true });

  await expect(home).toBeVisible({ timeout: 5000 });
  await expect(home).toContainText("5.33%");
  mkdirSync("test-results/screenshots", { recursive: true });
  const snap = (id: string) => page.screenshot({ path: "test-results/screenshots/agent-" + id + ".png" });
  await expect
    .poll(() => home.getByLabel("Speech language").evaluate((e) => e.clientWidth))
    .toBeLessThan(150);
  await snap("home");
  await b("Sentinel").click();
  await expect(home).toContainText("D-A");
  await b("Repair").click();
  const input = page.getByLabel("Training reading");
  for (const value of ["-1", "0.2501", "1e3", "2,4", "99 Nm"]) {
    await input.fill(value);
    await expect(b("Check reading")).toBeDisabled();
  }
  const enter = async (n: string) => {
    await input.fill(n);
    await b("Check reading").click();
  };
  await enter("3.2");
  await b("Next check").click();
  await enter("0.45");
  await snap("repair");
  await expect(home).toContainText("Outside range");
  await b("Recheck").click();
  await enter("0.60");
  await b("Next check").click();
  await enter("0.25");
  await b("Next check").click();
  await enter("6.5");
  await expect(home).toContainText("Independent review required");
  await b("Log").click();
  await expect(home).toContainText("0.45 mm");
  await b("Repair").click();
  await b("Reading unavailable").click();
  await expect(home).toContainText("Escalate");
  await b("Status").click();
  await home.locator(".ah-line").first().click();
  await b("Repair").click();
  await expect(input).toHaveValue("");
  await expect(home).not.toContainText("Independent review required");
  await page.setViewportSize({ width: 375, height: 812 });
  await snap("mobile");
  await expect.poll(() => home.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await b("Home").click();
  await expect.poll(() => home.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1);
  await b("Operator console").click();
  await expect(page.getByRole("button", { name: "Briefing", exact: true })).toBeVisible();
  expect(writes).toEqual([]);
});
test("agent home | local transcript, spoken handoff and review before send", async ({ page }) => {
  await page.addInitScript(() => {
    class Dictation {
      processLocally = false;
      onresult: any;
      onend: any;
      start() {
        if (!this.processLocally) throw Error();
        this.onresult({ results: [[{ transcript: "Bring in technical agent" }]] });
        this.onend();
      }
      abort() {}
    }
    Object.defineProperty(window, "SpeechRecognition", { value: Dictation });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () => [{ localService: true, lang: "en-US" }],
        cancel() {},
        speak(v: any) {
          document.body.dataset.said = v.text;
          v.onstart?.();
          v.onend({ type: "end" });
        },
      },
    });
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(public text: string) {}
      },
    });
  });
  const home = await landing(page);
  await home.getByRole("button", { name: "Start voice" }).click();
  await expect(home.getByLabel("Ask an agent")).toHaveValue("Bring in technical agent");
  await expect(home.getByLabel("Vanguard")).toHaveAttribute("aria-pressed", "true");
  await home.getByLabel("Send to agent").click();
  await expect(home.getByLabel("Forge")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("body")).toHaveAttribute("data-said", /inspection/i);
  await home.getByLabel("Ask an agent").fill("Open schematic");
  await home.getByLabel("Send to agent").click();
  await expect(home.getByLabel("Training reading")).toHaveValue("");
});
test("agent home | assistant prioritizes the reports and refuses writes", async ({ page }) => {
  const home = await landing(page);
  const ask = async (q: string) => {
    await home.getByLabel("Ask an agent").fill(q);
    await home.getByLabel("Send to agent").click();
  };
  await ask("Where should I focus first?");
  await expect(home.locator(".ah-dialog p")).toContainText(/5.33% shift waste.*40 \/ 750/);
  await ask("Approve the case");
  await expect(home.locator(".ah-dialog p")).toContainText(/cannot|requires|human|review|no changes/i);
});
test("agent home | cold start waits for speech, retries locally and excludes remote voices", async ({
  page,
}) => {
  await page.addInitScript(() => {
    let warm = false;
    Object.defineProperty(window, "SpeechSynthesisUtterance", {
      value: class {
        constructor(public text: string) {}
      },
    });
    Object.defineProperty(window, "speechSynthesis", {
      value: {
        getVoices: () =>
          warm
            ? [
                { lang: "en-US", localService: false, name: "network" },
                { lang: "en-US", localService: true, name: "first" },
                { lang: "en-US", localService: true, name: "second" },
              ]
            : [],
        cancel() {},
        speak(u: any) {
          document.body.dataset.tried = (document.body.dataset.tried || "") + u.voice.name;
          if (u.voice.name === "first") u.onerror({ error: "synthesis-failed" });
          else { u.onstart?.(); u.onend({ type: "end" }); }
        },
      },
    });
    document.addEventListener(
      "click",
      (e) => {
        if ((e.target as Element).closest('[aria-label="Read reply"]')) setTimeout(() => (warm = true), 200);
      },
      { capture: true },
    );
  });
  const home = await landing(page);
  await home.getByRole("button", { name: "Read reply" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-tried", "firstsecond");
  await expect(home.getByRole("button", { name: "Read reply" })).toBeVisible();
});
