import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,save,serve,tap} from './qa/rc30-harness.mjs';
import {reachBySwipe} from './qa/touch-scroll.mjs';
const out='.test-output/audit63-r';
await mkdir(out,{recursive:true});
const web=await serve(process.env.AUDIT63_R_WEB??'dist'),browser=await chromium.launch();
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false,watch:null}});
const {createSave,decodeSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {createAttempt,applyCommand}=await vite.ssrLoadModule('/src/core/engine.ts');
const {getPuzzle,routes,dailyVersion}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {calendarPuzzle}=await vite.ssrLoadModule('/src/meta/calendar.ts');
const {leagueTimeLeft}=await vite.ssrLoadModule('/src/ui/leagueView.ts');
const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
const rows=[],errors=[];
const now='2026-12-06T23:18:00.000Z';
const ready=page=>page.waitForFunction(()=>!document.querySelector('#pause').disabled);
const screenshot=(p,id)=>p.screenshot({path:out+'/'+id+'.png'});
async function reachable(page,selector,{min=44,line=true}={}){
 const result=await page.locator(selector).evaluate(n=>{
  const r=n.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(n);
  const text=range.getBoundingClientRect(),cs=getComputedStyle(n);
  const lineHeight=parseFloat(cs.lineHeight)||parseFloat(cs.fontSize)*1.2;
  return {text:n.textContent.trim(),x:r.x,y:r.y,width:r.width,height:r.height,oneLine:text.height<=lineHeight+3,inside:text.width<=r.width+1&&r.x>=-1&&r.right<=innerWidth+1&&r.y>=-1&&r.bottom<=innerHeight+1,hit:n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
 });
 assert.ok(result.inside&&result.hit&&result.height>=min&&(!line||result.oneLine),JSON.stringify({selector,...result}));
 return result;
}
async function scene(name,seed,options,run){
 const s=structuredClone(seed);
 Object.assign(s.settings,{language:options.language,sound:false,vibration:false,reducedMotion:true});
 const {page,context}=await episode(browser,web.url,decodeSave(s),{width:options.width,height:options.height,banner:options.banner,protocol:4,now:options.now??now,config:{commerce:true},video:options.record?out:undefined});
 page.on('pageerror',e=>errors.push(String(e)));
 const id=name+'-'+options.width+'x'+options.height+'-'+options.language+(options.banner?'-banner':'');
 try{await ready(page);const evidence=await run(page,id);rows.push({id,status:'PASS',evidence});}
 catch(e){await screenshot(page,id+'-FAIL');rows.push({id,status:'FAIL',error:String(e)});}
 finally{
  const video=page.video();await context.close();
  if(video){await video.saveAs(out+'/'+id+'.webm');await video.delete();}
 }
}
function seed(id,screen,wins=0){
 const s=createSave(id,now,'UTC',id+'-board');
 s.profile.solvedIds=routes.campaignSequence.slice(0,wins);
 s.meta.screen=screen;return s;
}
try{
 assert.equal(leagueTimeLeft(42*60_000,'ru'),'До конца: 42 мин');
 assert.equal(leagueTimeLeft(59_000,'ru'),'До конца: <1 мин');
 assert.equal(leagueTimeLeft(42*60_000,'en'),'Ends in: 42 min');
 for(const [width,height,banner] of [[320,480,false],[320,480,true],[390,844,false]])for(const language of ['ru','en']){
  const options={width,height,banner,language};
  await scene('R05-before-join',seed('r05-'+language,'league',20),options,async(p,id)=>{
   await p.locator('#league-join').waitFor();
   await reachable(p,'#league-join');
   const time=await p.locator('#league-remaining').textContent();
   assert.match(time,language==='ru'?/42 мин/:/42 min/);
   await screenshot(p,id);
   await p.clock.setFixedTime(new Date('2026-12-06T23:59:20Z'));
   await p.waitForFunction(()=>document.querySelector('#league-remaining').textContent.includes('<1'));
   await screenshot(p,id+'-last-minute');
   const lastMinute=await p.locator('#league-remaining').textContent();
   await p.clock.setFixedTime(new Date('2026-12-07T00:00:01Z'));
   await p.waitForFunction(()=>!document.querySelector('#league-remaining').textContent.includes('<1'));
   assert.match(await p.locator('#league-remaining').textContent(),language==='ru'?/6 д 23 ч/:/6d 23h/);
   await reachable(p,'#league-join');await tap(p,'#league-join');await p.locator('#league-table').waitFor();
   const joined=await save(p);assert.equal(joined.league.active.startDay,'2026-12-07');
   await screenshot(p,id+'-new-week');return {time,lastMinute,newWeek:joined.league.active.startDay};
  });
  await scene('R09-locked',seed('r09-'+language,'home'),{...options,record:width===320&&banner},async(p,id)=>{
   const scroll=await reachBySwipe(p,'#home-goals');
   await tap(p,'#home-goals');await p.locator('#goals-dialog[open]').waitFor();
   const copy=await p.locator('#goals-dialog').innerText();
   assert.equal((copy.match(language==='ru'?/Задания дня/g:/Daily goals/g)||[]).length,1);
   assert.match(copy,language==='ru'?/Ещё 5 побед/:/5 wins to go/);
   await screenshot(p,id);return {copy,scroll};
  });
  const active=seed('r08-'+language,'play',1);
  active.profile.campaignCursor=1;
  const board=getPuzzle(routes.campaignSequence[1]);active.attempt=createAttempt(board,'r08-board');
  active.attempt=applyCommand(board,active.attempt,{type:'PlaceFromTray',tokenId:'t0',cellId:board.cells.find(c=>c.given===undefined).id,commandId:'r08-first',expectedRevision:0}).state;
  await scene('R08-restart',active,{...options,record:width===320&&!banner},async(p,id)=>{
   const before=await save(p);
   await tap(p,'#pause');await p.locator('#restart').scrollIntoViewIfNeeded();await p.locator('#restart').tap();
   await p.locator('#restart-confirm:visible').waitFor();
   assert.equal(await p.locator('#pause-title').textContent(),language==='ru'?'Начать заново?':'Restart?');
   assert.equal(await p.locator('#settings-resources').isVisible(),false);
   const controls=[await reachable(p,'#restart-no'),await reachable(p,'#restart-yes')];
   await screenshot(p,id);
   await p.evaluate(()=>window.rc30.back());
   await p.locator('#restart-confirm').waitFor({state:'hidden'});
   assert.deepEqual((await save(p)).attempt.placements,before.attempt.placements);
   await tap(p,'#resume');
   return {controls,kept:true};
  });
  const race=seed('r06-'+language,'play',20);
  race.attempt=createAttempt(getPuzzle('cm-own-02-220'),'r06-board');
  race.profile.coins=60;
  await scene('R06-free',race,options,async(p,id)=>{
   await tap(p,'#race-strip');await tap(p,'#race-match');await p.locator('#race-start:enabled').waitFor();
   assert.equal((await p.locator('#race-start').textContent()).trim(),language==='ru'?'Старт':'Start');
   const ctl=await reachable(p,'#race-start');await screenshot(p,id);
   const before=await save(p);await tap(p,'#race-start');await p.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).meta.starRace?.active);
   assert.equal((await save(p)).profile.coins,before.profile.coins);
   await p.locator('#race-dialog').waitFor({state:'hidden'});await tap(p,'#race-strip');await tap(p,'#race-forfeit');assert.equal(await p.locator('#race-dialog-title').textContent(),language==='ru'?'Выйти из гонки?':'Leave the race?');
   assert.doesNotMatch(await p.locator('#race-dialog-content').innerText(),/Взнос|entry fee/i);
   await screenshot(p,id+'-leave');await tap(p,'#race-keep');
   assert.ok((await save(p)).meta.starRace.active);return {ctl};
  });
  const paid=structuredClone(race);paid.profile.id='r06-paid-'+language;
  paid.meta.starRace={version:1,started:1,recent:[],totals:{places:[0,0,0],forfeits:0,voids:0,net:0},consumed:{},history:{},invite:{wins:0}};
  await scene('R06-paid',paid,options,async(p,id)=>{
   await tap(p,'#race-strip');await tap(p,'#race-match');await p.locator('#race-start:enabled').waitFor();
   assert.match(await p.locator('#race-start').getAttribute('aria-label'),language==='ru'?/Старт · 20 монет/:/Start · 20 coins/);
   assert.equal(await p.locator('#race-start img').count(),1);
   const ctl=await reachable(p,'#race-start');await screenshot(p,id);
   assert.equal((await save(p)).profile.coins,60);
   await tap(p,'#race-start');await p.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).meta.starRace?.active);
   assert.equal((await save(p)).profile.coins,40);
   await p.locator('#race-dialog').waitFor({state:'hidden'});await tap(p,'#race-strip');await tap(p,'#race-forfeit');
   assert.match(await p.locator('#race-dialog-content').innerText(),language==='ru'?/Взнос не вернётся/:/fee won’t be refunded/);
   await screenshot(p,id+'-leave');await tap(p,'#race-abandon');
   await p.waitForFunction(()=>!JSON.parse(localStorage.getItem('crossmath.save.v1')).meta.starRace.active);
   assert.equal((await save(p)).profile.coins,40);return {ctl,paid:20};
  });
  const poor=structuredClone(paid);poor.profile.coins=19;poor.profile.id='r06-poor-'+language;
  await scene('R06-insufficient',poor,options,async(p,id)=>{
   await tap(p,'#race-strip');assert.equal(await p.locator('#race-match').count(),0);
   assert.match(await p.locator('#race-dialog-content').innerText(),/20/);await screenshot(p,id);
   assert.equal((await save(p)).profile.coins,19);return {noDebit:true};
  });
  if(width===320&&banner){
   const board=getPuzzle('cm-own-03-041'),compact=seed('r03-'+language,'play',20);
   compact.meta.assignments['2026-11-28']={puzzleId:board.puzzleId,calendarVersion:'calendar-v3'};
   compact.meta.inactive.campaign={attempt:compact.attempt,result:null};
   compact.attempt=createAttempt(board,'r03-bottom','daily');compact.attempt.dayKey='2026-11-28';compact.meta.activeSlot='daily:2026-11-28';
   await scene('R03-bottom',compact,{...options,record:true},async(p,id)=>{
    await p.waitForFunction(()=>innerHeight===430);
    const hole=board.cells.filter(c=>c.given===undefined).sort((a,b)=>b.y-a.y||b.x-a.x)[0];
    const port=p.locator('.board-scroll'),bounds=await port.boundingBox(),grid=await p.locator('#board').boundingBox();
    const target='#board [data-cell="'+hole.id+'"]';
    await screenshot(p,id+'-initial');
    const cdp=await p.context().newCDPSession(p),x=Math.round(bounds.x+Math.max(4,Math.min(12,(grid.x-bounds.x)/2))),y=Math.round(bounds.y+bounds.height*.8);
    const swipe=async()=>{await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-i*bounds.height*.075}]});await p.waitForTimeout(24);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(250);};
    try{
     await tap(p,'[data-token="t0"]');await swipe();
     const top=await port.evaluate(n=>n.scrollTop);assert.ok(top>0,'raw swipe moved the scroll port');
     await screenshot(p,id+'-swiped');
     await tap(p,target);await p.locator('#undo:enabled').waitFor();
     assert.equal((await save(p)).attempt.placements[hole.id],'t0');
     await screenshot(p,id+'-placed');
     await tap(p,'#undo');assert.equal((await save(p)).attempt.placements[hole.id],undefined);
     await screenshot(p,id+'-undo');
     return {cell:hole.id,scrollTop:top,placed:true,undo:true};
    }finally{await cdp.detach();}
   });
  }
  const lost=seed('r11-'+language,'calendar',20);
  const daily='2026-11-06',dailyPuzzle=calendarPuzzle(daily);
  lost.meta.assignments[daily]={puzzleId:dailyPuzzle,calendarVersion:dailyVersion};
  lost.meta.inactive.campaign={attempt:lost.attempt,result:null};
  lost.attempt=createAttempt(getPuzzle(dailyPuzzle),'r11-lost','daily');
  Object.assign(lost.attempt,{dayKey:daily,lives:0,status:'out-of-lives'});
  lost.meta.activeSlot='daily:'+daily;
  lost.meta.calendarSelectedDay=daily;
  await scene('R11-lost',lost,{...options,record:width===320&&banner},async(p,id)=>{
   const btn=p.locator('#daily-play');
   assert.equal(await btn.textContent(),language==='ru'?'К попытке':'View attempt');
   await reachBySwipe(p,'#daily-play');await screenshot(p,id);await tap(p,'#daily-play');
   await p.locator('#defeat:visible').waitFor();
   assert.equal((await save(p)).attempt.status,'out-of-lives');
   assert.equal((await save(p)).attempt.dayKey,daily);
   assert.equal(await p.locator('#retry-daily').textContent(),language==='ru'?'Начать заново · бесплатно':'Restart · free');
   assert.equal(await p.locator('#defeat-calendar').textContent(),language==='ru'?'В календарь':'Back to calendar');
   await reachable(p,'#retry-daily');await reachable(p,'#defeat-calendar');await screenshot(p,id+'-attempt');
   await tap(p,'#defeat-calendar');await p.locator('#hub[data-screen=calendar]').waitFor();
   assert.equal((await save(p)).meta.calendarSelectedDay,daily);
   await reachBySwipe(p,'#daily-play');await tap(p,'#daily-play');
   await p.locator('#defeat:visible').waitFor();const prior=await save(p);
   await tap(p,'#retry-daily');await p.locator('#board:visible').waitFor();
   const restarted=await save(p);assert.equal(restarted.attempt.dayKey,daily);assert.equal(restarted.attempt.status,'playing');
   assert.equal(restarted.profile.coins,prior.profile.coins);assert.deepEqual(restarted.attempt.placements,{});
   await screenshot(p,id+'-restarted');return {day:daily,returned:true,restarted:true};
  });
  await scene('R07-replace',seed('r07-'+language,'modes',20),{...options,record:width===320&&!banner},async(p,id)=>{
   const firstScroll=await reachBySwipe(p,'#free-open');await tap(p,'#free-open');await tap(p,'#free-tier-easy');
   const current=await save(p),puzzle=getPuzzle(current.attempt.puzzleId),hole=puzzle.cells.find(c=>c.given===undefined);
   await tap(p,'[data-token="t0"]');await tap(p,'#board [data-cell="'+hole.id+'"]');
   const first=await save(p);assert.equal(first.attempt.placements[hole.id],'t0');
   await tap(p,'#home');await tap(p,'#tab-modes');const secondScroll=await reachBySwipe(p,'#free-open');await tap(p,'#free-open');await tap(p,'#free-tier-standard');
   await p.locator('#replace-dialog[open]').waitFor();
   assert.equal(await p.locator('#replace-title').textContent(),language==='ru'?'Начать новое поле?':'Start a new board?');
   assert.equal(await p.locator('#replace-description').textContent(),language==='ru'?'Текущие ходы сбросятся':'Current moves will be lost');
   const controls=[await reachable(p,'#keep-board'),await reachable(p,'#replace-board')];
   await screenshot(p,id);await tap(p,'#keep-board');
   assert.deepEqual((await save(p)).attempt.placements,first.attempt.placements);
   await tap(p,'#home');await tap(p,'#tab-modes');await reachBySwipe(p,'#free-open');await tap(p,'#free-open');await tap(p,'#free-tier-standard');
   await p.locator('#replace-dialog[open]').waitFor();await tap(p,'#replace-board');
   const replaced=await save(p);assert.notEqual(replaced.attempt.id,first.attempt.id);assert.deepEqual(replaced.attempt.placements,{});
   assert.equal(getPuzzle(replaced.attempt.puzzleId).difficulty,'standard');
   await screenshot(p,id+'-replaced');return {controls,kept:true,replaced:true,firstScroll,secondScroll};
  });
  const trophy=structuredClone(fixtures['trophy-result']);
  await scene('R10-trophy',trophy,{...options,now:'2026-11-30T12:00:00Z'},async(p,id)=>{
   await p.locator('#result[data-stage=settled]').waitFor();
   const caption=await p.locator('#result-awards-open').textContent();
   assert.match(caption,language==='ru'?/Трофей за ноябрь/:/November trophy/i);
   const labels=await p.locator('#result-rare').evaluate(n=>JSON.parse(n.dataset.labels));
   if(labels.length>1)assert.match(caption,new RegExp(String(labels.length-1)));
   await reachable(p,'#result-awards-open',{line:false});await reachable(p,'#next',{line:false,min:48});
   await screenshot(p,id);return {caption,labels};
  });
  const unlocked=structuredClone(fixtures['after-5']);unlocked.meta.screen='home';
  await scene('R09-unlocked',unlocked,{...options,now:'2026-11-23T12:00:00Z'},async(p,id)=>{
   const scroll=await reachBySwipe(p,'#home-goals');await tap(p,'#home-goals');
   const modal=p.locator('#goals-dialog[open]');await modal.waitFor();
   const copy=await modal.innerText();assert.equal((copy.match(language==='ru'?/Задания дня/g:/Daily goals/g)||[]).length,1);
   const goals=modal.locator('[data-quest]');assert.equal(await goals.count(),3);
   for(const g of await goals.all())assert.match(await g.innerText(),/\d+\s*\/\s*\d+/);
   await screenshot(p,id);return {goals:await goals.count(),scroll};
  });
  const singleTrophy=structuredClone(fixtures['trophy-result']);singleTrophy.result.badges=[];
  await scene('R10-trophy-only',singleTrophy,{...options,now:'2026-11-30T12:00:00Z'},async(p,id)=>{
   await p.locator('#result[data-stage=settled]').waitFor();
   const caption=await p.locator('#result-awards-open').textContent();
   assert.match(caption,language==='ru'?/^Трофей за ноябрь$/:/^November trophy$/i);
   await reachable(p,'#result-awards-open',{line:false});await reachable(p,'#next',{line:false,min:48});
   await screenshot(p,id);return {caption,fixture:'presentation-only receipt variant; no live payout claim'};
  });
  const won=structuredClone(fixtures['trophy-calendar']);won.meta.screen='calendar';won.meta.calendarSelectedDay='2026-11-30';delete won.meta.calendarTrophyMonth;
  await scene('R11-won',won,{...options,now:'2026-11-30T12:00:00Z'},async(p,id)=>{
   await p.locator('#daily-play').waitFor();assert.equal(await p.locator('#daily-play').textContent(),language==='ru'?'Открыть результат':'View result');
   await reachBySwipe(p,'#daily-play');await screenshot(p,id);await tap(p,'#daily-play');
   await p.locator('#result:visible,#card-dialog[open]').first().waitFor();
   return {won:true};
  });
 }
 await writeFile(out+'/report.json',JSON.stringify({status:rows.every(r=>r.status==='PASS')&&!errors.length?'PASS':'FAIL',scope:'actual Chromium inputs, not Android SDK or physical phone',rows,errors},null,2)+'\n');
 assert.ok(rows.every(r=>r.status==='PASS')&&!errors.length,JSON.stringify(rows.filter(r=>r.status!=='PASS')));
}finally{await browser.close();await vite.close();await web.close();}
