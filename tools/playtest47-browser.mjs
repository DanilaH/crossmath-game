import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {serve,episode,tap,save,ready} from './qa/rc30-harness.mjs';

const out='.test-output/playtest47';
await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {prepareExplanation}=await vite.ssrLoadModule('/src/help/logic.ts');
const baseline=process.env.PT47_BASELINE;
const host=await serve(baseline??'dist'),browser=await chromium.launch();
const now='2026-11-30T12:00:00Z';
const cases=[];
const seed=createSave('pt47',now,'UTC','pt47');
const labels={easy:'Лёгкий',standard:'Обычный',hard:'Сложный',expert:'Очень сложный'};
try{
  const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,now,config:{offline:true}});
  async function placeOne(){
    const s=await save(page),p=getPuzzle(s.attempt.puzzleId),proof=prepareExplanation(p,s.attempt);
    assert.equal(proof.outcome,'ready');
    const [{cellId,value}]=proof.plan.assignments;
    const used=new Set(Object.values(s.attempt.placements));
    const token=s.attempt.trayOrder.find(id=>!used.has(id)&&p.tray[Number(id.slice(1))]===value);
    assert.ok(token);
    await tap(page,`#tray [data-token="${token}"]`);
    await tap(page,`#board [data-cell="${cellId}"]`);
  }
  async function next(){
    const before=(await save(page)).attempt.id;
    await tap(page,'#next');
    await page.waitForFunction(id=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!==id,before);
  }
  if(baseline){
    for(let i=0;i<7;i++){
      while((await save(page)).attempt.status==='playing')await placeOne();
      await next();
    }
    await placeOne();
    const before=await save(page);
    host.use('dist');await page.reload();await ready(page);
    const after=await save(page);
    assert.equal(after.profile.campaignCursor,before.profile.campaignCursor);
    assert.deepEqual(after.attempt,before.attempt);
    assert.deepEqual(after.profile,before.profile);
    assert.deepEqual(after.helpReceipts,before.helpReceipts);
    assert.equal(after.campaignPlan.ids[after.profile.campaignCursor],before.attempt.puzzleId);
    await page.screenshot({path:`${out}/historical-540-issued-update.png`});
    await writeFile(`${out}/historical-540-update.json`,JSON.stringify({status:'PASS',oldAttempt:before.attempt.id,newAttempt:after.attempt.id,oldCursor:before.profile.campaignCursor,newCursor:after.profile.campaignCursor,frozenPrefix:after.campaignPlan.frozenPrefix},null,2));
  }else{
    const route=(await save(page)).campaignPlan.ids;
    for(let level=1;level<=15;level++){
      const state=await save(page),puzzle=getPuzzle(state.attempt.puzzleId);
      assert.equal(puzzle.puzzleId,route[level-1]);
      assert.equal(await page.locator('#level').innerText(),`Поле ${level}`);
      assert.equal(await page.locator('#play-context').innerText(),labels[puzzle.difficulty]);
      await page.screenshot({path:`${out}/${String(level).padStart(2,'0')}-board.png`});
      while((await save(page)).attempt.status==='playing')await placeOne();
      const following=getPuzzle(route[level]);
      assert.equal(await page.locator('#next').getAttribute('data-next-difficulty'),following.difficulty);
      assert.match(await page.locator('#next').innerText(),new RegExp(`${level+1} · ${labels[following.difficulty]}`));
      if([6,7,11,12].includes(level))await page.screenshot({path:`${out}/${String(level).padStart(2,'0')}-win.png`});
      cases.push({level,puzzleId:puzzle.puzzleId,difficulty:puzzle.difficulty,next:following.difficulty});
      if(level<15)await next();
    }
    await writeFile(`${out}/route.json`,JSON.stringify(cases,null,2));
  }
  await context.close();
  console.log(baseline?'PT47: exact 0.5.40 web update retains issued field and progress':'PT47: first 15 campaigns and advertised next difficulty verified through real touch');
}finally{await browser.close();await host.close();await vite.close();}
