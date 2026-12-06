import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';

const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {prepareExplanation}=await vite.ssrLoadModule('/src/help/logic.ts');
const host=await serve(),browser=await chromium.launch();
const out='.test-output/playtest49';
await mkdir(out,{recursive:true});
const now='2026-11-30T12:00:00Z',rows=[];
try{
  const episode49=await episode(browser,host.url,createSave('pt49',now,'UTC','ftue'),
    {width:390,height:844,protocol:4,now,config:{offline:true}});
  const {context,page}=episode49;
  for(let level=1;level<=8;level++){
    let current=await save(page);
    while(current.attempt.status==='playing'){
      const p=getPuzzle(current.attempt.puzzleId),proof=prepareExplanation(p,current.attempt);
      assert.equal(proof.outcome,'ready');
      const {cellId,value}=proof.plan.assignments[0];
      const token=current.attempt.trayOrder.find(id=>!Object.values(current.attempt.placements).includes(id)&&p.tray[Number(id.slice(1))]===value);
      await tap(page,`[data-token="${token}"]`);
      await tap(page,`#board [data-cell="${cellId}"]`);
      current=await save(page);
    }
    assert.equal(current.profile.solvedIds.length,level);
    if(level===3){
      await page.locator('#result[data-stage=settled]').waitFor();
      await tap(page,'#result-awards-open');
      assert.equal(await page.locator('#result-free').isVisible(),true);
      await tap(page,'#result-free');
      assert.equal(await page.locator('#game-choice [data-difficulty]').count(),4);
      await page.keyboard.press('Escape');
    }
    if(level===5){
      assert.equal(await page.locator('#result-daily-open').isVisible(),true);
      await tap(page,'#result-goals');await page.locator('#goals-dialog[open]').waitFor();
      assert.equal(await page.locator('#goals-dialog [data-quest]').count(),3);
      await tap(page,'#goals-close');
    }
    if(level===6){
      assert.equal(current.result.league.autoJoined,true);
      assert.equal(current.result.league.points,getPuzzle(current.attempt.puzzleId).difficulty==='standard'?2:1);
      assert.equal(Object.values(current.league.active.contributions).length,1);
      await page.reload();await ready(page);
      const cold=await save(page);
      assert.deepEqual(cold.result,current.result);
      assert.deepEqual(cold.league,current.league);
    }
    if(level===8){
      await page.locator('#result[data-stage=settled]').waitFor();
      await tap(page,'#result-awards-open');
      assert.equal(await page.locator('#result-workshop-open').isVisible(),true);
      assert.equal(current.profile.fragments,4);
      assert.equal(current.result.cardCoins,20);
      await tap(page,'#result-awards-close');
    }
    if([3,5,6,8].includes(level))await page.screenshot({path:`${out}/win-${level}.png`});
    const previous=current.attempt.id;
    rows.push({level,offers:current.result.discoveryOffers,league:current.result.league});
    if(level===8)break;
    await tap(page,'#next');
    await page.waitForFunction(id=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!==id,previous);
    if(level===5){
      assert.equal(await page.locator('#play-goals').isVisible(),true);
      await tap(page,'#play-goals');assert.equal(await page.locator('[data-quest]:visible').count(),3);
      await tap(page,'#goals-close');
    }
  }
  await context.close();
  await writeFile(`${out}/report.json`,JSON.stringify(rows,null,2));
  console.log('PT49: first Free, Daily and workshop entry, active goals, and exactly one scored League enrollment PASS');
}finally{await browser.close();await host.close();await vite.close();}
