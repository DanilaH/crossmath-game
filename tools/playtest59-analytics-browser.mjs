import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,serve,tap,save} from './qa/rc30-harness.mjs';

const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const host=await serve(process.env.P59_WEB),browser=await chromium.launch();
try{
 for(const analytics of ['test','disabled']){
  const seed=createSave('packaged-analytics-fixture','2026-12-02T12:00:00Z','UTC','first');
  const {page,context}=await episode(browser,host.url,seed,{protocol:4,config:{commerce:true,analytics}});
  try{
   if(analytics==='test')await page.waitForFunction(()=>window.rc30.analytics.some(event=>event.name==='first_playable_open'));
   await tap(page,'[data-token="t0"]');await tap(page,'[data-cell="2"]');
   await page.locator('#result[data-stage=settled]:visible').waitFor();
   if(analytics==='test'){
    await page.waitForFunction(()=>window.rc30.analytics.some(event=>event.name==='puzzle_completed'));
    const rows=await page.evaluate(()=>window.rc30.analytics);
    const win=rows.find(event=>event.name==='puzzle_completed');
    assert.equal(win.params.coins,(await save(page)).result.coins);
    assert.equal(rows.filter(event=>event.name==='conscious_play_day').length,1);
    assert.ok(rows.every(event=>event.channel==='test'&&!JSON.stringify(event).includes(seed.profile.id)));
   }else assert.equal(await page.evaluate(()=>window.rc30.analytics.length),0);
  }finally{await context.close();}
 }
 console.log('PT59 analytics bridge PASS · native double, disabled profile and confirmed test receipt');
}finally{await browser.close();host.close();await model.close();}
