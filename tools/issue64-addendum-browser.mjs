import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';

const out='.test-output/issue64-addendum';
await mkdir(out,{recursive:true});
const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const web=await serve(process.env.EDGE_WEB??'dist'),browser=await chromium.launch();
const measurements=[];
const seedFor=id=>{
  const seed=createSave(id,'2026-12-02T00:00:00Z','UTC','first');
  Object.assign(seed.attempt,{puzzleId:'cm-own-01-013',trayOrder:['t0','t1','t2','t3'],placements:{3:'t3'},boardRevision:2});
  return seed;
};
const geometry=page=>page.evaluate(()=>{
  const shell=document.getElementById('shell');
  const bounds=id=>{
    const r=document.getElementById(id).getBoundingClientRect();return [r.x,r.y,r.width,r.height];
  };
  return {top:parseFloat(getComputedStyle(shell).paddingTop),bottom:parseFloat(getComputedStyle(shell).paddingBottom),
    header:bounds('screen-header'),board:bounds('board'),tray:bounds('tray')};
});

try{
  const view=[];
  for(const nativeTop of [0,168]){
    const {page,context}=await episode(browser,web.url,seedFor('D04-'+nativeTop),{width:390,height:844,protocol:4,config:{commerce:true,nativeTop}});
    try{
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForFunction(top=>document.documentElement.hasAttribute('data-native-top-inset')===Boolean(top),nativeTop);
      view.push(await geometry(page));
      await page.screenshot({path:`${out}/padding-${nativeTop}.png`});
    }finally{await context.close();}
  }
  const [whole,cutout]=view;
  assert.equal(whole.top,8);assert.equal(cutout.top,0);
  assert.equal(whole.bottom,cutout.bottom);
  assert.equal(whole.header[1]-cutout.header[1],8);
  assert.deepEqual(whole.board,cutout.board);assert.deepEqual(whole.tray,cutout.tray);
  measurements.push({case:'D04: native inset simulation; compact HUD, stable board and tray',whole,cutout});

  const {page,context}=await episode(browser,web.url,seedFor('D02'),{width:390,height:844,protocol:4,config:{commerce:true,windowTrace:true}});
  try{
    const initial=await save(page);
    await page.evaluate(()=>window.rc30.configure({holdWrite:true}));
    await tap(page,'[data-token="t0"]');
    await page.locator('[data-cell="0"]').tap();
    await page.waitForFunction(()=>window.rc30.writeHeld());
    assert.equal(await page.locator('#wallet').getAttribute('aria-disabled'),'false');
    await page.locator('#wallet').tap();
    await page.locator('#wallet').tap();
    assert.equal(await page.locator('#resource-sheet').isVisible(),false);
    await page.evaluate(()=>window.rc30.releaseWrite());
    await page.locator('#resource-sheet[open]').waitFor();
    const trace=await page.evaluate(()=>window.rc30.windowTrace.filter(event=>['resourcesRequested','resourcesOpened'].includes(event.phase)));
    assert.deepEqual(trace.map(event=>event.phase),['resourcesRequested','resourcesOpened']);
    assert.equal(JSON.parse(trace[0].detail).writing,true);
    assert.equal(JSON.parse(trace[1].detail).writing,false);
    assert.equal((await save(page)).attempt.boardRevision,initial.attempt.boardRevision+1);
    assert.equal((await save(page)).profile.coins,initial.profile.coins);
    await page.locator('#store-coin:enabled').waitFor();
    assert.equal(await page.evaluate(()=>window.rc30.live),null);
    await tap(page,'#store-coin');
    await page.waitForFunction(()=>window.rc30.live?.rewarded===true);
    await page.evaluate(()=>window.rc30.finish('cancelled'));
    await page.getByText('Видео закрыто без награды.').waitFor();
    const cancelled=await save(page);
    assert.equal(cancelled.profile.coins,initial.profile.coins);
    assert.equal(cancelled.profile.hintCredits,initial.profile.hintCredits);
    await tap(page,'#resources-close');
    await page.reload({waitUntil:'domcontentloaded',timeout:30000});await ready(page);
    assert.equal((await save(page)).profile.coins,initial.profile.coins);
    await tap(page,'#pause');
    await tap(page,'#settings-resources');
    await page.locator('#resource-sheet[open]').waitFor();
    await tap(page,'#resources-close');
    assert.equal(await page.locator('#pause-dialog[open]').isVisible(),true);
    measurements.push({case:'D02: one queued intent during a real save, no-reward callback and restore, settings opener',trace});
  }finally{await context.close();}
  await writeFile(out+'/report.json',JSON.stringify({status:'PASS',measurements},null,2)+'\n');
}finally{await browser.close();await web.close();await model.close();}
