import { chromium } from '@playwright/test';
import { createServer } from 'node:http';
import { readFile,mkdir,writeFile } from 'node:fs/promises';
import { resolve,extname } from 'node:path';
import assert from 'node:assert/strict';

const root=resolve('dist'),out=resolve('.test-output/meta-ui');await mkdir(out,{recursive:true});
const p3=JSON.parse(await readFile(root+'/native-build.json','utf8')).releaseCandidate===true;
const releaseBoards=JSON.parse(await readFile('docs/spec/product/content_v2/boards.json','utf8'));
const boards=JSON.parse(await readFile('docs/spec/product/content_v09/boards.json','utf8')).concat(releaseBoards,JSON.parse(await readFile('src/content/additionalBoards.json','utf8')),JSON.parse(await readFile('src/content/expansionBoards.json','utf8')));
const answers={...JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json','utf8')), ...JSON.parse(await readFile('docs/spec/product/content_v2/author_solutions.json','utf8')), ...JSON.parse(await readFile('src/content/expansionAnswers.json','utf8'))};
const additionalAnswers=JSON.parse(await readFile('docs/experiments/content03/author_solutions.json','utf8'));
for(const m of JSON.parse(await readFile('docs/acceptance/release29/content-map.json','utf8')))answers[m.product]=additionalAnswers[m.source];
const day='2026-11-18';
const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.woff2':'font/woff2'};
const server=createServer(async(req,res)=>{try{const path=resolve(root,'.'+new URL(req.url,'http://local').pathname);assert.ok(path===root||path.startsWith(root+'/'));res.setHeader('Content-Type',mime[extname(path)]??'text/html');res.end(await readFile(path===root?root+'/index.html':path));}catch{res.writeHead(404).end();}});
let browser;const checks=[],errors=[],geometry=[];
try{
 await new Promise(done=>server.listen(0,'127.0.0.1',done));browser=await chromium.launch({headless:true});
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,timezoneId:'UTC'}),page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date(day+'T12:00:00Z')});
 const url=`http://127.0.0.1:${server.address().port}/`;
 const ready=()=>page.locator('html[data-state=ready]').waitFor();
 const snapshot=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')));
 const tap=async(selector)=>{await page.locator(selector).tap();await page.locator('#home:enabled').waitFor();};
 const resizeViewport=async(width,height)=>{
  // CDP can acknowledge the viewport command before Chromium dispatches its resize event.
  await page.evaluate(({width,height})=>{
   const onResize=()=>{
    if(innerWidth!==width||innerHeight!==height)return;
    removeEventListener('resize',onResize);
    requestAnimationFrame(()=>requestAnimationFrame(()=>{window.viewportSettled=true;}));
   };
   window.viewportSettled=false;
   addEventListener('resize',onResize);
  },{width,height});
  await page.setViewportSize({width,height});
  await page.waitForFunction(()=>window.viewportSettled);
 };
 const hasFreeKind=(attempt,kind)=>p3?attempt.freeTierPolicy==='tier-v1'&&
   boards.find(board=>board.puzzleId===attempt.puzzleId).difficulty===(kind==='relax'?'easy':'standard'):attempt.freeTrack===kind;
 const openModes = async () => {
  await tap('#tab-modes');
  await page.locator('#hub[data-screen=modes]').waitFor();
 };
 const solve=async()=>{const save=await snapshot(),p=boards.find(p=>p.puzzleId===save.attempt.puzzleId),answer=answers[p.puzzleId].answer;for(const cell of p.cells.filter(c=>c.given===undefined)){const s=await snapshot();if(p.tray[Number(s.attempt.placements[cell.id]?.slice(1))]===answer[cell.id])continue;const used=new Set(Object.values(s.attempt.placements)),token=p.tray.findIndex((v,i)=>v===answer[cell.id]&&!used.has('t'+i));assert.notEqual(token,-1);await tap(`[data-token="t${token}"]`);await tap(`[data-cell="${cell.id}"]`);}assert.equal((await snapshot()).attempt.status,'won');await page.locator('#result:visible').waitFor();await page.locator('#result[data-stage=settled]:visible').waitFor();};
 await page.goto(url);await ready();
 await tap('#home');
 assert.equal(await page.locator('.resume-card h1').innerText(),'Поле 1');
 assert.equal(await page.locator('#hub .primary').count(),1);
 assert.equal(await page.locator('#new-game').isEnabled(),true);
 await tap('#tab-calendar');
 assert.equal(await page.locator('#daily-play').isDisabled(),true);
 await openModes();
 assert.equal(await page.locator('#free-open').isDisabled(),true);
 await tap('#tab-home');
 const beforeSheet=await snapshot();
 await tap('#new-game');
 if(p3){
  await page.locator('#hub[data-screen=modes]').waitFor();
  assert.equal(await page.locator('#game-choice').isHidden(),true);
  await tap('#tab-home');await page.locator('#hub[data-screen=home]').waitFor();
  const after=await snapshot();assert.deepEqual(after.attempt.placements,beforeSheet.attempt.placements);assert.equal(after.attempt.id,beforeSheet.attempt.id);assert.deepEqual(after.profile,beforeSheet.profile);
 }else{
  await page.locator('#game-choice[open]').waitFor();
  assert.equal(await page.locator('#game-choice-options button').count(),1);
  await page.keyboard.press('Escape');await page.locator('#game-choice').waitFor({state:'hidden'});
  assert.deepEqual(await snapshot(),beforeSheet);
  await page.waitForFunction(()=>document.activeElement?.id==='new-game');
 }
 await tap('#continue-game');
 for(let win=1;win<=5;win++){
  if(win>1)await tap('#next');await solve();const s=await snapshot();
  if([3,4].includes(win))assert.equal(s.profile.fragments,win-2);
  if(win===3){
   const frame=page.locator('#instrument-reward');
   const receipt=page.locator('#result-awards-open');
   await page.locator('#result[data-stage=settled]').waitFor();
   for (const [width,height] of [[320,568],[390,844]]) {
    await page.setViewportSize({width,height});
    assert.equal(await page.locator('#next').isEnabled(),true);
    const box=await receipt.boundingBox();
    assert.ok(box && box.height>=44 && box.y>=0 && box.y+box.height<=height);
   }
   await tap('#result-awards-open');
   await page.locator('#result-awards[open]').waitFor();
   assert.match(await frame.innerText(),/1\/4/);
   if(p3)await page.locator('#result-free:visible').waitFor();
   else assert.equal(await page.locator('#result-unlock').innerText(),'Попробовать спокойную игру');
   await frame.tap();
   await page.locator('#card-dialog[open]').waitFor();
   assert.equal(await page.locator('#card-title').innerText(),'Счёты');
   assert.match(await page.locator('#card-body .next-part').innerText(),/1\/4/);
   assert.equal(await page.locator('#card-body .earned').count(),1);
   await tap('#close-card');
   await page.waitForFunction(()=>document.activeElement?.id==='result-awards-open');
   await page.reload();await ready();
   assert.equal(await receipt.isVisible(),true);
   assert.equal(await page.locator('#instrument-reward.arrived').count(),0);
   const restored=await snapshot();
   assert.deepEqual(restored.result,s.result);
   assert.equal(restored.profile.fragments,1);
   assert.equal(restored.profile.coins,s.profile.coins);
   assert.equal(await page.locator('#reward-breakdown').count(),0);
   checks.push('compact award, abacus inspection, same result on close and cold reload; no duplicate grant');
   await tap('#home');await openModes();assert.equal(await page.locator('#free-open').isEnabled(),true);await tap('#free-open');if(p3)await tap('#free-tier-easy');const free=await snapshot();assert.equal(free.attempt.mode,'free');assert.equal(free.meta.inactive.campaign.attempt.status,'won');await tap('#home');await page.reload();await ready();await tap('#continue-game');assert.equal((await snapshot()).attempt.id,free.attempt.id);await tap('#home');await openModes();await tap('#campaign-continue');assert.equal((await snapshot()).attempt.mode,'campaign');await solve();win=4;assert.equal((await snapshot()).profile.fragments,2);}
 }
 if(p3)await page.locator('#result-daily-open:visible').waitFor();
 else{
  await page.locator('#result[data-stage=settled]').waitFor();
  await tap('#result-awards-open');
  assert.equal(await page.locator('#result-unlock').innerText(),'Открыть задачу дня');
  await tap('#result-awards-close');
 }
 const fifth=await snapshot();assert.equal(fifth.meta.quests.slots.every(s=>s.progress===0&&!s.paid),true);checks.push('fresh profile: unlocks at 3/5; fifth win creates missions without retroactive credit; Free/campaign slots restore');
 await tap('#home');
 assert.equal(await page.locator('.resume-card h1').innerText(),'Поле 6');
 assert.equal(await page.locator('#game-choice').isHidden(),true);
 for (const [width,height] of [[320,480],[320,568],[360,640],[390,844]]) {
  await page.setViewportSize({width,height});
  await page.evaluate(async () => {
   await document.fonts.ready;
   document.getElementById('hub').scrollTop=0;
  });
  const data=await page.evaluate(()=>{
   const rect=s=>document.querySelector(s).getBoundingClientRect();
   const tabTop=rect('#root-tabs').top;
   const panels=['.resume-card','#daily-primary','#album-open'].map(rect);
   const controls=['#campaign-primary','#new-game','#daily-primary','#album-open','#tab-modes'].map(rect);
   return {panelBottoms:panels.map(r=>r.bottom),tabTop,minTarget:Math.min(...controls.map(r=>Math.min(r.width,r.height))),
     firstViewport:panels.every(r=>r.top>=0&&r.bottom<=tabTop&&r.left>=0&&r.right<=innerWidth),
     documentHeight:document.documentElement.scrollHeight,navHeight:rect('#root-tabs').height,scrollY,
     hubTop:rect('#hub').top,hubBottom:rect('#hub').bottom,hubHeight:document.getElementById('hub').scrollHeight};
  });
  if(width===320&&data.hubHeight>data.hubBottom-data.hubTop+1){
   // #36 explicitly permits necessary compact scrolling; no arbitrary trailing space.
   assert.ok(data.hubHeight-Math.max(...data.panelBottoms)+data.hubTop<=10,JSON.stringify(data));
   if(Math.max(...data.panelBottoms)>data.hubBottom+1){
    await page.mouse.move(width/2,height/2);await page.mouse.wheel(0,height);
    await page.waitForFunction(()=>document.getElementById('hub').scrollTop>0);
   }
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   assert.equal(await page.locator('#daily-primary').evaluate(e=>{const r=e.getBoundingClientRect(),tab=document.querySelector('#root-tabs').getBoundingClientRect();return r.top>=60&&r.bottom<=tab.top+1&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),true);
   await page.evaluate(()=>{document.getElementById('hub').scrollTop=0;});
  }else{assert.ok(data.firstViewport, JSON.stringify(data));assert.equal(data.documentHeight,height);}
  assert.equal(data.scrollY,0);
  assert.ok(data.minTarget>=48);
  geometry.push({screen:'home',viewport:[width,height],...data});
  await page.screenshot({path:out+`/home-five-${width}x${height}.png`});
 }
 await openModes();
 await page.screenshot({path:out+'/modes-five.png'});
 await tap('#tab-home');
 await tap('#daily-primary');
 await tap('#daily-play');
 assert.equal((await snapshot()).attempt.dayKey,day);
 assert.match(await page.locator('#lives').innerText(),/3\s*\/\s*3/);
 await solve();
 checks.push('one campaign CTA after five wins; direct Daily opens today; home actions fit on 320×568 and 390×844');
 const daily=await snapshot();assert.equal(daily.result.coins,105);assert.equal(daily.result.baseCoins,15);assert.equal(boards.find(p=>p.puzzleId===daily.attempt.puzzleId).bucket,'daily');assert.equal(daily.result.dailyCoins,30);assert.equal(daily.result.taskCoins,30);assert.equal(daily.result.setCoins,30);assert.equal(daily.profile.fragments,3);await page.screenshot({path:out+'/daily-v2.png',fullPage:true});
 await page.reload();await ready();assert.deepEqual((await snapshot()).result,daily.result);assert.equal((await snapshot()).profile.coins,daily.profile.coins);await tap('#next');assert.match(await page.locator(`.month-day[data-day="${day}"]`).getAttribute('aria-label'),/Решено/);assert.equal(await page.locator('#hub [data-quest]:visible').count(),0);await tap('#calendar-goals');assert.equal(await page.locator('#goals-dialog [data-quest]:visible').count(),3);await tap('#goals-close');assert.equal(await page.locator('.month-day[data-state=future]:enabled').count(),0);
 await page.setViewportSize({width:320,height:568});
 await page.evaluate(()=>scrollTo(0,0));
 const ticket=await page.locator('.daily-selection').boundingBox();
 const month=await page.locator('.daily-month').boundingBox();
 assert.ok(ticket && month && ticket.y>=0 && ticket.y+ticket.height<=month.y+1);
 await page.setViewportSize({width:390,height:844});checks.push('actual UI Daily v2: +105 breakdown, three lives, dated completion, cold restore pays once');
 await tap('#tab-home');await tap('#campaign-primary');await solve();await tap('#next');await solve();assert.equal((await snapshot()).profile.fragments,4);assert.equal((await snapshot()).result.cardCoins,20);assert.match(await page.locator('#instrument-reward').innerText(),/Счёты · собрано 4\/4/);
 assert.equal(await page.locator('#instrument-reward[data-complete="true"] .fitted-now[data-part="4"]').count(),1);
 await page.locator('#result[data-stage=settled]').waitFor();
 await tap('#result-awards-open');
 if(!await page.locator('#card-dialog').evaluate(dialog=>dialog.open))await tap('#instrument-reward');
 await page.locator('#card-dialog[open]').waitFor();
 assert.equal(await page.locator('#card-body .earned').count(),4);
 await tap('#close-card');
 await tap('#home');await tap('#album-open');
 assert.match(await page.locator('#workbench').innerText(),/Счётные палочки/);
 assert.equal(await page.locator('#workbench .unearned-part[data-part="1"]').count(),1);
 assert.equal(await page.locator('[data-card="weights"][data-assembly="pending"] .unearned-part').count(),4);
 await tap('#workbench');await page.locator('#card-dialog[open]').waitFor();
 assert.equal(await page.locator('#card-title').innerText(),'Счётные палочки');
 await tap('#close-card');await page.waitForFunction(()=>document.activeElement?.id==='workbench');
 const first=page.locator('[data-card="abacus"][data-assembly="complete"]');assert.match(await first.innerText(),/Собрано/);assert.equal(await first.locator('svg g[display="none"]').count(),0);await first.tap();await page.locator('#card-dialog[open]').waitFor();assert.equal(await page.locator('#card-body .earned').count(),4);await page.keyboard.press('Escape');await page.locator('#card-dialog').waitFor({state:'hidden'});checks.push('eighth distinct win: +20 card receipt, four visible abacus layers and accessible part list');
 for(const [width,height] of [[320,568],[360,640],[390,844],[800,1280]]){
  await page.setViewportSize({width,height});const data=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,minTarget:Math.min(...[...document.querySelectorAll('#hub button')].map(e=>e.getBoundingClientRect().height))}));assert.equal(data.overflow,false);assert.ok(data.minTarget>=48);geometry.push({screen:'album',viewport:[width,height],...data});await page.screenshot({path:out+`/album-${width}.png`,fullPage:true});
 }
 await tap('#home');await tap('#tab-profile');await tap('#profile-rank');await page.locator('#card-dialog[open]').waitFor();assert.match(await page.locator('#card-body').innerText(),/XP/);await tap('#close-card');await tap('#tab-home');
 await resizeViewport(320,568);
 const expectWidth = () => page.evaluate(() => ({
  layout:document.documentElement.scrollWidth, visual:Math.round(visualViewport.width), scale:visualViewport.scale,
 }));
 const visibleTap = async selector => {
  const point = await page.locator(selector).evaluate(el => {
   const box = el.getBoundingClientRect();
   const x = (box.left + box.right) / 2;
   const y = (Math.max(0, box.top) + Math.min(visualViewport.height, box.bottom)) / 2;
   const target = document.elementFromPoint(x,y);
   return {x,y, hit:el.contains(target), box:box.toJSON(),
     target:target?.id||target?.tagName, screen:document.querySelector('#hub').dataset.screen,
     focus:document.activeElement?.id, scroll:[scrollX,scrollY,document.querySelector('#hub').scrollTop],
     viewport:[visualViewport.width,visualViewport.height,visualViewport.offsetLeft,visualViewport.offsetTop,visualViewport.scale]};
  });
  assert.ok(point.hit, selector+' '+JSON.stringify(point));
  await page.touchscreen.tap(point.x,point.y);
  await page.locator('#home:enabled').waitFor();
 };
 assert.deepEqual(await expectWidth(),{layout:320,visual:320,scale:1});
 const albumInteraction=async(id,width)=>{
  await page.evaluate(()=>{
   const events=[];
   window.compactTouchEvents=events;
   for(const type of ['pointerdown','pointerup','pointercancel','click']){
    document.addEventListener(type,event=>{
     events.push({type,id:event.target.closest?.('button')?.id,x:event.clientX,y:event.clientY});
     if(events.length>24)events.shift();
    },{capture:true});
   }
  });
  try {
   await page.locator('#tab-home[aria-current=page]').waitFor();
   await visibleTap('#album-open');
   await page.locator('#hub[data-screen=album] #workbench').waitFor();
   await page.waitForFunction(()=>document.activeElement?.id==='deep-title');
   assert.deepEqual(await expectWidth(),{layout:width,visual:width,scale:1});
   await page.screenshot({path:out+'/workshop-'+id+'.png'});
   await visibleTap('#home');
   await page.locator('#hub[data-screen=home]').waitFor();
   assert.deepEqual(await expectWidth(),{layout:width,visual:width,scale:1});
   assert.equal(await page.locator('#tab-home[aria-current=page]').isVisible(),true);
  } catch(error) {
   const state=await page.evaluate(()=>({
    screen:document.querySelector('#hub').dataset.screen,focus:document.activeElement?.id,
    scroll:[scrollX,scrollY,document.querySelector('#hub').scrollTop],events:window.compactTouchEvents,
    size:[innerWidth,innerHeight,visualViewport.width,visualViewport.height,visualViewport.scale],
    rects:['home','album-open'].map(id=>document.getElementById(id)?.getBoundingClientRect().toJSON()),
   }));
   await writeFile(out+'/workshop-'+id+'-failure.json',JSON.stringify(state,null,2));
   await page.screenshot({path:out+'/workshop-'+id+'-failure.png'});
   throw error;
  }
 };
 await albumInteraction('resize-320',320);
 await page.reload();await ready();
 await albumInteraction('cold-320',320);
 await albumInteraction('repeat-320',320);
 await resizeViewport(390,844);
 await albumInteraction('paired-390',390);
 await resizeViewport(320,568);
 const modesBox = await page.locator('#tab-modes').boundingBox();
 assert.ok(modesBox && modesBox.y + modesBox.height <= 568 && modesBox.height >= 48);
 await visibleTap('#tab-modes');
 await page.locator('#hub[data-screen=modes]').waitFor();
 assert.equal(await page.locator('#game-choice').isHidden(),true);
 await page.locator('#free-open').scrollIntoViewIfNeeded();
 await visibleTap('#free-open');
 if(p3)await visibleTap('#free-tier-easy');
 await page.waitForFunction(() => document.querySelector('#hub').hidden);
 assert.ok(hasFreeKind((await snapshot()).attempt,'relax'));
 await tap('#home');
 await page.reload(); await ready();
 await page.setViewportSize({width:390,height:844});
 await openModes();
 await tap('.campaign-history summary');
 assert.equal(await page.getByRole('button',{name:'Открыть поле 1',exact:true}).isVisible(),true);
 assert.equal(await page.locator('#last-result').isVisible(),true);
 await tap('#tab-home');
 checks.push('320×568: direct touches open Workshop, return to Home and open Relax from Modes; campaign owns its history and receipt');

 const durationFixture = await snapshot();
 for (const [seconds, expected] of [[0,'0 с'],[5.64890000000596,'5 с'],[59.99,'59 с'],[60.01,'1 мин 0 с'],[3600,'60 мин 0 с']]) {
  durationFixture.career.modes.campaign.seconds = seconds;
  await page.evaluate(save=>localStorage.setItem('crossmath.save.v1',JSON.stringify(save)),durationFixture);
  await page.reload(); await ready(); await tap('#tab-profile');await tap('#profile-statistics summary');
  const row = page.locator('[data-stats=campaign] .stat-rows > div').filter({hasText:'Активное время'});
  assert.equal(await row.locator('dd').innerText(),expected);
  assert.equal((await snapshot()).career.modes.campaign.seconds,seconds);
 }
 await tap('#tab-home');
 checks.push('profile: active duration floors total seconds for display and leaves saved precision intact');
 const before=await snapshot();await page.clock.setSystemTime(new Date(new Date(day+'T12:00:00Z').getTime()+3*86400000));await page.reload();await ready();const after=await snapshot();assert.equal(after.meta.issuedDays,before.meta.issuedDays+1);assert.equal(after.meta.completedDates.includes(day),true);await tap('#tab-calendar');assert.equal(await page.locator(`.month-day[data-day="${day}"]`).isEnabled(),true);assert.equal(await page.locator('.month-day[data-state=future]:enabled').count(),0);await page.screenshot({path:out+'/calendar.png',fullPage:true});checks.push('fixed profile zone, three missed days advance one issuance, past/completed/future dates remain distinct');
 // Explicit boundary fixture, not claimed as 228 UI-played wins. Reward arithmetic is covered by whole-bank tests.
 const fixture=await snapshot();fixture.profile.solvedIds=[...new Set([...fixture.profile.solvedIds,...boards.map(p=>p.puzzleId)])].slice(0,228);fixture.profile.fragments=48;fixture.profile.paidCardIds=JSON.parse(await readFile('docs/spec/product/meta_v08/config.json','utf8')).cards.map(c=>c.id);fixture.meta.screen='album';fixture.meta.quests=null;
 await page.evaluate(save=>localStorage.setItem('crossmath.save.v1',JSON.stringify(save)),fixture);await page.reload();await ready();assert.equal(await page.locator('.collection-card').count(),12);assert.equal(await page.locator('.collection-card svg g[display="none"]').count(),0);assert.match(await page.locator('.collection-summary').innerText(),/Мастерская собрана/);await page.screenshot({path:out+'/album-complete-fixture.png',fullPage:true});
 fixture.profile.solvedIds.push(boards.find(board=>!fixture.profile.solvedIds.includes(board.puzzleId)).puzzleId);await page.evaluate(save=>localStorage.setItem('crossmath.save.v1',JSON.stringify(save)),fixture);await page.reload();await ready();assert.equal((await snapshot()).profile.fragments,48);assert.equal(await page.locator('.collection-card svg g[display="none"]').count(),0);checks.push('labelled 228/229 fixtures: complete 12-card album stays available, no 49th fragment');
 // Actual confirmation, failed write, retry and focus restoration after a meaningful board.
 const tierButton=kind=>kind==='relax'?'#free-tier-easy':'#free-tier-standard';
 const requestFree=async(kind,withPicker=true)=>{
   if(!p3)return tap(kind==='relax'?'#free-open':'#challenge-open');
   if(withPicker)await tap('#free-open');
   await tap(tierButton(kind));
 };
 const freeFocus=kind=>p3?tierButton(kind).slice(1):kind==='relax'?'free-open':'challenge-open';

 await page.setViewportSize({width:390,height:844});
 await tap('#home');await openModes();await requestFree('relax');
 const free = (await snapshot()).attempt;
 const editable = boards.find(board=>board.puzzleId===free.puzzleId).cells.find(cell=>cell.given===undefined);
 await tap('[data-token="t0"]');await tap(`[data-cell="${editable.id}"]`);await tap('#home');
 await page.reload();await ready();
 await openModes();await requestFree('challenge');
 await page.locator('#replace-dialog[open]').waitFor();
 assert.equal(await page.locator('#game-choice').isHidden(),true);
 await page.waitForFunction(()=>document.activeElement.id==='keep-board');
 const beforeReplace=await snapshot();
 assert.equal(beforeReplace.attempt.id,free.id);
 assert.equal(Object.keys(beforeReplace.attempt.placements).length,1);
 await page.screenshot({path:out+'/u1-ru-dialog.png'});
 await page.keyboard.press('Escape');
 await page.waitForFunction(id=>!document.querySelector('#replace-dialog').open&&document.activeElement.id===id,freeFocus('challenge'));
 assert.deepEqual((await snapshot()).attempt,beforeReplace.attempt);
 await page.screenshot({path:out+'/u1-ru-cancel.png'});
 await requestFree('challenge',!p3);await page.waitForFunction(()=>document.activeElement.id==='keep-board');
 await page.evaluate(()=>{
   const persist=Storage.prototype.setItem;
   Storage.prototype.setItem=function(key,value){if(key==='crossmath.save.v1'&&window.failReplace)throw Error('scripted primary write failure');return persist.call(this,key,value);};
   window.failReplace=true;
 });
 await page.locator('#replace-board').tap();await page.locator('#replace-error').waitFor({state:'visible'});
 assert.deepEqual((await snapshot()).attempt,beforeReplace.attempt);
 await page.evaluate(()=>{window.failReplace=false;});
 await tap('#replace-board');await page.locator('#replace-dialog').waitFor({state:'hidden'});
 assert.ok(hasFreeKind((await snapshot()).attempt,'challenge'));
 if(p3){const active=(await snapshot()).attempt,cell=boards.find(board=>board.puzzleId===active.puzzleId).cells.find(c=>c.given===undefined);await tap('[data-token="t0"]');await tap(`[data-cell="${cell.id}"]`);}
 assert.notEqual((await snapshot()).attempt.id,free.id);
 await page.screenshot({path:out+'/u1-ru-confirm.png'});
 await tap('#home');await tap('#pause');
 assert.equal(await page.locator('#pause-title').innerText(),'Настройки');
 await page.selectOption('#language','en');await page.locator('#resume:enabled').waitFor();await tap('#resume');
 assert.equal((await snapshot()).attempt.userPaused,false);
 await page.reload();await ready();await openModes();await requestFree('relax');
 await page.waitForFunction(()=>document.activeElement.id==='keep-board');
 assert.equal(await page.locator('#replace-title').innerText(),'Start a new board?');
  assert.equal(await page.locator('#replace-description').innerText(),'Current moves will be lost');
  assert.equal(await page.locator('#keep-board').innerText(),'Keep');
  assert.equal(await page.locator('#replace-board').innerText(),'Replace');
 const challenge=(await snapshot()).attempt;
 await page.screenshot({path:out+'/u1-en-dialog.png'});
 if(p3){
  await page.keyboard.press('Escape');
  await page.waitForFunction(id=>!document.querySelector('#replace-dialog').open&&document.activeElement.id===id,freeFocus('relax'));
 }else{
  await page.locator('#keep-board').tap();
  await page.waitForFunction(()=>!document.querySelector('#replace-dialog').open&&document.activeElement.id==='free-open');
 }
 assert.deepEqual((await snapshot()).attempt,challenge);
 await page.screenshot({path:out+'/u1-en-cancel.png'});
 await requestFree('relax',!p3);await page.waitForFunction(()=>document.activeElement.id==='keep-board');
 await tap('#replace-board');await page.locator('#replace-dialog').waitFor({state:'hidden'});
 assert.ok(hasFreeKind((await snapshot()).attempt,'relax'));
 assert.deepEqual((await snapshot()).attempt.placements,{});
 await page.screenshot({path:out+'/u1-en-confirm.png'});
 checks.push('U1: Russian and English cold starts, safe default focus, Escape and Keep restore trigger and tokens, confirmed replacement, failed write and explicit retry');
 const hell=releaseBoards.find(board=>board.campaignPosition===147);
 const dense=await snapshot();
 dense.profile.campaignCursor=hell.campaignPosition-1;
 delete dense.campaignPlan;
 dense.meta.screen='play';dense.meta.activeSlot='campaign';delete dense.meta.inactive.campaign;dense.result=null;
 dense.attempt={...dense.attempt,id:'dense-v2-check',puzzleId:hell.puzzleId,contentVersion:hell.contentVersion,rulesetVersion:hell.rulesetVersion,mode:'campaign',placements:{},trayOrder:hell.tray.map((_,i)=>'t'+i),history:[],commandIds:[],boardRevision:0};
 delete dense.attempt.freeTierPolicy;delete dense.attempt.freeTierIndex;delete dense.attempt.freeTrack;delete dense.attempt.freeIndex;delete dense.attempt.freeAssignmentVersion;
 await page.evaluate(save=>localStorage.setItem('crossmath.save.v1',JSON.stringify(save)),dense);await page.reload();await ready();
 assert.equal((await snapshot()).attempt.id,dense.attempt.id);
 for(const [width,height] of [[320,480],[320,568],[390,844]]){
   await resizeViewport(width,height);
   const measures=await page.evaluate(()=>{
    const viewport=document.querySelector('.board-scroll');
    const cells=[...document.querySelectorAll('button[data-cell]')];
    const dimensions=cells.map(cell=>cell.getBoundingClientRect());
    return {pageWidth:document.documentElement.scrollWidth,boardWidth:viewport.scrollWidth,
     fits:viewport.scrollWidth<=viewport.clientWidth+1&&viewport.scrollHeight<=viewport.clientHeight+1,
     minTarget:Math.min(...dimensions.map(rect=>rect.width)),allTargetable:dimensions.every((rect,index)=>
      cells[index].contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)))};
   });
   assert.ok(measures.pageWidth<=width&&measures.fits&&measures.allTargetable,JSON.stringify(measures));
   assert.ok(measures.minTarget>=(width===320?18:48),JSON.stringify(measures));
   const tray=await page.locator('#tray').boundingBox();
   assert.ok(tray && tray.y+tray.height<=height);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight),height);
   assert.equal(await page.locator('#tray-nav').isVisible(),width===320);
   geometry.push({screen:'v2 Hell fixture',viewport:[width,height],...measures});
   await page.screenshot({path:out+`/hell-${width}x${height}.png`,fullPage:true});
 }
 await resizeViewport(320,568);
 await tap('#tray-next');
 const trayOffset=await page.locator('#tray').evaluate(e=>e.scrollTop);
 assert.ok(trayOffset>0);
 const chip=await page.locator('#tray').evaluate(e=>[...e.querySelectorAll('button')].find(chip=>{
   const port=e.getBoundingClientRect();
   const box=chip.getBoundingClientRect();
   return box.top>=port.top && box.bottom<=port.bottom;
 }).dataset.token);
 await tap(`[data-token="${chip}"]`);
 await page.locator('.board-scroll').evaluate(e=>e.scrollTo(e.scrollWidth,e.scrollHeight));
 assert.equal(await page.locator(`[data-token="${chip}"]`).getAttribute('aria-pressed'),'true');
 const destination=await page.locator('.board-scroll').evaluate(e=>[...e.querySelectorAll('button[data-cell]')].find(cell=>{
   const port=e.getBoundingClientRect();
   const box=cell.getBoundingClientRect();
   return box.left>=port.left && box.top>=port.top && box.right<=port.right && box.bottom<=port.bottom;
 }).dataset.cell);
 await tap(`[data-cell="${destination}"]`);
 assert.equal((await snapshot()).attempt.placements[destination],chip);
 assert.equal(await page.locator('#tray').evaluate(e=>e.scrollTop),trayOffset);
 checks.push('field 147: board scroll stays inside the play area, all 28 numbers on tall screen, tray paging + pan preserves token selection and order');
 assert.deepEqual(errors,[]);await writeFile(out+'/report.json',JSON.stringify({status:'PASS',source:process.env.GITHUB_SHA??'local',browser:browser.version(),day,checks,geometry,limits:'Headless browser; explicit long-progress fixtures; no Android/device/SDK claim'},null,2)+'\n');console.log(JSON.stringify({status:'PASS',checks,geometry},null,2));
}catch(error){await writeFile(out+'/failure.json',JSON.stringify({status:'FAIL',error:String(error),checks,errors},null,2)+'\n');throw error;}
finally{await browser?.close();await new Promise(done=>server.close(done));}
