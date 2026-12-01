import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,ready,save,serve} from './qa/rc30-harness.mjs';

const out='.test-output/playtest52';
await mkdir(out,{recursive:true});
const candidate=process.env.PT52_WEB??'dist';
const host=await serve(process.env.PT52_BASELINE??candidate);
const browser=await chromium.launch();
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false}});
const now='2026-11-30T12:00:00Z';
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const configured={commerce:true,privacy:{ageRestricted:false,consent:false}};
const configurations=[[320,480,'ru','light'],[360,640,'en','dark'],[390,844,'ru','dark'],[412,915,'en','light']];
const matrix=[];
const command=async(page,id)=>page.locator(id).tap();
const intent=(page,visible)=>page.waitForFunction(v=>window.rc30.journal().calls.filter(c=>c.format==='banner').at(-1)?.visible===v,visible);
const bannerCalls=page=>page.evaluate(()=>window.rc30.journal().calls.filter(c=>c.format==='banner').length);
const hit=async(page,selector)=>{
  const rect=await page.locator(selector).boundingBox();
  assert.ok(rect&&rect.width>=44&&rect.height>=44,selector+' target');
  assert.ok(rect.y>=0&&rect.y+rect.height<=page.viewportSize().height+1,selector+' fits');
  assert.equal(await page.locator(selector).evaluate((el,[x,y])=>el.contains(document.elementFromPoint(x,y)),
    [rect.x+rect.width/2,rect.y+rect.height/2]),true);
};
try{
  if(process.env.PT52_BASELINE){
    const seed=createSave('pt52-old',now,'UTC','p3-upgrade');
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,now,config:configured});
    try{
      await command(page,'#tray [data-token="t0"]');
      await command(page,'#board [data-cell="2"]');
      await page.locator('#result:visible').waitFor();
      const before=await save(page);
      host.use(candidate);
      await page.reload();await ready(page);
      const after=await save(page);
      for(const key of ['attempt','result','profile','ads','campaignPlan','helpReceipts'])assert.deepEqual(after[key],before[key],key);
      await intent(page,true);
      await writeFile(out+'/P3-upgrade.json',JSON.stringify({test:'PASS',previous:'signed APK 0.5.48/53 assets/public',result:before.result.id,checked:['attempt','result','profile','ads','campaignPlan','helpReceipts']},null,2));
    }finally{await context.close();}
  }
  for(const [width,height,language,theme] of configurations){
    const seed=createSave('pt52-layout',now,'UTC','first-field');
    Object.assign(seed.settings,{language,theme,reducedMotion:true});
    const {page,context}=await episode(browser,host.url,seed,{width,height:height-50,protocol:4,now,config:configured});
    try{
      await intent(page,true);
      const calls=await bannerCalls(page);
      await hit(page,'#help');
      await command(page,'#tray [data-token="t0"]');await command(page,'#board [data-cell="2"]');
      await page.locator('#result:visible').waitFor();await hit(page,'#next');
      await command(page,'#next');await page.locator('#result').waitFor({state:'hidden'});
      await command(page,'#home');await page.locator('#hub[data-screen="home"]').waitFor();
      for(const screen of ['calendar','modes','profile','home']){
        await hit(page,'#tab-'+screen);await command(page,'#tab-'+screen);await page.locator('#hub[data-screen="'+screen+'"]').waitFor();
        assert.equal(await bannerCalls(page),calls,screen+' reuses the banner intent');
      }
      await command(page,'#pause');await page.locator('#pause-dialog[open]').waitFor();await intent(page,false);
      await command(page,'#resume');await intent(page,true);
      await page.screenshot({path:`${out}/${width}x${height}-${language}-${theme}.png`});
      matrix.push({width,height,language,theme,normalIntentChanges:0});
    }finally{await context.close();}
  }
  const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
  const meta=structuredClone(fixtures['after-8']);
  const {page:metaPage,context:metaContext}=await episode(browser,host.url,meta,{width:390,height:794,protocol:4,now,config:configured});
  try{
    await intent(metaPage,true);
    const calls=await bannerCalls(metaPage);
    await command(metaPage,'#tab-home');
    await command(metaPage,'#home-league-open');
    await metaPage.locator('#hub[data-screen="league"] .league-page').waitFor();
    await command(metaPage,'#home');
    await command(metaPage,'#tab-home');
    await command(metaPage,'#album-open');
    await metaPage.locator('#hub[data-screen="album"] #workbench').waitFor();
    await command(metaPage,'#home');
    await intent(metaPage,true);
    assert.equal(await bannerCalls(metaPage),calls,'League and Workshop reuse the banner intent');
  }finally{await metaContext.close();}
  for(const order of ['sdk-first','foreground-first']){
    const seed=structuredClone(fixtures['before-8']);seed.meta.screen='play';
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,now,config:configured});
    try{
      const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
      const {prepareExplanation}=await vite.ssrLoadModule('/src/help/logic.ts');
      while((await save(page)).attempt.status==='playing'){
        const state=await save(page),board=getPuzzle(state.attempt.puzzleId),proof=prepareExplanation(board,state.attempt);
        assert.equal(proof.outcome,'ready');
        const {cellId,value}=proof.plan.assignments[0];
        const token=state.attempt.trayOrder.find(id=>!Object.values(state.attempt.placements).includes(id)&&board.tray[Number(id.slice(1))]===value);
        await command(page,`#tray [data-token="${token}"]`);await command(page,`#board [data-cell="${cellId}"]`);
      }
      const before=await save(page);
      await command(page,'#next');await page.waitForFunction(()=>!!window.rc30.live);
      await intent(page,false);
      await page.evaluate(()=>window.rc30.background(false));
      if(order==='sdk-first')await page.evaluate(()=>window.rc30.terminal('shown','sdk-dismissed'));
      else await page.evaluate(()=>window.rc30.background(true));
      await page.waitForTimeout(250);
      assert.equal((await save(page)).attempt.id,before.attempt.id);
      if(order==='sdk-first')await page.evaluate(()=>window.rc30.background(true));
      else await page.evaluate(()=>window.rc30.terminal('shown','sdk-dismissed'));
      await page.waitForFunction(previous=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!==previous,before.attempt.id);
      await intent(page,true);
      const next=(await save(page)).attempt.id;
      await page.evaluate(()=>window.rc30.background(true));
      assert.equal((await save(page)).attempt.id,next);
    }finally{await context.close();}
  }
  await writeFile(out+'/report.json',JSON.stringify({status:'PASS',scope:'Packaged Chromium and scripted native bridge',matrix,foregroundOrders:2,metaScenes:['league','workshop']},null,2));
  console.log('PT52 browser: four viewports, no ordinary-scene banner churn, both foreground/SDK orders PASS');
}finally{await browser.close();host.close();await vite.close();}
