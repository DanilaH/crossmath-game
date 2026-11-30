import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';

const out='.test-output/playtest51';await mkdir(out,{recursive:true});
const browser=await chromium.launch(),host=await serve(),rows=[];
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {prepareExplanation}=await vite.ssrLoadModule('/src/help/logic.ts');
const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
const now='2026-11-30T12:00:00Z';
async function reward(page,selector,kind,outcome){
  await tap(page,selector);
  await page.waitForFunction(k=>window.rc30.live?.options.kind===k,kind);
  const id=await page.evaluate(()=>window.rc30.live.options.id);
  const pending=(await save(page)).ads.requests[id];
  assert.equal(pending.request.kind,kind);assert.equal(pending.settlement,undefined);
  await page.evaluate(value=>window.rc30.finish(value),outcome);
  await page.waitForFunction(({id,outcome})=>JSON.parse(localStorage.getItem('crossmath.save.v1')).ads.requests[id]?.settlement===outcome,{id,outcome});
  await page.waitForFunction(id=>window.rc30.journal().acks.some(r=>r.id===id),id);
  return pending.request;
}
async function solve(page){
  while(true){
    const s=await save(page);
    if(s.attempt.status==='won')return s;
    const p=getPuzzle(s.attempt.puzzleId),proof=prepareExplanation(p,s.attempt);
    assert.equal(proof.outcome,'ready');
    const {cellId,value}=proof.plan.assignments[0],used=Object.values(s.attempt.placements);
    const token=s.attempt.trayOrder.find(id=>!used.includes(id)&&p.tray[Number(id.slice(1))]===value);
    assert.ok(token);await tap(page,`[data-token="${token}"]`);await tap(page,`#board [data-cell="${cellId}"]`);
  }
}
try{
  {
    const seed=createSave('playtest51-store',now,'UTC','store-1');
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,now,config:{commerce:true,privacy:{}}});
    await tap(page,'#wallet');
    await page.locator('#resources-privacy:visible').waitFor();
    assert.equal(await page.locator('#store-coin').isDisabled(),true);
    await tap(page,'#resources-privacy');await tap(page,'#privacy-age-adult');await tap(page,'#privacy-consent-no');
    await tap(page,'#privacy-save');await page.waitForFunction(()=>window.rc30.config().privacy.consent===false);
    await tap(page,'#privacy-close');await tap(page,'#wallet');await page.locator('#store-coin:enabled').waitFor();
    await page.waitForFunction(()=>window.rc30.journal().calls.some(x=>x.format==='inline'&&x.visible));
    const geometry=await page.evaluate(()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect().toJSON();
      return {slot:rect('store-inline-ad'),coin:rect('store-coin'),hint:rect('store-hint'),viewport:innerHeight};
    });
    assert.ok(geometry.slot.top>geometry.hint.bottom&&geometry.slot.bottom<=geometry.viewport);
    await page.screenshot({path:out+'/resources.png'});
    await reward(page,'#store-coin','store-coin','cancelled');
    assert.equal((await save(page)).profile.coins,seed.profile.coins);
    const earned=await reward(page,'#store-coin','store-coin','earned');
    assert.equal(earned.store.amount,10);
    await page.locator('#store-coin:disabled').waitFor();
    await reward(page,'#store-hint','store-hint','earned');
    await tap(page,'#resources-close');
    await tap(page,'#help');await reward(page,'#ad-hint','hint','earned');await tap(page,'#close-help');
    const saved=await save(page);assert.equal(saved.profile.coins,seed.profile.coins+10);assert.equal(saved.profile.hintCredits,seed.profile.hintCredits+2);
    await page.evaluate(id=>window.rc30.replay(id),earned.id);await page.reload();await ready(page);
    assert.deepEqual((await save(page)).profile,saved.profile);
    await tap(page,'#pause');await tap(page,'#settings-resources');await page.locator('#store-coin:disabled').waitFor();
    rows.push({scene:'Store + Help',geometry,orders:Object.values((await save(page)).ads.requests).map(x=>[x.request.kind,x.settlement])});
    await context.close();
  }
  {
    const seed=structuredClone(fixtures['before-8']);seed.meta.screen='play';
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,now,config:{commerce:true}});
    const result=await solve(page);
    assert.ok(result.result.first&&result.profile.solvedIds.length>5);
    const starting=result.profile.coins;
    const button=page.locator('#win-rv-bonus:enabled');await button.waitFor();
    assert.ok(await page.locator('#next').isEnabled());
    await page.screenshot({path:out+'/victory-offer.png'});
    const request=await reward(page,'#win-rv-bonus','win-bonus','earned');
    assert.equal(request.win.policy,'p3-demo-1');assert.equal(request.win.delta,result.result.baseCoins*2);
    const paid=await save(page);assert.equal(paid.profile.coins,starting+request.win.delta);
    assert.equal(paid.result.interstitialRequested,true);
    await page.reload();await ready(page);assert.match(await page.locator('#win-rv-bonus').innerText(),/Бонус получен/);
    await tap(page,'#next');await page.locator('#result').waitFor({state:'hidden'});
    assert.equal((await page.evaluate(()=>window.rc30.journal().calls)).filter(x=>x.format==='interstitial').length,0);
    rows.push({scene:'Victory',base:result.result.baseCoins,delta:request.win.delta});
    await context.close();
  }
  {
    const {cases}=JSON.parse(await readFile('docs/acceptance/playtest41/baseline-inputs.json','utf8'));
    const daily=cases.find(row=>row.name==='monthly-trophy');
    const seed=structuredClone(daily.seed);
    Object.assign(seed.attempt,{lives:0,status:'out-of-lives'});
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,now:daily.now,config:{commerce:true}});
    await page.locator('#retry-daily:enabled').waitFor();
    const request=await reward(page,'#ad-continue','continue','earned');
    const restored=await save(page);
    assert.equal(request.target.attemptId,seed.attempt.id);
    assert.equal(restored.attempt.lives,1);
    assert.equal(restored.attempt.status,'playing');
    assert.equal(restored.ads.continued[seed.attempt.id],request.id);
    rows.push({scene:'Daily continuation',attempt:seed.attempt.id,lives:restored.attempt.lives});
    await context.close();
  }
  await writeFile(out+'/report.json',JSON.stringify({result:'PASS',scope:'Real packaged Chromium UI and save transactions with scripted native callbacks. SDK impressions are not part of this evidence.',rows},null,2)+'\n');
  console.log('PT51 browser: sticky/inline intents, privacy, durable Help/Store/victory payouts, no extra interstitial PASS');
}finally{await browser.close();host.close();await vite.close();}
