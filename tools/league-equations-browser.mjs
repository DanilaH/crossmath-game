import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';

const out='.test-output/league-equations';
await mkdir(out,{recursive:true});
const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const {campaignRoute}=await model.ssrLoadModule('/src/content/campaign47.ts');
const {registerDailyRecipe,generatedDailyAnswer}=await model.ssrLoadModule('/src/content/generatedDailyRecord.ts');
const {getPuzzle}=await model.ssrLoadModule('/src/content/catalog.ts');
const {joinLeague,leaguePoints,leagueRows}=await model.ssrLoadModule('/src/meta/league.ts');
const now='2026-12-11T11:00:00.000Z',day='2026-12-11';
const host=await serve(process.env.EQUATION_WEB),browser=await chromium.launch();
const errors=[],checks=[];
async function open(seed,options){
 const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,banner:true,now,config:{commerce:true},...options});
 page.on('pageerror',error=>errors.push(error.message));
 return {page,context};
}
function fixture(id,screen){
 const seed=createSave(id,now,'UTC','board-start');
 seed.meta.screen=screen;seed.profile.coins=1200;
 seed.profile.solvedIds=campaignRoute(seed).slice(20,36);
 seed.league=joinLeague(undefined,id,'UTC',now);
 return seed;
}
async function put(page,puzzle,answer,cellId){
 const current=await save(page);
 const token=puzzle.tray.findIndex((value,i)=>value===answer[cellId]&&!Object.values(current.attempt.placements).includes(`t${i}`));
 assert.ok(token>=0);
 const cell=`#board [data-cell="${cellId}"]`;
 await page.locator(cell).scrollIntoViewIfNeeded();
 await tap(page,`[data-token="t${token}"]`);await tap(page,cell);
}
try{
 const {page,context}=await open(fixture('equation-daily','home'));
 try{
  await ready(page);
  assert.match(await page.locator('#daily-primary').innerText(),/\+7 в Лигу/);
  await tap(page,'#daily-primary');
  assert.match(await page.locator('.daily-selection').innerText(),/\+7 в Лигу/);
  await tap(page,'#daily-play');
  await page.locator('#board [data-cell]').first().waitFor();
  const s=await save(page),assignment=s.meta.assignments[day];
  assert.ok(s.attempt.leagueDailyPromise);
  registerDailyRecipe(day,assignment);
  const p=getPuzzle(s.attempt.puzzleId),answer=generatedDailyAnswer(p.puzzleId);
  let prior=0,noticed=false;
  for(const cell of p.cells.filter(cell=>cell.given===undefined)){
   await put(page,p,answer,cell.id);
   const after=await save(page),points=leaguePoints(after.league.active);
   if(!noticed&&points>prior&&after.attempt.status==='playing'){
    assert.match(await page.locator('#league-move-points:visible').innerText(),new RegExp(`\\+${points-prior}`));
    noticed=true;
   }
   prior=points;
  }
  assert.ok(noticed);
  await page.locator('#result-league-daily-bonus:visible').waitFor();
  assert.match(await page.locator('#result-league-gain').innerText(),/\+14/);
  assert.match(await page.locator('#result-league-daily-bonus').innerText(),/\+7.*\+21/);
  const confirmed=await save(page);
  assert.equal(leaguePoints(confirmed.league.active),21);
  await page.screenshot({path:`${out}/today-result.png`});
  await page.reload();await ready(page);
  assert.equal(leaguePoints((await save(page)).league.active),21);
  assert.match(await page.locator('#result-league-daily-bonus').innerText(),/\+7/);
  checks.push('Today preview, confirmed points mid-board, 14 + 7 receipt, restart');
 }finally{await context.close();}
 {
  const setup=fixture('equation-explain','play');
  const {page,context}=await open(setup,{width:320,height:480});
  try{
   await ready(page);
   await tap(page,'#help');
   const manual=page.locator('#explain-manually:enabled');await manual.waitFor();
   await manual.scrollIntoViewIfNeeded();await tap(page,'#explain-manually');
   const after=await save(page);
   assert.deepEqual(after.attempt.placements,{});
   assert.equal(after.attempt.hintsUsed,1);
   const p=getPuzzle(after.attempt.puzzleId);
   const answer=(JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json')))[p.puzzleId].answer;
   await put(page,p,answer,p.cells.find(cell=>cell.given===undefined).id);
   const final=await save(page);
   assert.equal(leaguePoints(final.league.active),1);
   checks.push('Explanation-only UI leaves a manual move and gives a point');
  }finally{await context.close();}
 }
 {
  const setup=fixture('equation-standings','league');
  const {page,context}=await open(setup);
  try{
   await ready(page);
   const table=page.locator('#league-table');
   assert.equal(await table.locator('.league-row').count(),10);
   const late=page.locator('.league-observation').first();
   assert.match(await late.innerText(),/Вступление.*лидера было \d+ очк\./);
   assert.match(await page.locator('#league-rules').innerText(),/\+1.*\+7/);
   assert.doesNotMatch(await page.locator('#league-rules').textContent(),/виртуальн|virtual/i);
   await page.screenshot({path:`${out}/late-admission.png`});
   checks.push('Nine opponents, real late-join leader and weekly rule copy');
  }finally{await context.close();}
 }
 {
  const setup=fixture('equation-overtake','league');
  setup.meta.leagueOrigin='home';
  const active=setup.league.active;
  const weakest=leagueRows(active,Date.parse(now)).filter(row=>row.id!=='self'&&row.points>0).at(-1);
  assert.notEqual(weakest.id,'self');
  let remaining=weakest.points-1;
  for(const id of setup.profile.solvedIds){
   const count=Math.min(remaining,getPuzzle(id).equations.length);
   if(count)active.equationPoints[id]=count;
   remaining-=count;
  }
  assert.equal(remaining,0);
  const {page,context}=await open(setup);
  try{
   await page.emulateMedia({reducedMotion:'no-preference'});
   await ready(page);
   const self=page.locator('#league-table .league-row.is-self');
   const prior=Number(await self.getAttribute('data-place'));
   await page.evaluate(()=>{
    window.leagueRowMoves=0;
    const animate=Element.prototype.animate;
    Element.prototype.animate=function(...args){
     if(this.classList.contains('league-row'))window.leagueRowMoves++;
     return animate.apply(this,args);
    };
   });
   await tap(page,'#home');
   await tap(page,'#continue-game');
   const p=getPuzzle(setup.attempt.puzzleId);
   const answer=(JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json')))[p.puzzleId].answer;
   await put(page,p,answer,p.cells.find(cell=>cell.given===undefined).id);
   await tap(page,'#result-league-open');
   assert.ok(Number(await self.getAttribute('data-place'))<prior);
   assert.match(await page.locator('.league-observation').last().innerText(),/Обгон.*→/);
   assert.ok(await page.evaluate(()=>window.leagueRowMoves)>0);
   const place=await self.getAttribute('data-place');
   await tap(page,'#home');await page.locator('#result:visible').waitFor();
   await tap(page,'#result-league-open');await page.locator('#league-table').waitFor();
   assert.equal(await self.getAttribute('data-place'),place);
   assert.doesNotMatch(await page.locator('.league-observation').last().innerText(),/Обгон.*→/);
   assert.match(await page.locator('.league-observation').last().innerText(),/До |Отрыв |Вровень/);
   await page.screenshot({path:out+'/rival-after-reopen.png'});
   checks.push('Actual rank gain, reordered rows and current rival after reopening without repeated rise');
  }finally{await context.close();}
 }
 assert.deepEqual(errors,[]);
 await writeFile(`${out}/browser.json`,JSON.stringify({status:'PASS',checks},null,2)+'\n');
 console.log('League per-equation browser PASS · '+checks.join(' · '));
}finally{await browser.close();await host.close();await model.close();}
