import { test, expect } from "@playwright/test";
test("signed synthetic operator resumes only a permitted investigation", async ({ page }) => {
  const token = process.env.NATIVE_E2E_TOKEN;
  if (!token) throw Error("Synthetic fixture token required");
  await page.addInitScript((value) => {
    (window as any).__nativeFixtureToken = value;
  }, token);
  const errors: string[] = [],
    paths: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/")) paths.push(new URL(r.url()).pathname);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sign in with Microsoft" }).click();
  await expect(page.getByLabel("Equipment").locator("option")).toHaveCount(1);
  await page.getByRole("button", { name: "Operator mode", exact: true }).click();
  const panel = page.getByLabel("Signed-in operator console");
  await expect(panel).toContainText("40 / 750");
  await panel.getByRole("button", { name: "Shift end forecast", exact: true }).click();
  await expect(panel).toContainText("5.27%");
  await panel.getByRole("button", { name: "MTBF", exact: true }).click();
  await expect(panel).toContainText("Rolling 8h");
  const input = panel.getByLabel("Operator question");
  await input.fill("Where will CYG2 finish this shift?");
  await input.press("Enter");
  await expect(panel).toContainText("permitted equipment");
  await input.fill("Compare inspection results with unplanned stops");
  await input.press("Enter");
  await expect(panel).toContainText("Local rules");
  await panel.getByRole("button", { name: "Guide me", exact: true }).click();
  await expect(panel).toContainText("saved checks");
  await panel.screenshot({ path: "test-results/screenshots/signed-operator.png" });
  await panel.locator(".review-cases button").first().click();
  await expect.poll(() => paths.some((p) => p.startsWith("/api/v1/verified/cases/"))).toBe(true);
  expect(paths.filter((p) => p.includes("/demo/"))).toEqual([]);
  expect(errors).toEqual([]);
});
