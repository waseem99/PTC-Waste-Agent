// Rehearsal only. The origin is intercepted in memory and the browser cannot reach an external site.
import { chromium } from "playwright";
import { readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";

async function collect(page, profile, job, root) {
  const s = profile.controls;
  await page.getByLabel(s.feed, { exact: true }).selectOption(job.feed);
  await page.getByLabel(s.from, { exact: true }).fill(job.from);
  await page.getByLabel(s.to, { exact: true }).fill(job.to);
  const [download] = await Promise.all([
    page.waitForEvent("download", { timeout: 5000 }),
    page.getByRole("button", { name: s.button, exact: true }).click(),
  ]);
  const expected = job.id + ".xlsx";
  assert.equal(download.suggestedFilename(), expected);
  const part = join(root, expected + ".part");
  await download.saveAs(part);
  const bytes = await readFile(part);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), job.digest);
  await rename(part, join(root, expected));
  await download.delete();
}
const root = process.argv[2];
const plan = JSON.parse(await readFile(join(root, "plan.json"), "utf8"));
assert.equal(plan.mode, "synthetic");
const origin = "https://training.invalid";
const browser = await chromium.launch({ executablePath: process.env.NATIVE_CHROMIUM || undefined });
try {
  const context = await browser.newContext({ acceptDownloads: true, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(7000);
  const files = new Map();
  for (const j of plan.jobs) {
    assert.match(j.id, /^(waste|history|quality|states)_[0-9]{8}T[0-9]{4}_[0-9]{8}T[0-9]{4}$/);
    files.set([j.feed, j.from, j.to].join("|"), j);
  }
  let delayed = true;
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === "/")
      return route.fulfill({
        contentType: "text/html",
        body:
          '<form action="/file"><label>Export<select aria-label="Export" name="feed">' +
          ["quality", "waste", "states", "history"].map((v) => "<option>" + v + "</option>").join("") +
          '</select></label><label>Start<input name="from"></label><label>End<input name="to"></label><button>Download</button></form>',
      });
    const job = files.get(["feed", "from", "to"].map((n) => url.searchParams.get(n)).join("|"));
    if (url.pathname !== "/file" || !job) return route.abort();
    if (delayed && job.feed === "quality") {
      delayed = false;
      return route.fulfill({ status: 503, body: "Delayed export" });
    }
    return route.fulfill({
      headers: {
        "Content-Disposition": 'attachment; filename="' + job.id + '.xlsx"',
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
      body: Buffer.from(job.payload, "base64"),
    });
  });
  let retries = 0;
  for (const job of plan.jobs) {
    for (let n = 0; n < 3; n++) {
      await page.goto(origin);
      try {
        await collect(page, plan, job, root);
        break;
      } catch (error) {
        if (error.name !== "TimeoutError" || n === 2) throw error;
        retries++;
        await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** n));
      }
    }
  }
  assert.equal(retries, 1);
  console.log(JSON.stringify({ downloaded: plan.jobs.length, retries }));
} finally {
  await browser.close();
}
