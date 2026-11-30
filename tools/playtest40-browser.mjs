import {chromium} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {serve,episode,save,tap} from './qa/rc30-harness.mjs';
const out='.test-output/playtest40';await mkdir(out,{recursive:true});
const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
const boards=[...JSON.parse(await readFile('docs/spec/product/content_v2/boards.json','utf8')),...JSON.parse(await readFile('docs/spec/product/content_v09/boards.json','utf8'))];
const answers={...JSON.parse(await readFile('docs/spec/product/content_v2/author_solutions.json','utf8')),...JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json','utf8'))};
const host=await serve(),browser=await chromium.launch(),rows=[],errors=[];
async function finishBoard(page){const s=await save(page),p=boards.find(p=>p.puzzleId===s.attempt.puzzleId);for(const cell of p.cells.filter(c=>c.given===undefined)){const s=await save(page);if(s.attempt.placements[cell.id])continue;const used=new Set(Object.values(s.attempt.placements)),i=p.tray.findIndex((v,i)=>v===answers[p.puzzleId].answer[cell.id]&&!used.has('t'+i));await tap(page,`[data-token="t${i}"]`);await tap(page,`#board [data-cell="${cell.id}"]`);}await page.locator('#next:enabled').waitFor();}
try{
 for(const format of ['interstitial','rewarded'])for(const rpc of ['hung','rejected']){
  const seed=structuredClone(fixtures['before-8']);seed.meta.screen='play';
  const {page,context}=await episode(browser,host.url,seed,{protocol:4,config:{show:rpc==='rejected'?'reject-after-open':'normal'},clockInstall:true});page.on('pageerror',e=>errors.push(e.message));
  if(format==='interstitial'){await finishBoard(page);await tap(page,'#next');}else{await tap(page,'#help');await tap(page,'#ad-hint');}
  await page.waitForFunction(()=>!!window.rc30.live);const before=await save(page),id=await page.evaluate(()=>window.rc30.live.options.presentationId);
  await page.evaluate(()=>{window.rc30.nativeEvent('fullscreenClosed',{presentationId:'wrong',result:'shown'});window.rc30.nativeEvent('fullscreenClosed',null);window.rc30.nativeEvent('fullscreenClosed',{presentationId:window.rc30.live.options.presentationId,result:'loaded'});});
  await page.clock.runFor(60000);assert.equal(await page.locator('#help').isDisabled(),true,'No terminal proof: still blocked');
  await page.evaluate(()=>window.rc30.terminal('shown','sdk-dismissed'));
  if(format==='interstitial'){await page.locator('#result').waitFor({state:'hidden'});await page.locator('#help:enabled').waitFor();const after=await save(page);assert.notEqual(after.attempt.id,before.attempt.id);assert.equal(after.profile.coins,before.profile.coins);}
  else{
   await page.waitForFunction(()=>Object.values(JSON.parse(localStorage.getItem('crossmath.save.v1')).ads.requests).at(-1)?.settlement==='cancelled');
   await page.locator('#close-help:enabled').waitFor();await page.locator('#close-help').tap();await page.locator('#help:enabled').waitFor();
   const request=Object.values(before.ads.requests).at(-1).request;await page.evaluate(id=>{window.rc30.lateEarn(id);window.rc30.replay(id);},request.id);
   await page.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).profile.hintCredits>0);assert.equal((await save(page)).profile.hintCredits,seed.profile.hintCredits+1);
  }
  assert.equal(await page.evaluate(()=>window.rc30.fullscreenListeners()),0);
  await page.evaluate(id=>{window.rc30.lateReply({result:'failed'});window.rc30.nativeEvent('fullscreenClosed',{presentationId:id,result:'shown'});},id);
  assert.equal(await page.locator('#help').isDisabled(),false);await page.screenshot({path:`${out}/${format}-${rpc}.png`});rows.push({format,rpc,before,after:await save(page),listeners:0});await context.close();
 }
 for(const evidence of ['sdk-failed-before-shown','sdk-dismissed','sdk-failed-after-shown']){
  const seed=structuredClone(fixtures['before-8']);seed.meta.screen='play';const {page,context}=await episode(browser,host.url,seed,{protocol:4});page.on('pageerror',e=>errors.push(e.message));
  await finishBoard(page);const before=await save(page);await tap(page,'#next');await page.waitForFunction(()=>!!window.rc30.live);
  await page.evaluate(e=>window.rc30.terminal(e==='sdk-failed-before-shown'?'failed':'shown',e),evidence);await page.locator('#result').waitFor({state:'hidden'});await page.locator('#help:enabled').waitFor();
  const after=await save(page),failed=evidence==='sdk-failed-before-shown';assert.equal(after.ads.lastInterstitial,failed?before.ads.lastInterstitial:Object.values(before.career.modes).reduce((n,m)=>n+m.seconds,0));
  const active=Object.values(before.career.modes).reduce((n,m)=>n+m.seconds,0);assert.equal(after.ads.interstitialGate.nextEligibleAtMs,active*1000+(failed?30000:180000));
  assert.equal(after.profile.hintCredits,before.profile.hintCredits);assert.equal(after.profile.coins,before.profile.coins);rows.push({evidence,before,after});await context.close();
 }
 assert.deepEqual(errors,[]);assert.equal(rows.length,7);await writeFile(out+'/report.json',JSON.stringify({status:'PASS',protocol:4,cases:rows,scope:'Packaged actual UI/adapter with scripted native transport; NOT Android SDK/device'},null,2));console.log('PT40 PASS · 7 packaged fault/outcome scenarios; actual input, Next, receipts, listener retirement');
}finally{await browser.close();host.close();}
