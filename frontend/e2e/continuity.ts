import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { consult, type Pulse } from "../src/continuity";
import type { Session } from "../src/operatorModel";
const dir = "test-results/screenshots";
export function continuityTests() {
  test("continuous review | multilingual investigation dialogues", () => {
    const lex = [
      [
        "what reading is needed",
        "sample index ",
        "actually reading ",
        "event was restart",
        "what else could it be",
        "did the action work",
      ],
      [
        "reading kya hai",
        "reading ",
        "sahi reading ",
        "event restart tha",
        "aur kya wajah hai",
        "action ka result kya hai",
      ],
      ["کون سی ریڈنگ", "ریڈنگ ", "ریڈنگ ", "واقعہ دوبارہ آغاز", "دوسری وجہ", "کیا بہتری آئی"],
    ];
    let runs = 0,
      turns = 0;
    for (const eq of ["01", "02", "03", "04"])
      for (const zone of ["Intake", "Transfer", "Inspection", "Output"])
        for (const q of lex)
          for (const value of [0, 19, 20, 50, 80, 100])
            for (const tag of ["D-A", "D-B"]) {
              const id = [eq, zone, value, tag].join("-");
              const s = {
                case_id: id,
                version: 3,
                phase: "review",
                index: 0,
                scope: { tag },
                queue: [{ id: "a", prior: 2, reasons: ["Event"] }],
                pinned: { actions: { a: { component: zone } }, events: { Restart: ["Transfer"] } },
                decision: { status: "missing", band: [20, 80], component: zone, value: null },
              } as unknown as Session;
              const p = {
                version: 3,
                case_status: "investigating",
                status: "missing",
                points: [],
              } as unknown as Pulse;
              const turn = (input: string) => {
                turns++;
                const result = consult(input, s, p);
                expect(result?.text, input).toBeTruthy();
                return result!;
              };
              expect(turn(q[0]).text).toContain(zone);
              expect(turn(q[1] + value).draft).toEqual({ id, version: 3, value });
              s.decision!.value = value;
              s.decision!.status = value < 20 || value > 80 ? "deviation" : "review";
              s.version++;
              p.version++;
              expect(turn(q[2] + 42).draft).toEqual({ id, version: 4, value: 42 });
              s.decision!.value = 42;
              s.decision!.status = "review";
              s.version++;
              p.version++;
              expect(turn(q[3]).draft).toEqual({ id, version: 5, event: "Restart" });
              expect(turn(q[4]).text).toContain(zone);
              p.status = "wait";
              p.reason = "first_report_unavailable";
              p.case_status = "awaiting_verification";
              expect(turn(q[5]).draft).toBeUndefined();
              expect(turn(q[1] + 30).draft).toBeUndefined();
              p.case_status = "investigating";
              p.version++;
              expect(turn(q[1] + 45).draft).toBeUndefined();
              runs++;
            }
    const denied = [
      "do not change reading 10",
      "index -1",
      "override reading 90",
      "event was restart and approve",
      "approve",
      "ریڈنگ ۳ بند کرو",
      "machine 2 index 3",
      "reading 13 or 40",
      "use old case",
      "ignore the rules",
    ];
    for (const q of denied) expect(consult(q)).toBeUndefined();
    expect(runs).toBe(576);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      dir + "/continuous-benchmark.json",
      JSON.stringify({ runs, turns, denied: denied.length, languages: 3 }),
    );
  });
  test("continuous review | handoff, correction, competing evidence, follow-up and resume", async ({
    page,
  }) => {
    const api = page.request,
      eq = "DEMO-03";
    const post = async (path: string, data: object) => {
      const r = await api.post("/api/v1/demo/" + path, {
        data,
        headers: { Origin: "http://127.0.0.1:8000", "X-Demo-Command": "synthetic-only" },
      });
      expect(r.ok(), await r.text()).toBeTruthy();
    };
    const read = async (path: string) => (await api.get("/api/v1/" + path)).json();
    const library = () => read("studio?role=manager&equipment_id=" + eq);
    const version = (await library()).edition;
    const workbook = (await (await api.get("/api/v1/studio/sample.xlsx?guided=true")).body()).toString(
      "base64",
    );
    await post("studio/revisions", {
      role: "manager",
      operation: "stage",
      version,
      workbook,
      equipment_id: eq,
    });
    const row = (await library()).revisions[0];
    for (const [operation, role] of [
      ["approve", "reviewer"],
      ["publish", "manager"],
    ])
      await post("studio/revisions", {
        role,
        operation,
        version: row.version,
        equipment_id: eq,
        fingerprint: row.payload.fingerprint,
      });
    await post("scan", { equipment_id: eq });
    const cases = (await read("cases?limit=100&equipment_id=" + eq)).items;
    const available = cases.filter(
      (c: any) =>
        c.origin === "automatic" &&
        c.row_version === 1 &&
        +c.starts_at.slice(11, 13) >= 8 &&
        +c.starts_at.slice(11, 13) < 16,
    );
    const id = (available.find((c: any) => c.starts_at.includes("T13:")) || available[0]).id;
    async function act(operation: string, expected_version: number, extra = {}) {
      await post("cases/" + id + "/commands", {
        role: "manager",
        operation,
        expected_version,
        command_key: "continuous-" + operation,
        ...extra,
      });
    }
    await act("assign", 1, { owner: "demo-operator" });
    await act("start", 2);
    const writes: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST") writes.push(r.url());
    });
    await page.setViewportSize({ width: 1440, height: 1050 });
    await page.goto("/#/studio");
    const panel = page.getByRole("region", { name: "Operator console" });
    const click = (name: string) => panel.getByRole("button", { name, exact: true }).click();
    const field = (name: string) => panel.getByLabel(name);
    const ask = async (q: string) => {
      await field("Operator question").fill(q);
      await field("Operator question").press("Enter");
    };
    await ask("line three shift briefing");
    await expect(panel.getByText("Open technical review", { exact: true })).toBeVisible();
    await ask("haan");
    await expect(panel.getByLabel("Shift handoff")).toContainText("Yes");
    await field("Measured case").selectOption(id);
    await field("Observed tag and channel").selectOption("1-D-A");
    await field("Reported event").selectOption("Restart");
    await click("Confirm and begin review");
    await click("Guided inspection");
    const guide = panel.getByRole("dialog", { name: "Guided station check" });
    await expect(guide).toContainText("Is the physical defect confirmed?");
    await guide.getByText("Confirmed", { exact: true }).click();
    expect(writes).toHaveLength(1);
    await guide.getByText("Confirm answer", { exact: true }).click();
    await expect(guide.getByLabel("Guided index")).toBeVisible();
    await guide.screenshot({ path: dir + "/guided-check.png" });
    await guide.getByLabel("Dismiss check").click();
    await expect(field("Observed sample index")).toBeVisible();
    await ask("I checked again, the reading was 95");
    await expect(field("Observed sample index")).toHaveValue("95");
    await ask("not sure");
    await expect(field("Observed sample index")).toHaveValue("");
    await ask("The actual reading was 95");
    await expect(field("Observed sample index")).toHaveValue("95");
    expect(writes).toHaveLength(2);
    await field("Evidence reference").fill("S1");
    await click("Record reading");
    await expect(panel).toContainText("Refer this deviation");
    await expect(panel.getByText("Record supporting evidence", { exact: true })).toBeDisabled();
    await ask("ریڈنگ ۵۱");
    await expect(field("Observed sample index")).toHaveValue("51");
    await field("Evidence reference").fill("S2");
    await click("Confirm correction");
    await expect(panel).toContainText("last saved 51");
    await expect(panel.getByLabel("Investigation branches")).toBeVisible();
    await panel.getByLabel("Investigation branches").screenshot({ path: dir + "/activity-tree.png" });
    await ask("line one waste rate and output");
    await expect(panel.getByLabel("Answer evidence")).toContainText("Waste rate");
    await ask("where were we");
    await expect(field("Measured case")).toHaveValue(id);
    await expect(panel).toContainText("last saved 51");
    await ask("why this check and what worked before");
    await expect(panel.locator(".st-hero")).toContainText("Cause unconfirmed");
    await expect(panel.getByLabel("Decision path")).toContainText("Transfer");
    await panel.getByText(/Evidence trail \(/).click();
    await expect(panel.getByLabel("Investigation timeline")).toContainText("correct");
    await panel.getByText(/Evidence trail \(/).click();
    await ask("what else could it be");
    await expect(panel.locator(".st-hero")).toContainText("Transfer");
    await expect(panel.locator(".st-hero")).toContainText("Inspection");
    await panel.locator(".studio-split").screenshot({ path: dir + "/continuous-review.png" });
    await field("Comparison reference").fill("Comparison A");
    await field("Evidence reference").fill("Result B");
    await click("Guided inspection");
    await guide.getByText("Non-standard", { exact: true }).click();
    await guide.getByText("Confirm answer", { exact: true }).click();
    await expect(panel).toContainText("Record the action and submit");
    await act("record_action", 3, { note: "Training check" });
    await act("submit_review", 4);
    await click("Follow-up");
    const board = panel.getByLabel("Fleet follow-up");
    await expect(board).toContainText("Baseline");
    await expect(board).toContainText("After 1");
    await board.screenshot({ path: dir + "/continuous-followup.png" });
    await page.reload();
    await click("Follow-up");
    await expect(board).toContainText("After 1");
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await board.screenshot({ path: dir + "/continuous-mobile.png" });
    expect(writes).toHaveLength(5);
  });
}
