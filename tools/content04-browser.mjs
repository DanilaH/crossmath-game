import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {serve,episode,save,tap,ready} from './qa/rc30-harness.mjs';
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const model=await vite.ssrLoadModule('/src/app/model.ts');
const {buildCampaignPlan,campaignRoute}=await vite.ssrLoadModule('/src/content/campaign47.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {createAttempt}=await vite.ssrLoadModule('/src/core/engine.ts');
const {reveal,materializeHelp}=await vite.ssrLoadModule('/src/help/reveal.ts');
const host=await serve(),browser=await chromium.launch({args:['--no-sandbox']});
const now='2026-12-02T12:00:00Z';
const seedAt=cursor=>{
 const seed=model.createSave('content04-browser',now,'UTC','first');
 seed.campaignPlan=buildCampaignPlan(seed);
 const prior=campaignRoute(seed);
 seed.profile.campaignCursor=cursor;
 seed.profile.solvedIds=prior.slice(0,cursor);
 seed.attempt=createAttempt(getPuzzle(prior[cursor]),'current');
 return seed;
};
const options={width:360,height:640,now,banner:true,protocol:4,config:{offline:true,commerce:true}};
try{
 const {page,context}=await episode(browser,host.url,seedAt(0),options);
 const first=await save(page);
 assert.equal(first.campaignExpansion.ids.length,600);
 assert.equal(first.attempt.puzzleId,first.campaignExpansion.ids[0]);
 await context.close();
 const old=seedAt(239),p=getPuzzle(old.attempt.puzzleId);
 for(const cell of p.cells)if(cell.given===undefined)Object.assign(old.attempt,materializeHelp(p,old.attempt,reveal(p,old.attempt,cell.id)));
 old.attempt.status='won';
 const seed=model.settleCompletion(old,now);
 const upgraded=await episode(browser,host.url,seed,options);
 const saved=await save(upgraded.page);
 assert.deepEqual(saved.result,seed.result);
 assert.deepEqual(saved.campaignExpansion.ids.slice(0,240),campaignRoute(seed));
 await tap(upgraded.page,'#next');
 await upgraded.page.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!=='current');
 const next=await save(upgraded.page);
 assert.equal(next.attempt.puzzleId,saved.campaignExpansion.ids[240]);
 await upgraded.page.reload();await ready(upgraded.page);
 assert.equal((await save(upgraded.page)).attempt.puzzleId,next.attempt.puzzleId);
 await upgraded.context.close();
 const tiers=[];
 for(const tier of ['easy','standard','hard','expert']){
  const seed=seedAt(23);seed.meta.screen='modes';
  const probe=await episode(browser,host.url,seed,options);
  await tap(probe.page,'#free-open');await tap(probe.page,'#free-tier-'+tier);
  const stored=await save(probe.page),board=getPuzzle(stored.attempt.puzzleId);
  assert.equal(board.difficulty,tier);assert.equal(stored.attempt.freeTierIndex,0);
  assert.equal(stored.meta.inactive.campaign.attempt.id,seed.attempt.id);
  tiers.push([tier,board.puzzleId]);await probe.context.close();
 }
 console.log(JSON.stringify({first:first.attempt.puzzleId,routeLength:first.campaignExpansion.ids.length,legacyReceipt:saved.result.id,level241:next.attempt.puzzleId,tiers}));
}finally{await browser.close();await host.close();await vite.close();}
