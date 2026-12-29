import "./questions";
import {test,expect} from "@playwright/test";
import {mkdirSync} from "node:fs";

test("interactive synthetic dashboard and complete investigation workflow",async({page})=>{
  const errors:string[]=[];page.on("pageerror",e=>errors.push(e.message));
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Waste overview"})).toBeVisible();
  await expect(page.getByText("4.67%",{exact:true})).toBeVisible();
  await expect(page.getByRole("heading",{name:"Defect tag Pareto"})).toBeVisible();
  await expect(page.locator(".barrow").filter({hasText:"D-A"})).toContainText("71.43%");
  await expect(page.getByText("No live connection.",{exact:false})).toBeVisible();
  mkdirSync("test-results/screenshots",{recursive:true});
  await page.screenshot({path:"test-results/screenshots/dashboard-desktop.png",fullPage:true});
  await page.getByRole("button",{name:"Run demo breach scan"}).click();
  await expect(page.getByText("Historical demo scan:",{exact:false})).toBeVisible();
  await expect(page.getByRole("button",{name:"Open case"})).toHaveCount(2);
  await page.getByRole("button",{name:"Run demo breach scan"}).click();
  await expect(page.getByText("Historical demo scan:",{exact:false})).toBeVisible();
  await expect(page.getByRole("button",{name:"Open case"})).toHaveCount(2);
  await page.getByRole("row").filter({hasText:"2020-01-01 00:00 UTC"}).filter({has:page.getByRole("button",{name:"Open case"})}).getByRole("button",{name:"Open case"}).click();
  await expect(page.getByRole("heading",{name:"Investigation detail"})).toBeVisible();
  await expect(page.getByRole("button",{name:"assign",exact:true})).toBeVisible();
  await page.getByLabel("Demo persona").selectOption("operator");
  await expect(page.getByRole("button",{name:"escalate",exact:true})).toHaveCount(0);
  await page.getByLabel("Demo persona").selectOption("manager");
  const draft=page.getByLabel("Action / review note");
  await draft.fill("Unsubmitted observation");
  await page.locator(".caseitem.selected").click();
  await expect(draft).toHaveValue("Unsubmitted observation");
  await page.getByRole("group",{name:"Synthetic machines"}).getByRole("button").first().click();
  await expect(page.locator(".caseitem")).toHaveCount(2);
  await expect(draft).toHaveValue("Unsubmitted observation");
  await page.setViewportSize({width:390,height:844});
  await page.locator(".caseitem.selected").press("Enter");
  const detail=page.getByRole("heading",{name:"Investigation detail"});
  await expect(detail).toBeFocused();
  await expect(detail).toBeInViewport();
  await page.screenshot({path:"test-results/screenshots/selected-case-mobile.png"});
  await page.getByRole("button",{name:"Back to case queue"}).press("Enter");
  await expect(page.getByRole("heading",{name:"Case queue"})).toBeFocused();
  await page.setViewportSize({width:1440,height:1000});
  await draft.fill("");
  await page.getByRole("button",{name:"assign",exact:true}).click();
  await expect(page.getByText("Owner: demo-operator · Version 2",{exact:false})).toBeVisible();
  await page.getByLabel("Demo persona").selectOption("operator");
  await expect(page.getByRole("button",{name:"escalate",exact:true})).toBeVisible();
  await page.getByRole("button",{name:"start",exact:true}).click();
  await expect(page.getByText("Owner: demo-operator · Version 3",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"Ask Waste Agent"}).click();
  await page.getByRole("button",{name:"Selected case guidance"}).click();
  await page.getByRole("button",{name:"Continue with Technical Agent"}).click();
  await page.getByRole("button",{name:"Start agent guidance"}).click();
  await expect(page.getByText("Recorded synthetic waste percent breach:",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"D-A",exact:true}).click();
  await expect(page.getByText("Have you reviewed the synthetic report evidence",{exact:false})).toBeVisible();
  await page.getByLabel("Agent observation / question").fill("Invented evidence reviewed");
  await page.getByRole("button",{name:"Yes, reviewed",exact:true}).click();
  await expect(page.getByText("Is a documented synthetic observation available?",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Observation available",exact:true}).click();
  await expect(page.getByText("Demo recommendation: document the observation",{exact:false})).toBeVisible();
  await page.screenshot({path:"test-results/screenshots/assistant-guidance.png"});
  await page.getByRole("button",{name:"Copy demo recommendation to action note"}).click();
  await expect(page.getByLabel("Action / review note")).toHaveValue(/Demo recommendation/);
  await page.screenshot({path:"test-results/screenshots/agent-conversation-desktop.png",fullPage:true});
  await page.getByLabel("Action / review note").fill("Invented inspection observation");
  await page.getByRole("button",{name:"record action",exact:true}).click();
  await expect(page.getByText("Owner: demo-operator · Version 4",{exact:false})).toBeVisible();
  await page.getByRole("button",{name:"submit review",exact:true}).click();
  await expect(page.getByText("Owner: demo-operator · Version 5",{exact:false})).toBeVisible();
  await expect(page.getByRole("button",{name:"approve",exact:true})).toHaveCount(0);
  await page.getByLabel("Demo persona").selectOption("reviewer");
  await page.getByLabel("Action / review note").fill("Synthetic verification reviewed");
  await page.getByLabel("Post-action report").selectOption({index:1});
  await page.getByRole("button",{name:"approve",exact:true}).click();
  await expect(page.getByText("Owner: demo-operator · Version 6",{exact:false})).toBeVisible();
  await expect(page.locator(".state").first()).toHaveText("investigating");
  await page.screenshot({path:"test-results/screenshots/investigation-desktop.png",fullPage:true});
  await page.reload();
  await page.getByRole("button",{name:/Investigations/}).click();
  await page.getByLabel("Status filter").selectOption("investigating");
  await page.getByRole("button",{name:/Synthetic threshold breach/}).click();
  await expect(page.locator(".state").first()).toHaveText("investigating");
  await expect(page.getByText("Demo recommendation: document the observation",{exact:false})).toBeVisible();
  await page.getByLabel("Demo persona").selectOption("manager");
  await page.getByRole("button",{name:"Administration",exact:true}).click();
  await page.getByLabel("Configuration type").selectOption("defect");
  await page.getByRole("button",{name:"Save draft"}).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await page.getByRole("button",{name:"Publish",exact:true}).click();
  await expect(page.getByText("Version published.")).toBeVisible();
  await page.screenshot({path:"test-results/screenshots/admin-desktop.png",fullPage:true});
  await page.getByLabel("Demo persona").selectOption("operator");
  await expect(page.getByRole("button",{name:"Save draft"})).toHaveCount(0);
  await page.getByRole("button",{name:"Overview",exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole("heading",{name:"Waste overview"})).toBeVisible();
  await expect(page.getByText("4.67%",{exact:true})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:"test-results/screenshots/dashboard-mobile.png",fullPage:true});
  await page.getByLabel("From (UTC)").fill("2020-01-02T00:00");
  await page.getByLabel("To (UTC)").fill("2020-01-02T16:00");
  await page.getByRole("button",{name:"Apply filters"}).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByText("No reports in this window.")).toBeVisible();
  await expect(page.getByText("Tag breakdown unavailable.")).toBeVisible();
  expect(errors).toEqual([]);
});

test("five-month historical analytics and interactive forecast",async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/");
  await expect(page.getByText("4.67%",{exact:true})).toBeVisible();
  await page.getByLabel("Equipment",{exact:true}).selectOption("DEMO-02");
  await page.getByRole("button",{name:"Predictive analytics",exact:true}).click();
  await expect(page.getByText("152 historical reports · 152 contiguous daily observations")).toBeVisible({timeout:30000});
  await expect(page.getByRole("img",{name:"Historical waste, target and illustrative forecast chart"})).toBeVisible();
  await expect(page.getByText("Directional forecast",{exact:true})).toBeVisible();
  await expect(page.getByText(/Horizon 14:.*backtest origins/)).toBeVisible();
  await page.getByLabel("Forecast horizon").selectOption("7");
  await expect(page.getByText(/Horizon 7:.*backtest origins/)).toBeVisible();
  await page.getByLabel("Assumed relative reduction (%)").fill("35");
  await expect(page.getByText(/35% relative reduction from no-action baseline/)).toBeVisible();
  await page.locator(".forecast-chart circle[tabindex]").first().press("Enter");
  await expect(page.getByLabel("Historical report")).not.toHaveValue("");
  await page.getByLabel("Historical report").selectOption({index:1});
  await expect(page.getByText(/Source revision 1 · Ingested/)).toBeVisible();
  await page.screenshot({path:"test-results/screenshots/predictive-desktop.png",fullPage:true});
  await page.getByLabel("Metric",{exact:true}).selectOption("D-A");
  await expect(page.getByText(/152 historical reports/)).toBeVisible();
  await page.setViewportSize({width:390,height:844});
  await expect(page.getByRole("heading",{name:"Advanced analytics & predictive intelligence"})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:"test-results/screenshots/predictive-mobile.png",fullPage:true});
});

test("a browser outside the demo write origins can inspect the dashboard without command controls",async({page})=>{
  await page.route("**/api/v1/workspace",async route=>{
    const response=await route.fetch();
    const data=await response.json();
    expect(data.write_enabled).toBe(true);
    await route.fulfill({response,json:{...data,demo_write_origins:["http://localhost:5173"]}});
  });
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await expect(page.getByText(/Read-only at this address/)).toBeVisible();
  await expect(page.getByText("4.67%",{exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Run demo breach scan"})).toHaveCount(0);
  mkdirSync("test-results/screenshots",{recursive:true});
  await page.screenshot({path:"test-results/screenshots/address-readonly.png"});
  await page.getByRole("button",{name:/Investigations/}).click();
  await expect(page.getByRole("heading",{name:"Case queue"})).toBeVisible();
  await expect(page.getByRole("button",{name:"Create case"})).toHaveCount(0);
  await page.getByRole("button",{name:"Administration",exact:true}).click();
  await expect(page.getByRole("button",{name:"Save draft"})).toHaveCount(0);
});

test("verified mode never falls back to unauthenticated demo",async({page})=>{
  const requests:string[]=[];
  page.on("request",r=>{if(r.url().includes("/api/v1/"))requests.push(r.url());});
  await page.route("**/api/v1/auth/config",route=>route.fulfill({json:{mode:"verified",tenant:"00000000-0000-0000-0000-000000000001",client_id:"00000000-0000-0000-0000-000000000002",scope:"api://00000000-0000-0000-0000-000000000003/Waste.Access"}}));
  await page.goto("/");
  await expect(page.getByRole("button",{name:"Sign in with Microsoft"})).toBeVisible();
  await expect(page.getByLabel("Demo persona")).toHaveCount(0);
  expect(requests.filter(url=>!url.endsWith("/auth/config"))).toEqual([]);
});

test("four synthetic machines show independent results on desktop and mobile",async({page})=>{
  await page.setViewportSize({width:1440,height:1000});
  await page.goto("/");
  const choices=page.getByRole("group",{name:"Synthetic machines"}).getByRole("button");
  const menu=page.getByLabel("Equipment",{exact:true});
  const metric=(name:string)=>page.locator(".cards article").filter({has:page.getByRole("heading",{name,exact:true})}).locator("strong");
  await expect(choices).toHaveCount(4);
  await expect(metric("Production units")).toHaveText("1,500");
  const history=await metric("Reports").innerText()==="2";
  for(const [i,value] of ["70",history?null:"54","110","60"].entries()){
    if(i===3) await page.setViewportSize({width:390,height:844});
    await choices.nth(i).click();
    await expect(menu).toHaveValue("DEMO-0"+(i+1));
    await expect(choices.nth(i)).toHaveAttribute("aria-pressed","true");
    if(value) await expect(metric("Reported waste units")).toHaveText(value);
    await expect(metric("Reports")).toHaveText(history&&i<2?["2","152"][i]:"16");
    if(i===2){
      await page.getByRole("button",{name:"Waste intelligence",exact:true}).click();
      await expect(page.getByRole("region",{name:"Quarter-hour evidence"})).toContainText("64 of 64");
      mkdirSync("test-results/screenshots",{recursive:true});
      await page.screenshot({path:"test-results/screenshots/four-machines.png"});
      await page.getByRole("button",{name:"Reliability",exact:true}).click();
      await page.getByRole("region",{name:"Unplanned stops"}).screenshot({path:"test-results/screenshots/stop-summary.png"});
      await page.getByRole("button",{name:"Overview",exact:true}).click();
    }
  }
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await menu.selectOption("DEMO-01");
  await expect(choices.first()).toHaveAttribute("aria-pressed","true");
  await expect(metric("Weighted waste rate")).toHaveText("4.67%");
});

test("chat | optional model only classifies reads, cannot supply answers or execute writes",async({page})=>{
  const mutations:string[]=[];
  page.on("request",r=>{if(r.method()==="POST")mutations.push(r.url())});
  await page.addInitScript(()=>{
    let calls=0;
    Object.defineProperty(window,"LanguageModel",{configurable:true,value:{
      availability:async()=>"available",
      create:async()=>({
        prompt:async()=>++calls===1?'{"intent":"report"}':calls===2?'{"intent":"report","value":"999%"}':'{"intent":"approve"}',
        destroy(){}
      })
    }});
  });
  await page.goto("/");
  await page.getByRole("button",{name:"Ask Waste Agent"}).click();
  const input=page.getByLabel("Message Waste Agent");
  await page.getByLabel(/on-device language model/).check();
  await input.fill("Summarize these results");await input.press("Enter");
  const log=page.getByRole("log");
  await expect(log).toContainText("On-device model");
  await expect(log).toContainText("4.67%");
  await expect(log).not.toContainText("999%");
  await input.fill("summary");await input.press("Enter");
  await expect(log.locator("article").last()).toContainText("Local classifier");
  await expect(log).not.toContainText("999%");
  await input.fill("summary");await input.press("Enter");
  await expect(log.locator("article")).toHaveCount(3);
  await expect(log.locator("article").last()).toContainText("Local classifier");
  await expect(page.getByRole("button",{name:"Confirm & create case"})).toHaveCount(0);
  expect(mutations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button",{name:"AI assistant",exact:true}).click();
  await expect(log).toContainText("4.67%");
  await page.getByRole("button",{name:"Clear chat"}).click();
  await expect(log).not.toContainText("4.67%");
});

import {readFileSync} from "node:fs";
import {unzipSync,strFromU8} from "fflate";
import {PDFDocument} from "pdf-lib";

test("exports | scoped workbook and PDF use the displayed evidence",async({page})=>{
  await page.goto("/");
  await expect(page.getByText("4.67%",{exact:true})).toBeVisible();
  await expect(page.getByText("Machine coverage gap")).toBeVisible();
  async function save(name:string){
    const [file]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name,exact:true}).click()]);
    return readFileSync(await file.path());
  }
  const files=unzipSync(await save("Excel"));
  const summary=strFromU8(files["xl/worksheets/sheet1.xml"]);
  expect(summary).toContain("DEMO-01");
  expect(summary).toContain("<v>1500</v>");
  expect(summary).toContain("<v>70</v>");
  expect(strFromU8(files["xl/workbook.xml"])).toContain("Hourly reliability");
  const report=await PDFDocument.load(await save("PDF"));
  expect(report.getPageCount()).toBeGreaterThanOrEqual(4);
  await page.getByRole("button",{name:"Machines",exact:true}).click();
  await page.getByLabel("Rank by").selectOption("production");
  await expect(page.locator(".rank-row").filter({hasText:"DEMO-04"})).toContainText("2,400");
  const comparison=unzipSync(await save("Excel"));
  expect(strFromU8(comparison["xl/worksheets/sheet1.xml"])).toContain("<v>2400</v>");
});

test("factory | mixed coverage and filtered workbook",async({page})=>{
  await page.setViewportSize({width:1440,height:960});
  await page.goto("/");
  await page.getByRole("button",{name:"Factory",exact:true}).click();
  const cards=page.locator(".factory .cards strong");
  await expect(cards.nth(2)).toHaveText("Unavailable");
  await page.locator(".fleet-picks button").nth(0).click();
  await page.locator(".fleet-picks button").nth(1).click();
  await expect(cards).toHaveText(["4,400","170","3.86%","105 min"]);
  const [file]=await Promise.all([page.waitForEvent("download"),page.getByRole("button",{name:"Excel",exact:true}).click()]);
  const files=unzipSync(readFileSync(await file.path()));
  expect(strFromU8(files["xl/worksheets/sheet1.xml"])).toContain("<v>4400</v>");
  expect(strFromU8(files["xl/worksheets/sheet2.xml"])).not.toContain("DEMO-01");
  await page.screenshot({path:"test-results/screenshots/factory-filtered.png",fullPage:true});
});

test("decision review | mixed coverage withholds scenarios until scope is comparable",async({page})=>{
  await page.setViewportSize({width:1440,height:960});
  await page.goto("/");
  await page.getByRole("button",{name:"Factory",exact:true}).click();
  const panel=page.locator(".decisions");
  await panel.getByRole("button",{name:"What-if simulator"}).click();
  await expect(panel).toContainText("Unavailable");
  await page.locator(".fleet-picks button").nth(0).click();
  await page.locator(".fleet-picks button").nth(1).click();
  await panel.getByRole("button",{name:"What-if simulator"}).click();
  await page.getByLabel("Reduce waste on").selectOption("DEMO-03");
  await page.getByLabel("Target rate (%)").fill("3");
  await expect(panel).toContainText("148 / 4,400 · 3.36%");
  await expect(panel).toContainText("38 whole waste units");
  await page.screenshot({path:"test-results/screenshots/decisions.png",fullPage:true});
  await panel.getByRole("button",{name:"Data health"}).click();
  await expect(panel).toContainText("Latest interval revision");
  await page.screenshot({path:"test-results/screenshots/report-health.png",fullPage:true});
});

test("analyst | decision handoff keeps per-machine assumptions, ranking and source checks",async({page})=>{
  const writes:string[]=[];
  page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
  await page.setViewportSize({width:1440,height:980});
  await page.goto("/#/assistant");
  const input=page.getByLabel("Message Waste Agent");
  await input.fill("What if DEMO-03 cuts waste by 20% and DEMO-04 by 10%?");
  await input.press("Enter");
  const last=page.getByRole("log").locator("article").last();
  await expect(last).toContainText("142 / 4,400");
  await last.getByRole("button",{name:"View factory"}).click();
  const panel=page.locator(".decisions");
  await expect(panel.getByLabel("Reduction mode")).toHaveValue("split");
  await expect(panel).toContainText("142 / 4,400");
  await panel.getByLabel("Target rate (%)").fill("3");
  await expect(panel).toContainText("Remaining gap · 10");
  await panel.getByLabel("Goal condition").selectOption("below");
  await expect(panel).toContainText("Remaining gap · 11");
  await page.screenshot({path:"test-results/screenshots/analyst-plan.png",fullPage:true});
  await panel.getByRole("button",{name:"Summary",exact:true}).click();
  await panel.getByLabel("Investigation objective").selectOption("blend");
  await expect(panel).toContainText("Tied for first");
  await panel.getByLabel("Unplanned downtime weight").fill("3");
  await expect(panel).toContainText("Machine 4 · 75/100");
  await page.screenshot({path:"test-results/screenshots/analyst-priorities.png",fullPage:true});
  await panel.getByRole("button",{name:"Investigation signals"}).click();
  await expect(panel).toContainText("With minus without");
  await expect(panel).toContainText("linked recurrences");
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:"test-results/screenshots/analyst-signals-mobile.png",fullPage:true});
  expect(writes).toEqual([]);
});

test("advisor | daily plan, contextual challenge and mobile alternatives",async({page})=>{
  const writes:string[]=[];
  page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
  await page.setViewportSize({width:1440,height:980});
  await page.goto("/#/assistant");
  const input=page.getByLabel("Message Waste Agent");
  await input.fill("Daily management briefing for DEMO-03 and DEMO-04");
  await input.press("Enter");
  const last=page.getByRole("log").locator("article").last();
  await expect(last).toContainText("170 / 4,400");
  await page.getByRole("button",{name:"Challenge your recommendation"}).click();
  await expect(last).toContainText("Challenge the ranking");
  await last.getByRole("button",{name:"View factory"}).click();
  const plan=page.locator(".review-plan");
  await expect(plan).toContainText("11 fewer unit equivalents");
  await page.screenshot({path:"test-results/screenshots/daily-plan.png",fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await plan.locator("summary").first().click();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await page.screenshot({path:"test-results/screenshots/daily-mobile.png",fullPage:true});
  expect(writes).toEqual([]);
});

test("operator | separate review constraints, alerts and full-period exclusion",async({page})=>{
 const writes:string[]=[];
 page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
 await page.setViewportSize({width:1440,height:980});
 await page.goto("/#/assistant");
 const input=page.getByLabel("Message Waste Agent");
 const last=page.getByRole("log").locator("article").last();
 await input.fill("What if we take machine 3 offline?");await input.press("Enter");
 await expect(last).toContainText("Unavailable");
 await page.getByRole("button",{name:"Factory",exact:true}).click();
 await page.locator(".fleet-picks button").nth(0).click();
 await page.locator(".fleet-picks button").nth(1).click();
 await page.getByRole("button",{name:"Capacity",exact:true}).click();
 const pane=page.getByRole("region",{name:"Planning constraints"});
 await pane.getByRole("button",{name:"Exclude Machine 3"}).click();
 await expect(pane).toContainText("60 / 2,400");
 await expect(pane).toContainText("short by 5 unit");
 await pane.getByLabel("Review slots").selectOption("1");
 await expect(pane).toContainText("short by 17 unit");
 await pane.getByLabel("Maximum reduction per machine (%)").fill("50");
 await expect(pane).toContainText("Minimum machines · 1");
 await page.screenshot({path:"test-results/screenshots/constraints.png",fullPage:true});
 await page.getByRole("button",{name:"Summary",exact:true}).click();
 const monitor=page.getByRole("region",{name:"Automatic management summary"});
 await expect(monitor).toContainText("170 waste / 4,400");
 await monitor.getByText("Configure review alerts").click();
 await monitor.getByLabel("Stops at least").selectOption("1");
 await expect(monitor).toContainText("2 of 2 machines flagged");
 await page.setViewportSize({width:390,height:844});
 await monitor.scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await monitor.screenshot({path:"test-results/screenshots/alerts-mobile.png"});
 await monitor.getByRole("button",{name:"Reset review alerts"}).click();
 await expect(monitor.getByLabel("Stops at least")).toHaveValue("2");
 expect(writes).toEqual([]);
});
import {studioTests} from "./studio";
studioTests(true);
import "./reasoning";
import "./shift";
import {continuityTests} from "./continuity";continuityTests();
import "./adaptive";
import "./operations";
import "./team";
import "./shift-lab";
import "./command";

import "./factory-demo";
import "./inquiry";
import "./open-shift";
import "./conversation";

import "./assisted";
