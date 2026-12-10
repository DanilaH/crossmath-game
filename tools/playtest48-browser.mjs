import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {serve,episode,tap,save,ready} from './qa/rc30-harness.mjs';

const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {getPuzzle,campaignSequence}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {prepareExplanation}=await vite.ssrLoadModule('/src/help/logic.ts');
const browser=await chromium.launch(),host=await serve();
const out='.test-output/playtest48';
await mkdir(out,{recursive:true});
const now='2026-11-30T12:00:00Z',rows=[];
const tiers=['easy','standard','hard','expert'];
const profile=(wins,language,theme)=>{
 const seed=createSave('pt48-'+language,now,'UTC','ftue');
 seed.profile.solvedIds=campaignSequence(seed.contentVersion).slice(0,wins);
 seed.settings.language=language;seed.settings.theme=theme;
 seed.meta.screen='modes';
 return seed;
};
async function place(page){
 const s=await save(page),p=getPuzzle(s.attempt.puzzleId),proof=prepareExplanation(p,s.attempt);
 assert.equal(proof.outcome,'ready');
 const {cellId,value}=proof.plan.assignments[0];
 const used=new Set(Object.values(s.attempt.placements));
 const id=s.attempt.trayOrder.find(id=>!used.has(id)&&p.tray[Number(id.slice(1))]===value);
 await tap(page,`[data-token="${id}"]`);await tap(page,`#board [data-cell="${cellId}"]`);
}
try{
  const locked=await episode(browser,host.url,profile(0,'ru','light'),{width:320,height:480,now,protocol:4});
  assert.equal(await locked.page.locator('#free-open').isDisabled(),true);
  await locked.context.close();
  for(const [index,tier] of tiers.entries()){
    const language=index%2?'en':'ru',theme=index%2?'dark':'light',width=index%2?390:320,height=index%2?844:480;
    const seed=profile(index%2?15:3,language,theme);
    const {page,context}=await episode(browser,host.url,seed,{width,height,now,protocol:4,config:{offline:true}});
    assert.equal(await page.locator('#challenge-open').count(),0);
    await tap(page,'#free-open');
    await page.locator('#game-choice[open]').waitFor();
    assert.equal(await page.locator('#game-choice [data-difficulty]').count(),4);
    await page.screenshot({path:`${out}/${tier}-picker.png`});
    await tap(page,`#free-tier-${tier}`);
    let current=await save(page);
    assert.equal(current.attempt.mode,'free');
    assert.equal(current.attempt.freeTierPolicy,'tier-v1');
    assert.equal(getPuzzle(current.attempt.puzzleId).difficulty,tier);
    assert.equal(current.attempt.freeTierIndex,0);
    assert.equal(current.meta.inactive.campaign.attempt.id,seed.attempt.id);
    await page.screenshot({path:`${out}/${tier}-board.png`});
    await place(page);
    const first=await save(page);
    await tap(page,'#home');await tap(page,'#tab-modes');await tap(page,'#free-open');
    await tap(page,`#free-tier-${tiers[(index+1)%tiers.length]}`);
    await page.locator('#replace-dialog[open]').waitFor();
    await page.screenshot({path:`${out}/${tier}-replacement.png`});
    await tap(page,'#keep-board');
    await page.locator('#play-screen:visible').waitFor();
    current=await save(page);
    assert.equal(current.attempt.id,first.attempt.id);
    assert.deepEqual(current.attempt.placements,first.attempt.placements);
    await page.reload();await ready(page);
    assert.equal((await save(page)).attempt.puzzleId,first.attempt.puzzleId);
    if(tier==='easy'){
      while((await save(page)).attempt.status==='playing')await place(page);
      await tap(page,'#next');
      await page.waitForFunction(id=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!==id,first.attempt.id);
      const next=await save(page);
      assert.equal(getPuzzle(next.attempt.puzzleId).difficulty,tier);
      assert.notEqual(next.attempt.puzzleId,first.attempt.puzzleId);
      assert.equal(next.attempt.freeTierIndex,1);
      await page.screenshot({path:`${out}/easy-next.png`});
    }
    rows.push({tier,width,height,firstId:first.attempt.puzzleId,nextOnSameTier:tier==='easy',exactResumeAfterDecline:true});
    await context.close();
  }
  await writeFile(`${out}/report.json`,JSON.stringify(rows,null,2));
  console.log('PT48: all four tiers, gates, raw touch, confirmation and same-tier Next PASS');
}finally{await browser.close();await host.close();await vite.close();}
