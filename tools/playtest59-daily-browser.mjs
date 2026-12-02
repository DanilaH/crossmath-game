import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {episode,save,serve,tap} from './qa/rc30-harness.mjs';

const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
const web=await serve(process.env.P59_WEB),browser=await chromium.launch();
const ready=page=>page.locator('html[data-state=ready]').waitFor();
const card=page=>page.locator('#card-dialog[open]');
try{
 for(const [width,height,language,theme,reminder] of [[320,480,'en','dark','denied'],[390,844,'ru','light','granted']]){
  const seed=structuredClone(fixtures['trophy-before']);
  Object.assign(seed.settings,{language,theme});
  const {page,context}=await episode(browser,web.url,seed,{width,height,protocol:4,config:{commerce:true,offline:true,reminder}});
  try {
   const cell=await page.locator('#board [data-cell].empty').getAttribute('data-cell');
   const token=seed.attempt.trayOrder.find(id=>!Object.values(seed.attempt.placements).includes(id));
   await tap(page,`[data-token="${token}"]`);
   const target=page.locator(`[data-cell="${cell}"]`);
   await target.scrollIntoViewIfNeeded();
   await tap(page,`[data-cell="${cell}"]`);
   await page.locator('#result[data-stage=settled]:visible').waitFor();
   assert.equal((await save(page)).result.dailyStreakCount,1);
   assert.match(await page.locator('#result-subtitle').innerText(),/1-day streak|серия 1 день/);
   await tap(page,'#next');
   await page.locator('#hub[data-screen=calendar]').waitFor();
   if(await page.locator('#daily-today').count()){
    await page.locator('#daily-today').scrollIntoViewIfNeeded();
    await tap(page,'#daily-today');
   }
   const streak=page.locator('#daily-streak');
   await streak.scrollIntoViewIfNeeded();
   await tap(page,'#daily-streak');
   assert.match(await card(page).innerText(),/Best|Рекорд/);
   await tap(page,'#close-card');
   const choice=page.locator('#daily-reminder-allow');
   await choice.scrollIntoViewIfNeeded();
   await tap(page,'#daily-reminder-allow');
   await page.waitForFunction(()=>window.rc30.reminderRequests===1);
   assert.equal((await save(page)).meta.dailyReminder,'enabled');
   assert.equal(await choice.count(),0);
   await page.reload();await ready(page);
   assert.equal(await choice.count(),0);
   assert.equal(await page.evaluate(()=>window.rc30.reminderRequests),0);
   await tap(page,'#pause');
   assert.equal(await page.locator('#settings-options input[type=time]').count(),0);
   assert.equal(await page.locator('#settings-options [id*=reminder]').count(),0);
  } finally {await context.close();}
 }

 const seed=structuredClone(fixtures['before-8']);
 seed.meta.screen='play';
 const {page,context}=await episode(browser,web.url,seed,{width:390,height:844,protocol:4,config:{commerce:true,reminder:'granted',dailyEntry:true}});
 try{
  await card(page).waitFor();
  await tap(page,'#close-card');
  assert.equal((await save(page)).attempt.id,seed.attempt.id);
  assert.equal((await save(page)).meta.screen,'play');
  await page.evaluate(()=>window.rc30.nativeEvent('dailyOpen',{}));
  await card(page).waitFor();
  await tap(page,'#open-daily-notification');
  await page.locator('#hub[data-screen=calendar]').waitFor();
  const current=await save(page);
  assert.equal(current.attempt.id,seed.attempt.id);
  assert.equal(current.meta.calendarSelectedDay,current.meta.effectiveDay);
 }finally{await context.close();}
 console.log('PT59 Daily PASS · saved Daily, no settings, one opt-in, cold/warm entry keeps current attempt');
} finally {await browser.close();web.close();}
