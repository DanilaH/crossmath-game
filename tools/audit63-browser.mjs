import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,save,serve,tap} from './qa/rc30-harness.mjs';
const out='.test-output/audit63',now='2026-12-07T12:00:00Z';
await mkdir(out,{recursive:true});
const web=await serve(process.env.AUDIT63_WEB??'dist'),browser=await chromium.launch();
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false,watch:null}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {createAttempt,applyCommand}=await vite.ssrLoadModule('/src/core/engine.ts');
const {getPuzzle,routes}=await vite.ssrLoadModule('/src/content/catalog.ts');
const rows=[];
try{
 for(const [width,height] of [[320,480],[390,844]])for(const language of ['ru','en']){
  const key=width+'x'+height+'-'+language;
  const seed=createSave('audit63-'+key,now,'UTC','initial');
  Object.assign(seed.settings,{language,sound:false,vibration:false});
  seed.meta.screen='home';
  const p=getPuzzle(routes.campaignSequence[1]);
  seed.profile.solvedIds=routes.campaignSequence.slice(0,1);seed.profile.campaignCursor=1;
  seed.attempt=applyCommand(p,createAttempt(p,'audit63-attempt'),{type:'PlaceFromTray',tokenId:'t0',cellId:p.cells.find(c=>c.given===undefined).id,commandId:'audit63-move',expectedRevision:0}).state;
  const {page,context}=await episode(browser,web.url,seed,{width,height,protocol:4,now,config:{commerce:true}});
  try{
   const before=await save(page);
   await tap(page,'#new-game');await page.locator('#hub[data-screen=modes]').waitFor();
   assert.equal(await page.locator('#game-choice').isHidden(),true);
   await page.screenshot({path:out+'/'+key+'-modes.png'});
   await tap(page,'#tab-home');await page.locator('#hub[data-screen=home]').waitFor();
   await tap(page,'#continue-game');await page.locator('#board:visible').waitFor();
   const after=await save(page);
   assert.equal(after.attempt.id,before.attempt.id);assert.deepEqual(after.attempt.placements,before.attempt.placements);
   rows.push({id:'A04',key,placements:after.attempt.placements});
  }finally{await context.close();}
  const work=createSave('audit63-work-'+key,now,'UTC','initial');
  Object.assign(work.settings,{language,sound:false,vibration:false});
  work.profile.solvedIds=routes.campaignSequence.slice(0,20);work.profile.fragments=4;work.meta.screen='album';
  const {page:wp,context:wc}=await episode(browser,web.url,work,{width,height,protocol:4,now,config:{commerce:true}});
  try{
   const card=wp.locator('[id^="instrument-card-"]').first();await card.scrollIntoViewIfNeeded();
   const pos=await wp.locator('#hub').evaluate(e=>e.scrollTop);
   for(let i=0;i<2;i++){
    await card.tap();await wp.locator('#card-dialog[open]').waitFor();
    const rect=await wp.locator('#card-title').boundingBox();assert.ok(rect&&rect.y>=0&&rect.y+rect.height<=height,rect);
    const art=await wp.locator('#card-body').boundingBox();assert.ok(art&&art.y<height&&art.y>=0);
    await wp.screenshot({path:out+'/'+key+'-workshop-'+i+'.png'});
    await wp.locator('#close-card').scrollIntoViewIfNeeded();await wp.locator('#close-card').tap();
    await wp.locator('#card-dialog:not([open])').waitFor({state:'attached'});
    assert.ok(Math.abs(await wp.locator('#hub').evaluate(e=>e.scrollTop)-pos)<=1);
   }
   rows.push({id:'A02',key,repeat:true,scrollRestored:true});
  }finally{await wc.close();}
 }
 await writeFile(out+'/report.json',JSON.stringify({status:'PASS',scope:'Chromium',rows},null,2)+'\n');
}finally{await browser.close();await vite.close();await web.close();}
