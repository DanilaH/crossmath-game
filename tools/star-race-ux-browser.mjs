import {chromium} from 'playwright';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const out='.test-output/star-race-ux',evidence=out+'/evidence';
await mkdir(evidence,{recursive:true});
const browser=await chromium.launch({headless:true});
const report={status:'RUNNING',geometry:[],cases:[],portable:false,errors:[]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const snap=page=>page.evaluate(()=>window.__raceUxLab.snapshot());
const scenario=(page,name)=>page.evaluate(name=>window.__raceUxLab.scenario(name),name);
const shot=(page,name)=>page.screenshot({path:evidence+'/'+name+'.png'});
const settle=page=>page.waitForTimeout(450);
const metrics=page=>page.evaluate(()=>{const b=document.getElementById('board'),r=b.getBoundingClientRect(),s=document.getElementById('race-strip'),a=document.querySelector('.play-area'),t=document.querySelector('.tools'),rect=e=>{const v=e.getBoundingClientRect();return {x:v.x,y:v.y,w:v.width,h:v.height,bottom:v.bottom}};return {board:rect(b),face:Number.parseFloat(getComputedStyle(b).getPropertyValue('--step')),hit:Number.parseFloat(getComputedStyle(b).getPropertyValue('--hit')),strip:rect(s),area:rect(a),tools:rect(t),height:innerHeight,body:document.body.scrollHeight};});
async function openLab(width,height,record=false){
 const context=await browser.newContext({viewport:{width,height},deviceScaleFactor:1,hasTouch:true,isMobile:true,...(record?{recordVideo:{dir:evidence,size:{width,height}}}:{})});
 const page=await context.newPage();page.on('pageerror',e=>report.errors.push(e.message));await page.goto('http://127.0.0.1:4178/star-race-ux.html');
 await page.waitForFunction(()=>window.__raceUxLab?.version==='UX3');
 return {page,context};
}
async function join(page,record=false){
 await page.locator('#race-home').tap();
 if(record)await shot(page,'admission');
 await page.locator('#race-join').tap();
 await page.waitForSelector('.race-match-slot.revealed');
 if(record)await shot(page,'matching-one');
 await page.waitForSelector('.race-match-slot[data-slot="2"].revealed');
 if(record)await shot(page,'matching-ready');
 await page.waitForFunction(()=>window.__raceUxLab.snapshot().race!==null&&window.__raceUxLab.snapshot().scene==='play'&&!window.__raceUxLab.snapshot().open);
 await settle(page);
}
async function tapMove(page,token,cell){
 await page.locator('#tray [data-token="'+token+'"]').tap();await page.locator('#board [data-cell="'+cell+'"]').tap();
 await page.waitForFunction(({cell,token})=>window.__raceUxLab.snapshot().attempt.placements[cell]===token,{cell,token});
}
try{
 for(const [width,height] of [[320,480],[360,640],[390,844]]){
  const {page,context}=await openLab(width,height,width===390);
  await shot(page,width+'-home');
  await page.locator('#continue-game').tap();await settle(page);
  await scenario(page,'baseline');await settle(page);const baseline=await metrics(page);await shot(page,width+'-baseline');await scenario(page,'baseline');await settle(page);
  await page.locator('#home').tap();await join(page,width===390);
  const start=await snap(page);assert.equal(start.wallet,186);assert.equal(start.freeUsed,true);
  const hud=await metrics(page);await shot(page,width+'-race');
  for(const id of ['play-goals','race-strip']){const rect=await page.locator('#'+id).boundingBox();assert(rect&&rect.height>=44&&rect.width>=44,'meta touch target '+id);}
  assert.equal(await page.locator('.tools button').count(),4);
  assert.equal(await page.locator('#race-tracks').count(),0);
  await page.locator('#play-goals').tap();assert.equal(await page.locator('.meta-goal-detail').count(),3);await page.locator('#race-close').tap();
  await page.locator('#race-strip').tap();assert.equal(await page.locator('.race-detail-row').count(),3);await shot(page,width+'-detail');await page.locator('#race-continue').tap();
  await tapMove(page,'t1',4);await settle(page);
  const first=await snap(page);assert.equal(first.race.scores[0],1,'single original unknown');
  await page.locator('#undo').tap();await page.waitForFunction(()=>window.__raceUxLab.snapshot().attempt.placements[4]===undefined);
  await tapMove(page,'t1',4);await settle(page);assert.equal((await snap(page)).race.scores[0],1,'undo redo must not earn again');
  await scenario(page,'dense');await settle(page);const dense=await metrics(page);await shot(page,width+'-dense');
  await scenario(page,'baseline');await settle(page);const denseBaseline=await metrics(page);await shot(page,width+'-dense-control');
  await scenario(page,'baseline');await scenario(page,'dark');await settle(page);await shot(page,width+'-dense-dark');
  await scenario(page,'en');await settle(page);await shot(page,width+'-dense-en');
  await scenario(page,'en');await scenario(page,'dark');await scenario(page,'dense');await settle(page);
  await scenario(page,'nearWin');await scenario(page,'one'); // actual place, may not complete eq yet
  await scenario(page,'solve');await page.waitForFunction(()=>window.__raceUxLab.snapshot().race?.outcome?.place===1);
  await page.waitForFunction(()=>window.__raceUxLab.snapshot().showResult===true);
  await scenario(page,'collision');await settle(page);await shot(page,width+'-collision');
  assert((await page.locator('#result-subtitle').textContent()).includes('Гонка выиграна'),'terminal race should be visible in result hero');
  const rare=await page.locator('#result-awards-open').boundingBox();assert(rare&&await page.locator('#result-awards-open').evaluate(e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===e;}),'race result directly accessible before auto-scroll');
  const next=await page.locator('#next').boundingBox();
  assert(next&&next.y>=0&&next.y+next.height<=height-49,'Next must fit above simulated banner');
  assert.equal(await page.locator('#next').evaluate(e=>{const r=e.getBoundingClientRect();return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')===e;}),true,'Next not intercepted');
  await page.locator('#next').tap();await settle(page);assert.equal((await snap(page)).showResult,false);
  await scenario(page,'nearLoss');await page.waitForFunction(()=>window.__raceUxLab.snapshot().race?.outcome?.place>1);
  const lost=await snap(page);assert.equal(lost.showResult,false);assert.equal(lost.attempt.status,'playing');await shot(page,width+'-loss');
  await page.locator('#home').tap();await page.locator('#continue-game').tap();assert.equal((await snap(page)).attempt.id,lost.attempt.id);
  report.geometry.push({width,height,baseline,hud,dense,denseBaseline,deltaDenseFace:Math.round((dense.face-denseBaseline.face)*100)/100,next});
  report.cases.push(width+': free entry, actual move, undo/no farming, near win, loss mid-board, collision/Next, return');
  await context.close();
 }
 // First entry cancel, paid rematch, simulated time outside app, pause, reduced motion.
 const {page,context}=await openLab(360,640);
 await page.locator('#race-home').tap();await page.locator('#race-join').tap();await page.locator('#race-cancel').tap();await page.waitForFunction(()=>!window.__raceUxLab.snapshot().open);
 assert.equal((await snap(page)).freeUsed,false);assert.equal((await snap(page)).wallet,186);
 await join(page);await scenario(page,'nearLoss');await page.waitForFunction(()=>window.__raceUxLab.snapshot().race?.outcome);
 const paidBefore=(await snap(page)).wallet;await page.locator('#race-strip').tap();await page.locator('#race-rematch').tap();await page.locator('#race-join').tap();
 const old=(await snap(page)).race.id;await page.waitForFunction(id=>window.__raceUxLab.snapshot().race?.id!==id,old).catch(async()=>{throw Error('rematch timeout')});
 assert.equal((await snap(page)).wallet,paidBefore-20);
 await scenario(page,'ad');const pauseBefore=await snap(page);await page.waitForTimeout(700);await page.locator('#race-close').tap();
 assert.equal((await snap(page)).race.id,pauseBefore.race.id);
 await page.locator('#home').tap();await scenario(page,'away');const away=await snap(page);assert(away.race.outcome,'wall clock catchup terminal');
 const wallet=away.wallet;await scenario(page,'away');assert.equal((await snap(page)).wallet,wallet,'no repeat settlement');
 await page.locator('#continue-game').tap();assert.equal((await snap(page)).attempt.id,away.attempt.id);
 await scenario(page,'reduced');await shot(page,'reduced-return');
 report.cases.push('cancel/free flag, paid rematch, simulated ad pause, wall clock catchup, no duplicate reward, reduced motion');
 await context.close();
 // Separate short actual-motion recording with deterministic test schedule and real accepted touch moves.
 const demo=await openLab(390,844,true);const dp=demo.page;
 await dp.locator('#continue-game').tap();await scenario(dp,'leadDemo');await dp.waitForTimeout(160);
 const stable=await metrics(dp);
 await tapMove(dp,'t1',4);await dp.waitForFunction(()=>window.__raceUxLab.snapshot().notice.includes('Вы первый'));await shot(dp,'event-first');
 await dp.waitForFunction(()=>window.__raceUxLab.snapshot().notice.includes('Вас обогнали'));await shot(dp,'event-overtaken');
 await tapMove(dp,'t0',0);await tapMove(dp,'t2',1);
 await dp.waitForFunction(()=>window.__raceUxLab.snapshot().notice.includes('Снова первый'));await shot(dp,'event-regain');
 const after=await metrics(dp);assert(Math.abs(after.board.y-stable.board.y)<1&&Math.abs(after.face-stable.face)<.01,'no layout movement from notifications');
 await dp.waitForTimeout(1450);
 await dp.locator('#race-strip').tap();await shot(dp,'event-details');await dp.waitForTimeout(1000);await dp.locator('#race-continue').tap();
 await scenario(dp,'nearWin');await dp.waitForTimeout(250);await tapMove(dp,'t3',3);
 await dp.waitForFunction(()=>window.__raceUxLab.snapshot().race?.outcome?.place===1);await dp.waitForTimeout(1200);await shot(dp,'event-finish');
 const video=dp.video();await demo.context.close();if(video)await video.saveAs(evidence+'/ux3-feel.webm');
 report.cases.push('UX3 real accepted touches: own stars, first lead, overtaken, regained, terminal, fixed layout, independent dialogs');
 // Portable file is a convenience artifact, verify no dev server needed.
 const portable=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
 portable.on('pageerror',e=>report.errors.push(e.message));
 await portable.goto('file://'+resolve(out+'/Star-Race-UX2.html'));
 await portable.waitForFunction(()=>window.__raceUxLab?.version==='UX3');
 await portable.locator('#continue-game').tap();assert(await portable.locator('#board').isVisible());await portable.close();report.portable=true;
 assert.deepEqual(report.errors,[]);report.status='PASS';
}catch(e){report.status='FAIL';report.error=String(e);throw e;}finally{await browser.close();await writeFile(out+'/report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
