import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {ready,save,serve,tap} from './qa/rc30-harness.mjs';

const day='2026-12-06',now=day+'T12:00:00.000Z';
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
let seed;
try {
  const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
  const {routes}=await vite.ssrLoadModule('/src/content/catalog.ts');
  seed=createSave('daily-browser',now,'UTC','campaign');
  seed.profile.solvedIds=routes.campaignSequence.slice(0,6);
  seed.meta.screen='calendar';
} finally { await vite.close(); }

const web=await serve(),browser=await chromium.launch();
const snapshots=[];
try {
  for(const [width,height,blockWorker] of [[320,480,false],[360,640,true]]){
    const profile=structuredClone(seed);
    profile.profile.id+='-'+width;
    profile.profile.timeZone=blockWorker?'Asia/Yekaterinburg':'UTC';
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
      if(blockWorker&&url.includes('generatedDailyWorker')){
        blocked++;
        return route.abort();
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
    if(blockWorker)assert(blocked>0);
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
    assert(await face.evaluate(node=>{
      const range=document.createRange(),outer=node.getBoundingClientRect();
      range.selectNodeContents(node);
      const inner=range.getBoundingClientRect();
      return inner.left>=outer.left&&inner.right<=outer.right;
    }));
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
  assert.deepEqual(snapshots[0],snapshots[1]);
  console.log('Daily browser PASS · worker and same-algorithm fallback, 320×480/360×640, 3-digit placement, cold restore and help');
} finally {await browser.close();web.close();}
