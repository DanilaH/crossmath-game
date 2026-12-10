import assert from 'node:assert/strict';
import {episode,save,tap,ready} from './rc30-harness.mjs';

/** Black-box virtual monotonic clock; actual trusted gestures run with clock resumed. */
export async function verifyClock36(browser,url,seed){
 seed=structuredClone(seed);seed.settings.timerVisible=true;
 const {page,context}=await episode(browser,url,seed,{width:390,height:844,clockInstall:true});
 const trace=[];
 const seconds=()=>page.locator('#play-time').evaluate(e=>{const m=e.textContent.match(/(\d+):(\d\d)$/);return Number(m[1])*60+Number(m[2]);});
 // Date is read in the browser before the pause command reaches it over CDP.
 const pauseClock=async()=>page.clock.pauseAt(await page.evaluate(()=>Date.now())+125);
 const action=async work=>{await page.clock.resume();await work();await pauseClock();};
 const activeAnchor=async()=>{await page.clock.runFor(250);return seconds();};
 const instrument=()=>page.evaluate(()=>{
   window.clock36={polls:[],writes:0};const original=window.Capacitor.nativePromise;
   window.Capacitor.nativePromise=function(plugin,method,options){
    if(plugin==='CrossmathAds'&&method==='availability')window.clock36.polls.push(performance.now());
    if(plugin==='GameStorage'&&method==='compareAndSet'&&options.puts.some(p=>p.key==='crossmath.save.v1'))window.clock36.writes++;
    return original.call(this,plugin,method,options);
   };
  });
 try{
  await instrument();
  await pauseClock();const start=await activeAnchor();
  for(let i=1;i<=5;i++){await page.clock.runFor(1000);const value=await seconds();assert.equal(value,start+i);trace.push({event:'foreground',second:value});}
  const cadence=await page.evaluate(()=>window.clock36);assert.ok(cadence.polls.length>=2&&cadence.polls.length<=3,JSON.stringify(cadence));assert.equal(cadence.writes,0,'Visual ticks do not write saves');
  await action(async()=>{await page.evaluate(()=>window.rc30.background(false));await page.locator('#pause:not([disabled])').waitFor({state:'attached'});});
  const background=await seconds();await page.clock.runFor(4000);assert.equal(await seconds(),background);trace.push({event:'background',second:background});
  await action(()=>page.evaluate(()=>window.rc30.background(true)));const resumed=await activeAnchor();await page.clock.runFor(2000);assert.equal(await seconds(),resumed+2);
  await action(()=>tap(page,'#help'));const help=await seconds();await page.clock.runFor(3000);assert.equal(await seconds(),help);trace.push({event:'help',second:help});
  await action(()=>tap(page,'#close-help'));const closed=await activeAnchor();await page.clock.runFor(1000);assert.equal(await seconds(),closed+1);
  await action(()=>tap(page,'#pause'));const paused=await seconds();await page.clock.runFor(3000);assert.equal(await seconds(),paused);trace.push({event:'pause',second:paused});
  await action(()=>tap(page,'#resume'));await activeAnchor();
  // The original ~10s checkpoint still owns persistence; failed writes freeze time until retry.
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='crossmath.save.v1'){Storage.prototype.setItem=original;throw Error('Clock36 failed checkpoint');}return original.call(this,k,v);};});
  await page.clock.runFor(12000);await page.locator('#save-error:visible').waitFor();
  const failed=await seconds();await page.clock.runFor(3000);assert.equal(await seconds(),failed);trace.push({event:'failed-save',second:failed});
  await action(()=>tap(page,'#retry'));assert.equal(await seconds(),failed,'Retry neither rolls back nor doubles active time');
  const durable=(await save(page)).attempt.elapsedPlaying;assert.equal(Math.floor(durable),failed);
  await action(async()=>{await page.reload();await ready(page);});await instrument();const cold=await seconds();assert.ok(cold===failed||cold===failed+1);trace.push({event:'cold',second:cold});
  for(let i=0;i<3;i++){await action(()=>tap(page,'#home'));await action(()=>tap(page,'#continue-game'));}
  const nav=await activeAnchor();await page.evaluate(()=>{window.clock36.polls=[];window.clock36.writes=0;});await page.clock.runFor(4000);assert.equal(await seconds(),nav+4);const afterNavigation=await page.evaluate(()=>window.clock36);assert.ok(afterNavigation.polls.length>=2&&afterNavigation.polls.length<=3,JSON.stringify(afterNavigation));assert.equal(afterNavigation.writes,0);trace.push({event:'rapid-navigation',second:nav+4});
  return {kind:'fake-clock',trace,cadence,afterNavigation,durable,scope:'Playwright-controlled monotonic clock, trusted touch, injected one failed checkpoint; no physical clock/audio claim'};
 }finally{await context.close();}
}
