import {test,expect} from "@playwright/test";
import {mkdirSync} from "node:fs";

test("review all four hourly scenarios and inspect quarter-hour counts",async({page})=>{
  const errors:string[]=[];
  page.on("pageerror",e=>errors.push(e.message));
  const write=process.env.DEMO_WRITE_ENABLED==="1";
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const persona=page.getByLabel("Demo persona");
  mkdirSync("test-results/screenshots",{recursive:true});
  await page.goto("/");
  for(const [i,breaches] of [6,6,14,12].entries()){
    await page.setViewportSize(i===3?{width:390,height:844}:{width:1440,height:1000});
    await page.getByRole("group",{name:"Synthetic machines"}).getByRole("button").nth(i).click();
    await expect(page.getByRole("heading",{name:breaches+" of 16 evaluated hours above target"})).toBeVisible();
    const slots=page.getByRole("region",{name:"Quarter-hour evidence"});
    await expect(slots).toContainText("64 of 64");
    await expect(slots.locator("article").first()).toContainText("D-A · "+(i+1));
    await expect(button("Earlier")).toBeDisabled();
    await button("Later").click();
    await expect(slots.locator("article").first()).toContainText("01:00 UTC");
    await expect(button("Earlier")).toBeEnabled();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBeTruthy();
    await page.screenshot({path:"test-results/screenshots/fleet-"+i+".png",fullPage:true});
    await button("Review latest breach").click();
    await expect(page.getByRole("heading",{name:"Investigation detail"})).toBeVisible();
    if(write){
      await button("assign").click();
      await expect(page.getByText(/Owner: demo-operator · Version 2/)).toBeVisible();
      await persona.selectOption("operator");
      await button("start").click();
      await button("Start agent guidance").click();
      await button(i%2?"D-B":"D-A").click();
      await button("Yes, reviewed").click();
      await button("Observation available").click();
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
      await persona.selectOption("manager");
    } else {
      await expect(button("assign")).toHaveCount(0);
      await expect(button("Start agent guidance")).toHaveCount(0);
    }
    await button("Overview").click();
  }
  expect(errors).toEqual([]);
});

test("one stop across two clock hours stays one overall",async({page})=>{
  await page.goto("/");
  await page.getByRole("group",{name:"Synthetic machines"}).getByRole("button").first().click();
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
});
