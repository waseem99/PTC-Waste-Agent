import { test, expect } from "@playwright/test";
import { mkdirSync } from "node:fs";

for (const url of ["/", "/#/studio"])
  test("Direct operator launch " + url, async ({ page }) => {
    if (url !== "/") await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      const samples = new Set<string>();
      Object.assign(window, { startupLeaks: samples });
      const observe = () => {
        for (const node of document.querySelectorAll<HTMLElement>(
          ".rail, .surface > header, .pagehead, .filter, .panel h1, .st-top",
        )) {
          if (
            node.getClientRects().length &&
            getComputedStyle(node).visibility !== "hidden"
          )
            samples.add(node.className || node.textContent || "visible");
        }
        if (!document.querySelector(".uc.command"))
          requestAnimationFrame(observe);
      };
      requestAnimationFrame(observe);
    });
    const phases = ["auth/config", "workspace", "studio/team?*"];
    const gates = phases.map((key) => {
      let release!: () => void, seen!: () => void;
      const wait = new Promise<void>((r) => (release = r)),
        hit = new Promise<void>((r) => (seen = r));
      return { key, release, hit, seen, wait };
    });
    for (const gate of gates)
      await page.route("**/api/v1/" + gate.key, async (route) => {
        gate.seen();
        await gate.wait;
        await route.continue();
      });
    await page.goto(url, { waitUntil: "domcontentloaded" });
    const start = page.getByRole("status", { name: "Opening workspace" });
    try {
      for (const gate of gates) {
        await gate.hit;
        await expect(
          page.getByRole("heading", {
            name: "Waste intelligence",
            exact: true,
          }),
        ).toBeHidden({ timeout: 900 });
        await expect(start).toBeVisible({ timeout: 3000 });
        await expect(
          page.getByRole("navigation", { name: "Workspace" }),
        ).toBeHidden();
        if (
          gate === gates[2] &&
          url === "/" &&
          process.env.LOCAL_VIEW_REVIEW !== "1"
        ) {
          mkdirSync("test-results/screenshots", { recursive: true });
          await page.screenshot({
            path: "test-results/screenshots/startup.png",
          });
        }
        gate.release();
      }
      await expect(
        page.getByRole("region", { name: "Operator conversation" }),
      ).toBeVisible({ timeout: 30000 });
      await expect(start).toBeHidden();
      await expect(page).toHaveURL(/#\/studio$/);
      expect(
        await page.evaluate(() => Array.from((window as any).startupLeaks)),
      ).toEqual([]);
      if (url === "/") {
        await page
          .getByRole("button", { name: "All tools", exact: true })
          .click();
        await page
          .getByRole("button", { name: "Workspace", exact: true })
          .click();
        await expect(
          page.getByRole("navigation", { name: "Workspace" }),
        ).toBeVisible();
      }
    } finally {
      for (const g of gates) g.release();
    }
  });
test("Operator launch can retry after unavailable shift data", async ({
  page,
}) => {
  await page.route(
    "**/api/v1/studio/team?*",
    (r) => r.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto("/#/studio");
  await page
    .getByRole("button", { name: "Try again", exact: true })
    .click({ timeout: 20000 });
  await expect(
    page.getByRole("button", { name: "All tools", exact: true }),
  ).toBeVisible({ timeout: 30000 });
});

test("Verified workspaces still require sign-in before loading operator data", async ({
  page,
}) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/"))
      requested.push(new URL(request.url()).pathname);
  });
  await page.route("**/api/v1/auth/config", (r) =>
    r.fulfill({
      json: {
        mode: "verified",
        tenant: "organizations",
        client_id: "00000000-0000-0000-0000-000000000001",
        scope: "api://fixture/reports",
      },
    }),
  );
  await page.goto("/#/studio");
  await expect(
    page.getByRole("button", { name: "Sign in with Microsoft" }),
  ).toBeVisible({ timeout: 15000 });
  expect(requested).toEqual(["/api/v1/auth/config"]);
});

test("Unavailable workspace stays on the launch screen until retry", async ({
  page,
}) => {
  await page.route(
    "**/api/v1/workspace",
    (r) => r.fulfill({ status: 503, json: {} }),
    { times: 1 },
  );
  await page.goto("/");
  const retry = page.getByRole("button", { name: "Try again" });
  await expect(retry).toBeVisible({ timeout: 10000 });
  await expect(
    page.getByRole("navigation", { name: "Workspace" }),
  ).toBeHidden();
  await retry.click();
  await expect(
    page.getByRole("region", { name: "Operator conversation" }),
  ).toBeVisible({ timeout: 30000 });
});
