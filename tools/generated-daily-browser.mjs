import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {ready,save,serve,tap} from './qa/rc30-harness.mjs';

const day='2026-12-06',now=day+'T12:00:00.000Z';
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
let seed,june,rollover;
try {
  const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
  const {getPuzzle,routes,dailyVersion}=await vite.ssrLoadModule('/src/content/catalog.ts');
  const {calendarPuzzle}=await vite.ssrLoadModule('/src/meta/calendar.ts');
  const {createAttempt}=await vite.ssrLoadModule('/src/core/engine.ts');
  const {reveal,materializeHelp}=await vite.ssrLoadModule('/src/help/reveal.ts');
  seed=createSave('daily-browser',now,'UTC','campaign');
  seed.profile.solvedIds=routes.campaignSequence.slice(0,6);
  seed.meta.screen='calendar';
  const beforeCutover='2026-12-01T23:59:57.000Z';
  rollover=createSave('daily-rollover',beforeCutover,'UTC','rollover-board');
  rollover.profile.solvedIds=routes.campaignSequence.slice(0,6);
  rollover.attempt=createAttempt(getPuzzle('cm-own-01-013'),'rollover-board');

  const current='2026-12-02T12:00:00.000Z',last='2026-06-30';
  const profile=createSave('archive-browser',current,'UTC','campaign');
  profile.profile.solvedIds=seed.profile.solvedIds;
  profile.meta.screen='calendar';
  profile.meta.completedDates=Array.from({length:29},(_,i)=>'2026-06-'+String(i+1).padStart(2,'0'));
  const puzzle=getPuzzle(calendarPuzzle(last)),attempt=createAttempt(puzzle,'june-last','daily');
  const cells=puzzle.cells.filter(cell=>cell.given===undefined);
  for(const cell of cells.slice(0,-1)){
    const plan=reveal(puzzle,attempt,cell.id);
    Object.assign(attempt,materializeHelp(puzzle,attempt,plan));
  }
  attempt.dayKey=last;
  profile.meta.inactive['daily:'+last]={attempt,result:null};
  profile.meta.assignments[last]={puzzleId:puzzle.puzzleId,calendarVersion:dailyVersion};
  june={profile,current,last,cell:cells.at(-1).id,token:attempt.trayOrder.find(id=>!Object.values(attempt.placements).includes(id))};
} finally { await vite.close(); }

const web=await serve(process.env.GENERATED_DAILY_WEB??'dist'),browser=await chromium.launch();
const snapshots=[];
try {
  for(const [width,height,workerMode] of [[320,480,'normal'],[360,640,'error'],[390,844,'silent']]){
    const profile=structuredClone(seed);
    profile.profile.id+='-'+width;
    profile.profile.timeZone=workerMode==='error'?'Asia/Yekaterinburg':'UTC';
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,locale:'ru-RU',timezoneId:profile.profile.timeZone});
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    const errors=[],workers=[];
    let blocked=0;
    page.on('pageerror',error=>errors.push(String(error)));
    page.on('worker',worker=>workers.push(worker.url()));
    await context.route('**/*',route=>{
      const url=route.request().url();
      if(!url.startsWith(web.url))return route.abort();
      if(url.includes('generatedDailyWorker')&&workerMode!=='normal'){
        blocked++;
        if(workerMode==='error')return route.abort();
        return route.fulfill({contentType:'text/javascript',body:'self.onmessage=()=>{};'});
      }
      return route.continue();
    });
    await page.clock.setFixedTime(new Date(now));
    await page.addInitScript(initial=>{
      if(!localStorage.getItem('crossmath.save.v1'))localStorage.setItem('crossmath.save.v1',JSON.stringify(initial));
    },profile);
    await page.goto(web.url);
    await ready(page);
    const assignment=(await save(page)).meta.assignments[day];
    assert.match(assignment.puzzleId,/^cm-daily-v1-2026-12-06-/);
    assert.equal(assignment.recipe.values.filter(v=>v>120).length,1);
    if(workerMode!=='normal')assert(blocked>0);
    else assert(workers.some(url=>url.includes('generatedDailyWorker')));
    await tap(page,'#daily-play');
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.mode==='daily');
    const before=await save(page);
    const tiles=await page.locator('#tray [data-token]').allTextContents();
    const cell=assignment.recipe.values.findIndex(v=>v>120);
    const value=assignment.recipe.values[cell];
    await tap(page,'[data-token="t'+tiles.indexOf(String(value))+'"]');
    await tap(page,'[data-cell="'+cell+'"]');
    await page.waitForFunction(({cell})=>Boolean(JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements[cell]),{cell});
    const face=page.locator('[data-cell="'+cell+'"] .tile');
    await page.evaluate(()=>document.fonts.ready);
    assert.equal(await face.textContent(),String(value));
    const contentBounds = await face.evaluate(node=>{
      const range=document.createRange(),outer=node.getBoundingClientRect();
      range.selectNodeContents(node);
      const inner=range.getBoundingClientRect(),style=getComputedStyle(node);
      return {digits:node.textContent,font:style.fontFamily,size:style.fontSize,
        outerWidth:outer.width,innerWidth:inner.width,leftGutter:inner.left-outer.left,rightGutter:outer.right-inner.right};
    });
    console.log(JSON.stringify({width,height,workerMode,...contentBounds}));
    assert(contentBounds.innerWidth>0&&contentBounds.leftGutter>=0&&contentBounds.rightGutter>=0);
    const attempt=(await save(page)).attempt;
    assert.equal(attempt.lives,before.attempt.lives);
    await page.reload();
    await ready(page);
    assert.deepEqual((await save(page)).attempt,attempt);
    assert.deepEqual((await save(page)).meta.assignments[day],assignment);
    await tap(page,'#help');
    await page.locator('#apply-help:enabled').waitFor();
    assert.deepEqual(errors,[]);
    snapshots.push({assignment,tiles});
    await context.close();
  }
  for(const snapshot of snapshots.slice(1))assert.deepEqual(snapshots[0],snapshot);
  console.log('Daily browser PASS · normal, failed and silent Worker give the same field, 3-digit placement, cold restore and help');
  const midnight=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:'UTC'});
  try{
    await midnight.route('**/*generatedDailyWorker*',route=>route.fulfill({contentType:'text/javascript',body:'self.onmessage=()=>{};'}));
    await midnight.addInitScript(initial=>{
      if(!localStorage.getItem('crossmath.save.v1'))localStorage.setItem('crossmath.save.v1',JSON.stringify(initial));
    },rollover);
    const page=await midnight.newPage();
    await page.clock.setFixedTime(new Date('2026-12-01T23:59:57.000Z'));
    await page.goto(web.url);await ready(page);
    await tap(page,'#tray [data-token="t0"]');
    await tap(page,'#board [data-cell="0"]');
    const confirmed=(await save(page)).attempt;
    assert.equal(confirmed.boardRevision,1);
    await page.clock.setFixedTime(new Date('2026-12-02T00:00:04.000Z'));
    await page.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).meta.assignments['2026-12-02']?.recipe);
    const changed=await save(page);
    assert.equal(changed.meta.assignments['2026-12-02'].puzzleId,'cm-daily-v1-2026-12-02-9f0b0768');
    assert.deepEqual(changed.attempt,confirmed);
    await page.reload();await ready(page);
    const reopened=await save(page);
    assert.deepEqual(reopened.attempt,confirmed);
    assert.deepEqual(reopened.meta.assignments['2026-12-02'],changed.meta.assignments['2026-12-02']);
    console.log('Daily midnight PASS · silent Worker, confirmed campaign move and durable new assignment');
  }finally{await midnight.close();}
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,timezoneId:'UTC'});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  await page.clock.setFixedTime(new Date(june.current));
  await page.addInitScript(initial=>{
    if(!localStorage.getItem('crossmath.save.v1'))localStorage.setItem('crossmath.save.v1',JSON.stringify(initial));
  },june.profile);
  await page.goto(web.url);
  await ready(page);
  for(const month of ['11','10','09','08','07','06']){
    await tap(page,'#calendar-prev-month');
    await page.locator('#month-trophy[data-month="2026-'+month+'"]').waitFor();
  }
  assert(await page.locator('#calendar-prev-month').isDisabled());
  assert(await page.locator('#month-day-2026-06-01').isEnabled());
  assert.equal(await page.locator('#month-trophy').getAttribute('data-status'),'available');
  await tap(page,'#month-day-'+june.last);
  await tap(page,'#daily-play');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id==='june-last');
  await tap(page,'[data-token="'+june.token+'"]');
  await tap(page,'[data-cell="'+june.cell+'"]');
  await page.locator('#result[data-stage=settled]').waitFor();
  assert.equal((await save(page)).result.dailyTrophyMonth,'2026-06');
  await tap(page,'#next');
  await page.locator('#month-trophy[data-month="2026-06"][data-status="earned"]').waitFor();
  await page.reload();
  await ready(page);
  await page.locator('#month-trophy[data-month="2026-06"][data-status="earned"]').waitFor();
  await context.close();
  console.log('Daily archive browser PASS · December to June, oldest month boundary, final June win and persistent trophy');
} finally {await browser.close();web.close();}
