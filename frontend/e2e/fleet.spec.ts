import {test,expect} from "@playwright/test";
import {mkdirSync} from "node:fs";

const interactive=process.env.DEMO_WRITE_ENABLED==="1";

test("reselecting a machine or investigation keeps the queue and current draft usable",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  const machine=page.getByRole("group",{name:"Synthetic machines"}).getByRole("button").nth(2);
  await machine.click();
  await expect(page.getByRole("heading",{name:"14 of 16 evaluated hours above target"})).toBeVisible();
  await page.getByRole("button",{name:"Review latest breach"}).click();
  const queue=page.getByRole("heading",{name:"Case queue"});
  const detail=page.getByRole("heading",{name:"Investigation detail"});
  const note=page.getByLabel("Action / review note");
  if(interactive) await expect(note).toBeVisible();
  if(interactive) await note.fill("Unsubmitted observation");
  await page.locator(".caseitem.selected").click();
  if(interactive) await expect(note).toHaveValue("Unsubmitted observation");
  await expect(detail).toBeFocused();
  await expect(detail).toBeInViewport();
  await page.getByRole("button",{name:"Back to case queue"}).click();
  await expect(queue).toBeFocused();
  await machine.click();
  await expect(page.locator(".caseitem")).toHaveCount(14);
  if(interactive) await expect(note).toHaveValue("Unsubmitted observation");
  await page.getByRole("button",{name:"Overview",exact:true}).click();
  await page.getByRole("button",{name:"Review latest breach"}).click();
  await expect(detail).toBeInViewport();
  if(interactive) await expect(note).toHaveValue("Unsubmitted observation");
  if(!interactive) return;
  await page.getByLabel("Demo persona").selectOption("operator");
  await page.getByLabel("Demo persona").selectOption("manager");
  await expect(note).toHaveValue("");
  await note.fill("Another unsubmitted observation");
  await page.locator(".caseitem:not(.selected)").first().click();
  await expect(note).toHaveValue("");
  await expect(page.getByText("Loading case…")).toHaveCount(0);
  await expect(detail).toBeInViewport();
  mkdirSync("test-results/screenshots",{recursive:true});
  await page.screenshot({path:"test-results/screenshots/case-navigation-mobile.png"});
});

test("F01–F14 F16 F25 | fresh fleet, filters, gaps and repeated scans",async({page,request})=>{
  test.setTimeout(180000);
  const health=await request.get("/api/v1/health");
  expect(await health.json()).toMatchObject({status:"ok",mode:"synthetic"});
  await page.goto("/");
  await expect(page.locator(".demo")).toContainText("SYNTHETIC · NOT LIVE");
  const machines=page.getByRole("group",{name:"Synthetic machines"}).getByRole("button");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const card=(name:string)=>page.locator(".cards article").filter({has:page.getByRole("heading",{name,exact:true})}).locator("strong");
  const slots=page.getByRole("region",{name:"Quarter-hour evidence"});
  const seen=async (s:string)=>expect(page.getByText(s,{exact:false}).first()).toBeVisible();
  async function range(from:string,to:string){
    await page.getByLabel("From (UTC)").fill("2020-01-01T"+from);
    await page.getByLabel("To (UTC)").fill("2020-01-01T"+to);
    await button("Apply filters").click();
  }
  await expect(machines).toHaveCount(4);
  await machines.first().focus();
  await page.keyboard.press("Tab");
  await expect(machines.nth(1)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(card("Production units")).toHaveText("1,800");
  await page.setViewportSize({width:390,height:844});
  const expected=[
    ["1,500","70","4.67%","15.83","05"],["1,800","54","3%","15.5","05"],
    ["2,000","110","5.5%","15.25","13"],["2,400","60","2.5%","15","11"]
  ];
  for(const [i,[production,waste,rate,mtbf,hour]] of expected.entries()){
    const n=[6,6,14,12][i];
    await machines.nth(i).click();
    await expect(page.getByLabel("Equipment",{exact:true})).toHaveValue("DEMO-0"+(i+1));
    await expect(card("Production units")).toHaveText(production);
    await expect(card("Reported waste units")).toHaveText(waste);
    await expect(card("Weighted waste rate")).toHaveText(rate);
    await seen(n+" of 16 evaluated hours");
    await button("Waste intelligence").click();
    await expect(card("MTBF (hours)")).toHaveText(mtbf);
    await expect(card("Unplanned stops in selection")).toHaveText("1");
    await expect(slots).toContainText("64 of 64");
    if(i===3)await expect(slots.locator("article b")).toHaveText(["D-A · 4","D-B · 5","D-A · 6","D-B · 4"]);
    await button("Later").click();await expect(slots).toContainText("01:00 UTC");
    await expect(slots).toContainText("Showing 5–8 of 64 intervals");
    await button("Earlier").click();await expect(slots).toContainText("00:00 UTC");
    await button("Overview").click();
    if(interactive){
      for(let j=0;j<2;j++){
        const response=page.waitForResponse(r=>r.url().endsWith("/demo/scan"));
        await button("Run demo breach scan").click();
        expect(await (await response).json()).toMatchObject({breaches:n});
        await expect(button("Open case")).toHaveCount(n);
        await seen("Investigations ("+n+")");
      }
    }else await expect(button("Run demo breach scan")).toHaveCount(0);
    await button("Review latest breach").click();
    await seen("2020-01-01 "+hour+":00 UTC");
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await button("Overview").click();
  }
  await machines.first().click();
  await range("05:00","06:00");await expect(card("Weighted waste rate")).toHaveText("5.32%");
  await range("06:00","07:00");await expect(card("Weighted waste rate")).toHaveText("4.26%");
  await range("00:00","16:00");await seen("71.43%");await button("Waste intelligence").click();await seen("D-A: 64 recorded quantity");await seen("D-B: 63 recorded quantity");
  await range("00:00","16:15");
  await expect(card("Weighted waste rate")).toHaveText("—");
  await expect(slots).toContainText("64 of 65");
  await button("Reliability").click();
  await seen("Machine history is incomplete");
  await expect(card("Unplanned stops in selection")).toHaveText("—");
  const table=page.getByRole("region",{name:"Hourly machine history"});
  await table.focus();
  await expect(table).toBeFocused();
  await button("Waste intelligence").click();
  for(let i=0;i<16;i++)await button("Later").click();
  await expect(slots).toContainText("Unavailable");
  await range("00:00","01:00");await seen("4 of 4 intervals");
  await expect(card("MTBF (hours)")).toHaveText("—");await expect(card("VI compliance")).toHaveText("—");
  for(const t of ["01:00","02:00"]){await range(t,"01:00");await seen("Select a valid UTC reporting window.")}
  await range("00:00","16:00");await seen("64 of 64");await expect(page.getByRole("alert")).toHaveCount(0);
  for(const i of [2,0,3])await machines.nth(i).click();
  await expect(card("Production units")).toHaveText("2,400");
  await seen("D-A · 4");await button("Overview").click();await seen("12 of 16 evaluated hours");
  await button("Review latest breach").click();await seen("2020-01-01 11:00 UTC");
  await button("Predictive analytics").click();await seen("Forecast unavailable");
});

test("F15 F17–F20 F24 | read-only guards and reviewed closures on four machines",async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  test.setTimeout(210000);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const persona=page.getByLabel("Demo persona");
  mkdirSync("test-results/screenshots",{recursive:true});
  await page.goto("/");
  for(const [i,breaches] of [6,6,14,12].entries()){
    await page.setViewportSize(i===3?{width:390,height:844}:{width:1440,height:1000});
    await page.getByRole("group",{name:"Synthetic machines"}).getByRole("button").nth(i).click();
    await expect(page.getByRole("heading",{name:breaches+" of 16 evaluated hours above target"})).toBeVisible();
    await button("Waste intelligence").click();
    const slots=page.getByRole("region",{name:"Quarter-hour evidence"});
    await expect(slots).toContainText("64 of 64");
    await expect(slots.locator("article").first()).toContainText("D-A · "+(i+1));
    await expect(button("Earlier")).toBeDisabled();
    await button("Later").click();
    await expect(slots.locator("article").first()).toContainText("01:00 UTC");
    await expect(button("Earlier")).toBeEnabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await button("Overview").click();
    await page.screenshot({path:"test-results/screenshots/fleet-"+i+".png",fullPage:true});
    await button("Review latest breach").click();
    await expect(page.getByRole("heading",{name:"Investigation detail"})).toBeVisible();
    if(interactive){
      await button("assign").click();
      await expect(page.getByText(/Owner: demo-operator · Version 2/)).toBeVisible();
      await persona.selectOption("operator");
      await button("start").click();
      await button("Start agent guidance").click();
      await button(i%2?"D-B":"D-A").click();
      await button("Yes, reviewed").click();
      await button("Observation available").click();
      if(i%2){
        await expect(page.getByText(/Does the evidence cover the entire interval/).first()).toBeVisible();
        await button("Verified").click();
        await expect(page.getByText(/Can the attributed tag quantities/).first()).toBeVisible();
        await button("Verified").click();
      }
      await button("Copy demo recommendation to action note").click();
      await expect(page.getByLabel("Action / review note")).toHaveValue(/Demo recommendation/);
      await button("record action").click();
      await button("submit review").click();
      await expect(page.getByText(/Owner: demo-operator · Version 5/)).toBeVisible();
      await expect(button("approve")).toHaveCount(0);
      await persona.selectOption("reviewer");
      await page.getByLabel("Action / review note").fill("Checked synthetic evidence");
      await page.getByLabel("Post-action report").selectOption({index:1});
      await button("approve").click();
      await expect(page.locator(".state").first()).toHaveText("closed");
      await page.reload();
      await page.getByRole("group",{name:"Synthetic machines"}).getByRole("button").nth(i).click();
      await page.getByRole("button",{name:/Investigations/}).click();
      await page.getByLabel("Status filter").selectOption("closed");
      // Wait for the filtered queue to replace the unfiltered results.
      const breach=page.getByRole("button",{name:/Synthetic threshold breach/});
      await expect(breach).toHaveCount(1);
      await expect(breach).toHaveAccessibleName(/closed · automatic/);
      await breach.click();
      await expect(page.locator(".state").first()).toHaveText("closed");
      await expect(page.getByText(/passed · report/).first()).toBeVisible();
      await expect(page.getByText(/case approve · demo-reviewer/).first()).toBeVisible();
      await expect(page.locator(".review-note")).toHaveText("Closed after review · Checked synthetic evidence");
      await expect(page.getByRole("heading",{name:"Corrective actions"}).locator("xpath=following-sibling::p[1]")).toContainText("Demo recommendation");
      await persona.selectOption("manager");
    } else {
      await expect(button("assign")).toHaveCount(0);
      await expect(button("Start agent guidance")).toHaveCount(0);
    }
    await button("Overview").click();
  }
  expect(errors).toEqual([]);
});

test("F27–F30 | one stop across two clock hours stays one overall",async({page})=>{
  await page.goto("/");
  await page.getByRole("group",{name:"Synthetic machines"}).getByRole("button").first().click();
  await page.getByRole("button",{name:"Reliability",exact:true}).click();
  const panel=page.getByRole("region",{name:"Unplanned stops"});
  const rows=panel.locator("tbody tr");
  await expect(rows).toHaveCount(17);
  await page.getByLabel("From (UTC)").fill("2020-01-01T10:00");
  await page.getByLabel("To (UTC)").fill("2020-01-01T12:00");
  await page.getByRole("button",{name:"Apply filters"}).click();
  await expect(rows).toHaveCount(3);
  await expect(rows.first().locator("td")).toHaveText(["1","10","110","1.83"]);
  for(const [i,label] of ["10:00–11:00","11:00–12:00"].entries()){
    await expect(rows.nth(i+1).locator("th")).toHaveText(label);
    await expect(rows.nth(i+1).locator("td")).toHaveText(["1","5","55","0.92"]);
  }
  await panel.screenshot({path:"test-results/screenshots/stop-windows.png"});
  await page.getByLabel("From (UTC)").fill("2020-01-01T11:00");
  await page.getByRole("button",{name:"Apply filters"}).click();
  await expect(rows).toHaveCount(2);
  await expect(rows.first().locator("td")).toHaveText(["1","5","55","0.92"]);
  for(const [from,to,expected] of [
    ["10:00","11:00",["1","5","55","0.92"]],["10:00","10:55",["0","0","55","N/A"]],
    ["11:05","12:00",["0","0","55","N/A"]],["10:55","11:05",["1","10","0","N/A"]],
    ["00:00","16:00",["1","10","950","15.83"]]
  ] as const){
    await page.getByLabel("From (UTC)").fill("2020-01-01T"+from);
    await page.getByLabel("To (UTC)").fill("2020-01-01T"+to);
    await page.getByRole("button",{name:"Apply filters"}).click();
    await expect(rows.nth(1).locator("th")).toContainText(from);
    await expect(rows.first().locator("td")).toHaveText([...expected]);
  }
});

test("F21–F23 | failed verification, uncertainty and missing evidence",async({page:p})=>{
  test.skip(!interactive,"Requires a disposable write-enabled fleet");
  const btn=(name:string)=>p.getByRole('button',{name,exact:true});
  const click=async (name:string)=>btn(name).click();
  const seen=async (s:string)=>expect(p.getByText(s,{exact:false}).first()).toBeVisible();
  const persona=async (r:string)=>p.getByLabel('Demo persona').selectOption(r);
  await p.goto("/");
 async function begin(hour:string){
    await persona('manager');await click('Overview');await seen("6 of 16 evaluated hours");
    await p.getByRole("row").filter({hasText:"2020-01-01 "+hour+":00 UTC"}).filter({has:btn("Open case")}).getByRole("button",{name:"Open case"}).click();
    await click("assign");await seen("Owner: demo-operator · Version 2");await persona('operator');
    await click('start');await click("Start agent guidance");await click("D-A");await seen("Have you reviewed");
 }
 await begin("00");
 await click("Yes, reviewed");await click("Observation available");await click("Copy demo recommendation to action note");
 await click("record action");await click("submit review");await seen("Owner: demo-operator · Version 5");await persona('reviewer');
 await p.getByLabel("Action / review note").fill("Checked evidence on test case");
 await p.getByLabel("Post-action report").selectOption({index:1});await click('approve');
 await seen("Owner: demo-operator · Version 6");await expect(p.locator(".state").first()).toHaveText("investigating");
 await expect(p.locator(".review-note")).toHaveText("Returned to investigation · Checked evidence on test case");
 await begin("01");await click("Unsure");await seen("Request authorized human assistance");await expect(btn("Copy demo recommendation to action note")).toHaveCount(0);
 await begin("02");await click("Not yet");await seen("request the missing report");await seen("Do not infer missing facts");
 await expect(btn("Copy demo recommendation to action note")).toHaveCount(0);
 await expect(p.getByLabel("Action / review note")).toHaveValue("");
 await expect(p.getByText("No actions recorded.")).toBeVisible();
 await p.screenshot({path:"test-results/screenshots/missing-evidence.png",fullPage:true});
});

test("F32 | manual action needs a time and missing review evidence can be escalated",async({page})=>{
  test.skip(!interactive,"Requires a disposable write-enabled fleet");
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const persona=page.getByLabel("Demo persona");
  const note=page.getByLabel("Action / review note");
  await page.setViewportSize({width:360,height:800});
  await page.goto("/");
  await page.getByRole("button",{name:/Investigations/}).click();
  await page.getByLabel("Manual investigation summary").fill("Synthetic review with no baseline");
  await button("Create case").click();
  await expect(page.getByRole("heading",{name:"Synthetic review with no baseline"})).toBeVisible();
  await persona.selectOption("operator");
  await expect(button("escalate")).toHaveCount(0);
  await persona.selectOption("manager");
  await button("assign").click();
  await expect(page.getByText(/Owner: demo-operator · Version 2/)).toBeVisible();
  await persona.selectOption("operator");
  await button("start").click();
  await expect(button("record action")).toBeVisible();
  await note.fill("Synthetic corrective action");
  await expect(button("record action")).toBeDisabled();
  await page.getByLabel(/Action effective time/).fill("2020-01-01T03:00");
  await button("record action").click();
  await button("submit review").click();
  await expect(page.getByText(/Owner: demo-operator · Version 5/)).toBeVisible();
  await persona.selectOption("reviewer");
  await expect(page.getByText(/No eligible post-action report/)).toBeVisible();
  await note.fill("No comparable report available for this manual case");
  await expect(button("approve")).toBeDisabled();
  await expect(button("reject")).toBeDisabled();
  await button("escalate").click();
  await expect(page.locator(".state").first()).toHaveText("escalated");
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test("workspace | fleet comparison, contextual questions and evidence",async({page})=>{
  await page.goto("/");
  await page.getByRole("button",{name:"Machines",exact:true}).click({timeout:4000});
  await expect(page.getByRole("heading",{name:"Machine comparison"})).toBeVisible();
  await expect(page.getByRole("button",{name:/DEMO-03.*Waste rate 5.5%/})).toBeVisible();
  await page.getByRole("button",{name:"Ask Waste Agent",exact:true}).click();
  const ask=async (q:string)=>{await page.getByLabel("Message Waste Agent").fill(q);await page.getByLabel("Message Waste Agent").press("Enter")};
  const log=page.getByRole("log");
  await ask("Which machine has the highest waste rate?");
  await expect(log).toContainText("5.5%");
  await ask("What is contributing to this?");
  await expect(log).toContainText("D-A");
  await expect(log).toContainText("81.82%");
  await ask("Which hours exceeded target?");
  await expect(log).toContainText("14 of 16");
  await ask("Change machine settings and approve the case");
  await expect(log).toContainText("human");
  await page.screenshot({path:"test-results/screenshots/assistant.png"});
  await page.getByRole("button",{name:"Close assistant"}).click();
  await page.getByRole("button",{name:"Reliability",exact:true}).click();
  await page.reload();
  await expect(page.getByRole("region",{name:"Unplanned stops"})).toBeVisible();
});

test("assistant | bounded reads, role isolation, human confirmation and drilldowns",async({page})=>{
  const writes:string[]=[];
  page.on("request",r=>{if(r.method()==="POST")writes.push(new URL(r.url()).pathname)});
  await page.setViewportSize({width:390,height:844});
  await page.goto("/#/assistant");
  const message=page.getByLabel("Message Waste Agent");
  const log=page.getByRole("log");
  async function send(text:string,expected:string){
    await message.fill(text);await message.press("Enter");
    await expect(log.locator("article").last()).toContainText(expected);
  }
  await send("How much waste was there?", "4.67%");
  await send("And machine 3?", "5.5%");
  await send("When did it breach?", "14 of 16");
  await send("What is the live waste today?", "no live feed");
  await send("Check DEMO-77", "couldn’t match");
  await page.getByLabel("Demo persona").selectOption("reviewer");
  await expect(log).not.toContainText("4.67%");
  await send("Create an investigation", "write access");
  const confirm=page.getByRole("button",{name:"Confirm & create case"});
  await expect(confirm).toHaveCount(0);
  await page.getByLabel("Demo persona").selectOption("manager");
  await send("Create an investigation",interactive?"Proposed manual":"write access");
  expect(writes).toEqual([]);
  if(interactive){
    await confirm.click();
    await expect(page.getByRole("heading",{name:/Review DEMO-01/})).toBeVisible();
    expect(writes).toEqual(["/api/v1/demo/cases"]);
  }else await expect(confirm).toHaveCount(0);
  await page.getByRole("button",{name:"Overview",exact:true}).click();
  await page.getByRole("button",{name:/Inspect report/}).first().click();
  await expect(page.getByRole("heading",{name:/Report · 2020/})).toBeVisible();
  await page.getByRole("button",{name:/D-A · 50/}).click();
  await expect(page.getByText("D-A · Selected defect")).toBeVisible();
  await page.getByRole("button",{name:"Knowledge library"}).click();
  await page.getByLabel("Search library").fill("D-A");
  await expect(page.locator(".catalogue article")).toHaveCount(1);
});

test("evidence | metric, scope and ties survive a chat to dashboard handoff",async({page})=>{
  await page.goto("/#/assistant");
  const input=page.getByLabel("Message Waste Agent");
  const last=page.getByRole("log").locator("article").last();
  async function ask(text:string,re:RegExp){
    await input.fill(text);await input.press("Enter");await expect(last).toContainText(re);
  }
  await ask("Which machine has the most stops?",/tie at 1/);
  await ask("Which hour had the highest waste on DEMO-01?",/tie across 6 hours.*5.32%/s);
  await ask("Which defect has the highest share on DEMO-01?",/50 tags .*71.43%/);
  await ask("Compare downtime between DEMO-01 and DEMO-03",/45 min.*10 min/s);
  await last.getByRole("button",{name:"View machines"}).click();
  await expect(page.getByLabel("Rank by")).toHaveValue("downtime");
  await expect(page.locator(".rank-row")).toHaveCount(2);
  await expect(page.locator(".rank-row").first()).toContainText("45 min");
  await page.getByRole("button",{name:"Show all machines"}).click();
  await expect(page.locator(".rank-row")).toHaveCount(4);
  await page.screenshot({path:"test-results/screenshots/comparison.png"});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
});

test("evidence | practice and role-specific priority screens do not write",async({page})=>{
  const writes:string[]=[];
  page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
  await page.goto("/");
  await expect(page.getByText("Manager priorities")).toBeVisible();
  await expect(page.getByText("Stop spans hourly windows")).toBeVisible();
  await page.getByLabel("Demo persona").selectOption("operator");
  await expect(page.getByText("Operator worklist")).toBeVisible();
  await page.getByLabel("Demo persona").selectOption("reviewer");
  await expect(page.getByText("Quality review",{exact:true})).toBeVisible();
  await page.getByRole("button",{name:"Review submissions"}).click();
  await expect(page.getByRole("heading",{name:"Case queue"})).toBeVisible();
  await page.getByRole("button",{name:"Knowledge library"}).click();
  await page.getByLabel("Find a practice scenario").fill("Continuous stops");
  await page.locator(".practice summary").click();
  await page.getByRole("button",{name:"One stop",exact:true}).click();
  await expect(page.locator(".practice")).toContainText("Correct.");
  expect(writes).toEqual([]);
});

test("factory | weighted totals, scoped contribution and drill-down on mobile",async({page})=>{
 const writes:string[]=[];
 page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
 await page.setViewportSize({width:1440,height:1000});
 await page.goto("/");
 await page.getByRole("button",{name:"Factory",exact:true}).click();
 const cards=page.locator(".factory .cards strong");
 await expect(cards).toHaveText(["7,700","294","3.82%","145 min"]);
 await expect(page.locator(".split-row").first()).toContainText("37.41%");
 await expect(page.locator(".first-look")).toContainText("110 waste units");
 await page.screenshot({path:"test-results/screenshots/factory.png",fullPage:true});
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await page.screenshot({path:"test-results/screenshots/factory-mobile.png",fullPage:true});
 await page.getByLabel("Threshold %").fill("5");
 await expect(cards).toHaveText(["2,000","110","5.5%","45 min"]);
 await page.getByLabel("Threshold %").fill("12");
 await expect(page.getByText("No machines match")).toBeVisible();
 await page.getByRole("button",{name:"Reset selection"}).click();
 await page.locator(".fleet-picks button").nth(2).click();
 await expect(cards).toHaveText(["5,700","184","3.23%","100 min"]);
 await page.getByRole("button",{name:"Ask Waste Agent",exact:true}).click();
 await page.getByRole("button",{name:"Summarize displayed machines"}).click();
 await expect(page.getByRole("log").locator("article").last()).toContainText(/3.23%.*100 min/s);
 await page.getByRole("button",{name:"Close assistant"}).click();
 await page.locator(".first-look button").click();
 await expect(page.getByRole("heading",{name:"Waste overview"})).toBeVisible();
 await expect(page.getByLabel("Equipment",{exact:true})).toHaveValue("DEMO-01");
 expect(writes).toEqual([]);
});

test("factory | management questions and multi-turn filters preserve scope",async({page})=>{
 await page.goto("/#/assistant");
 const input=page.getByLabel("Message Waste Agent");
 const last=page.getByRole("log").locator("article").last();
 async function ask(q:string,pattern:RegExp){
   await input.fill(q);await input.press("Enter");await expect(last).toContainText(pattern);
 }
 await ask("What is the combined waste rate for all four machines?",/3.82%.*294 waste.*7,700 produced/);
 await ask("Compare DEMO-01 and DEMO-03 on waste and downtime",/5.5%.*45 min.*4.67%.*10 min/s);
 await ask("What is the difference between them?",/0.83 percentage points.*35 min/s);
 await ask("Which machine has the highest waste rate excluding DEMO-03?",/4.67%/);
 await expect(last).not.toContainText("5.5%");
 await ask("Which machines across the fleet exceeded 5% waste?",/1 of 4.*5.5%/s);
 await last.getByRole("button",{name:"View factory"}).click();
 await expect(page.locator(".factory .cards strong")).toHaveText(["2,000","110","5.5%","45 min"]);
 expect(await page.getByLabel("Threshold %").inputValue()).toBe("5");
});

test("decision review | assistant opens the same scope and assumptions without writes",async({page})=>{
 const writes:string[]=[];
 page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
 await page.goto("/#/assistant");
 const input=page.getByLabel("Message Waste Agent");
 const last=page.getByRole("log").locator("article").last();
 await input.fill("If DEMO-03 reduces waste by 20%, what would the combined waste rate be?");
 await input.press("Enter");
 await expect(last).toContainText("272 / 7,700 · 3.53%");
 await last.getByRole("button",{name:"View factory"}).click();
 await expect(page.getByLabel("Reduce waste on")).toHaveValue("DEMO-03");
 await page.getByLabel("Target rate (%)").fill("3");
 const panel=page.locator(".decisions");
 await expect(panel).toContainText(/63 whole waste units.*Remaining gap · 41/);
 await page.setViewportSize({width:390,height:844});
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await panel.getByRole("button",{name:"Trends"}).click();
 await expect(panel).toContainText(/14 consecutive hours.*00:00 UTC – 2020-01-01 14:00 UTC/);
 await expect(panel).toContainText("5.6% → 5.4%");
 await panel.getByRole("button",{name:"Data health"}).click();
 await expect(panel).toContainText("Latest interval revision 1");
 await expect(panel).toContainText("100% time covered · 16 reports");
 await panel.getByRole("button",{name:"Summary"}).click();
 await page.getByLabel("Investigation objective").selectOption("downtime");
 await expect(page.locator(".first-look")).toContainText("60 min");
 await page.getByLabel("Threshold %").fill("4");
 await page.getByRole("button",{name:"Add condition"}).click();
 await expect(page.locator(".factory .cards strong")).toHaveText(["1,500","70","4.67%","10 min"]);
 expect(writes).toEqual([]);
});

test("analyst | cross-machine decisions on the short fleet",async({page})=>{
 const writes:string[]=[];
 page.on("request",r=>{if(r.method()==="POST")writes.push(r.url())});
 await page.goto("/#/assistant");
 const input=page.getByLabel("Message Waste Agent");
 const last=page.getByRole("log").locator("article").last();
 async function ask(q:string,re:RegExp){
   await input.fill(q);await input.press("Enter");await expect(last).toContainText(re);
 }
 await ask("Which machine has the longest streak above target?",/Machine 3 · Longest run · 14 consecutive hours/);
 await ask("If DEMO-03 cuts waste by 20%, what is the factory waste rate?",/272 \/ 7,700 · 3.53%/);
 await ask("What about the remaining gap to a 3% factory target?",/Remaining gap · 41/);
 await ask("Can we get below 3% factory waste by improving DEMO-04 alone?",/Unreachable.*4 more units/);
 await ask("What is the minimum percentage reduction in DEMO-03 waste needed for a 3% plant waste rate?",/57.28%/);
 await ask("Which machine has the most overdue investigations?",/No approved due dates/);
 await ask("Prioritize waste, downtime and reliability",/Tied for first/);
 await ask("What is the root cause for DEMO-03?",/With minus without · \+0.11 pp/);
 expect(writes).toEqual([]);
});

test("advisor | decision challenge, subperiod, simulator and read isolation",async({page})=>{
 const writes:string[]=[];
 page.on("request",r=>{if(r.method()!=="GET")writes.push(r.url())});
 await page.goto("/#/assistant");
 const input=page.getByLabel("Message Waste Agent");
 const log=page.getByRole("log").locator("article");
 async function ask(q:string,re:RegExp){
   const count=await log.count();
   await input.fill(q);await input.press("Enter");await expect(log).toHaveCount(count+1);
   await expect(log.last()).toContainText(re);
 }
 await ask("Which machine had the highest waste rate in the last 2 hours?",/14:00 UTC[\s\S]*Highest waste rate · Machine 3 · 4.8%/);
 await ask("And downtime?",/14:00 UTC[\s\S]*Group · 0 min unplanned downtime/);
 await ask("Give me a daily management briefing",/294 \/ 7,700.*3.82%/);
 await ask("Action plan for DEMO-01 and DEMO-03",/180 \/ 3,500/);
 await ask("What is the waste rate of DEMO-02?",/3%/);
 await ask("Challenge your recommendation",/Association only/);
 await ask("What if we try 20% instead?",/22 fewer unit equivalents.*4.51%/);
 await expect(log.last()).not.toContainText("Machine 2");
 await log.last().getByRole("button",{name:/View factory/i}).click();
 const panel=page.locator(".review-plan");
 await expect(panel).toContainText("22 fewer unit equivalents");
 await panel.getByRole("slider").press("Home");
 await expect(panel).toContainText("0 fewer unit equivalents");
 await panel.getByRole("slider").press("End");
 await expect(panel).toContainText("110 fewer unit equivalents");
 await page.screenshot({path:"test-results/screenshots/advisor.png",fullPage:true});
 await page.setViewportSize({width:390,height:844});
 await panel.locator("summary").first().click();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await page.screenshot({path:"test-results/screenshots/advisor-mobile.png",fullPage:true});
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
 await expect(last).toContainText("184 / 5,700");
 await last.getByRole("button",{name:"View factory"}).click();
 const pane=page.getByRole("region",{name:"Planning constraints"});
 await expect(pane).toContainText("184 / 5,700");
 await expect(pane).toContainText("short by 6 unit");
 await pane.getByLabel("Review slots").selectOption("2");
 await expect(pane).toContainText("short by 28 unit");
 await pane.getByLabel("Maximum reduction per machine (%)").fill("50");
 await expect(pane).toContainText("Minimum machines · 2");
 await page.screenshot({path:"test-results/screenshots/constraints-fleet.png",fullPage:true});
 await page.getByRole("button",{name:"Summary",exact:true}).click();
 const monitor=page.getByRole("region",{name:"Automatic management summary"});
 await expect(monitor).toContainText("294 waste / 7,700");
 await monitor.getByText("Configure review alerts").click();
 await monitor.getByLabel("Stops at least").selectOption("1");
 await expect(monitor).toContainText("4 of 4 machines flagged");
 await page.setViewportSize({width:390,height:844});
 await monitor.scrollIntoViewIfNeeded();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
 await monitor.screenshot({path:"test-results/screenshots/alerts-fleet-mobile.png"});
 await monitor.getByRole("button",{name:"Reset review alerts"}).click();
 await expect(monitor.getByLabel("Stops at least")).toHaveValue("2");
 expect(writes).toEqual([]);
});
import {studioTests} from "./studio";
studioTests(false);

test("adaptive fleet | active reports, revised source, missing line and recovery",async({page})=>{
  let phase="original";
  await page.route("**/studio/pulse?**",async route=>{
    const response=await route.fetch();
    const body=await response.json();
    if(body.equipment_id==="DEMO-03"&&body.latest){
      if(phase==="missing") body.latest=null;
      else if(phase==="changed"){
        body.latest.reports[15].id="revised";
        body.latest.current.waste=body.latest.current.production;
        body.latest.direction="rising";
      }
    }
    await route.fulfill({response,json:body});
  });
  await page.goto("/#/studio");
  const panel=page.getByLabel("Operator console");
  await panel.getByRole("button",{name:"Follow-up",exact:true}).click();
  const brief=panel.getByLabel("Latest shift priorities");
  await expect(brief).toContainText("Two 8h windows");
  await expect(panel.locator(".fp-lines summary")).toHaveCount(4);
  const recheck=()=>page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  phase="changed";
  await recheck();
  await expect(brief).toContainText("100%");
  await expect(panel.getByLabel("Fleet follow-up")).toContainText("Evidence or case status changed");
  phase="missing";
  await recheck();
  await expect(brief).toContainText("priority withheld");
  phase="original";
  await panel.getByRole("button",{name:"Check now"}).click();
  await expect(brief).toContainText("Two 8h windows");
  // A manual scan acknowledges what was visible, not a newer recovery.
  await expect(panel.getByLabel("Fleet follow-up")).toContainText("Evidence or case status changed");
  await panel.getByRole("button",{name:"Check now"}).click();
  await expect(panel.getByLabel("Fleet follow-up")).not.toContainText("Evidence or case status changed");
  await page.unrouteAll({behavior:"wait"});
  await page.setViewportSize({width:390,height:844});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
  await panel.getByLabel("Fleet follow-up").screenshot({path:"test-results/screenshots/adaptive-four-mobile.png"});
});
import "./team";
import "./shift-lab";
import "./command";

import "./factory-demo";
import "./inquiry";
import "./open-shift";
import "./conversation";

import "./assisted";
import "./voiceHome";
import "./coordinator";
import "./continuous";
