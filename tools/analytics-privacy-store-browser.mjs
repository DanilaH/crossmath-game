import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,serve} from './qa/rc30-harness.mjs';
const model=await createServer({mode:'store-release',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const host=await serve(process.env.CROSSMATH_WEB??'dist');
const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
try{
 for(const width of [320,390]){
  const seed=createSave('privacy-synthetic','2026-12-30T12:00:00Z','UTC','privacy-first');
  const {page,context}=await episode(browser,host.url,seed,{width,height:740,protocol:4,config:{commerce:true,analytics:'store',analyticsFailQuery:true},denyExternal:true});
  try{
   if(!await page.locator('#pause-dialog[open]').count())await page.locator('#pause').click();
   if(!await page.locator('#store-privacy[open]').count())await page.locator('#store-privacy > summary').click();
   await page.locator('[data-analytics-status="request_failed"]:visible').waitFor();
   const checkbox=page.locator('#analytics-allowed'),retry=page.locator('#analytics-retry');
   assert.equal(await checkbox.isChecked(),false);
   assert.equal(await page.evaluate(()=>window.rc30.analytics.length),0);
   await page.evaluate(()=>window.rc30.configure({analyticsFailQuery:false}));
   await retry.click();
   await page.locator('[data-analytics-status="off"]:visible').waitFor();
   assert.equal(await checkbox.isEnabled(),true);
   assert.equal(await checkbox.isChecked(),false);
   const controlBox=await checkbox.locator('..').boundingBox();assert.ok(controlBox&&controlBox.height>=44,'checkbox label 44px minimum touch area');
   await checkbox.check();
   await page.locator('[data-analytics-status="ready"]:visible').waitFor();
   assert.equal(await checkbox.isChecked(),true);
   // No native/outbound services exist here; verify user-driven opt-out and failure recovery.
   await page.evaluate(()=>window.rc30.configure({analyticsFailChoice:true}));
   await checkbox.click(); // Failure restores the last native preference; the separate status must explain it.
   await page.locator('[data-analytics-status="request_failed"]:visible').waitFor();
   await page.evaluate(()=>window.rc30.configure({analyticsFailChoice:false}));
   await retry.click();
   await page.locator('[data-analytics-status="off"]:visible').waitFor();
   assert.equal(await checkbox.isChecked(),false);
   const before=await page.evaluate(()=>window.rc30.analytics.length);
   await page.reload({waitUntil:'domcontentloaded'});
   await page.locator('html[data-state=ready]').waitFor();
   if(!await page.locator('#pause-dialog[open]').count())await page.locator('#pause').click();
   if(!await page.locator('#store-privacy[open]').count())await page.locator('#store-privacy > summary').click();
   await page.locator('[data-analytics-status="off"]:visible').waitFor();
   assert.equal(await page.locator('#analytics-allowed').isChecked(),false);
   assert.ok(await page.evaluate(()=>window.rc30.analytics.length)<=before);
   console.log('Store privacy mocked native mobile PASS',width);
  }finally{await context.close()}
 }
}finally{await browser.close();host.close();await model.close()}
