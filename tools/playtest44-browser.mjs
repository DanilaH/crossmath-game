import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {serve, episode, tap} from './qa/rc30-harness.mjs';

const out='.test-output/playtest44';
await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const host=await serve(), browser=await chromium.launch();
try {
  const seed=createSave('pt44',new Date().toISOString(),'UTC','pt44');
  seed.settings.timerVisible=true;
  const {page,context}=await episode(browser,host.url,seed,{protocol:4,width:390,height:844,realPerformance:true});
  await page.evaluate(()=>{
    const changes={polls:0,writes:0,disabledWrites:0,structureWrites:0,colors:{},frames:[]};
    window.pt44=changes;
    const original=window.Capacitor.nativePromise;
    window.Capacitor.nativePromise=function(plugin,method,options){
      if(plugin==='CrossmathAds'&&method==='availability')changes.polls++;
      if(plugin==='GameStorage'&&method==='compareAndSet')changes.writes++;
      return original.call(this,plugin,method,options);
    };
    const board=document.querySelector('.play-area');
    new MutationObserver(records=>{
      changes.disabledWrites+=records.filter(r=>r.attributeName==='disabled'&&r.target.matches?.('[data-token],[data-cell]')).length;
      changes.structureWrites+=records.filter(r=>r.type==='childList').length;
    }).observe(board,{subtree:true,attributes:true,childList:true});
    const token=board.querySelector('[data-token]:not([hidden])');
    let last=performance.now();
    const sample=now=>{
      const color=getComputedStyle(token.firstElementChild).color;
      changes.colors[color]=(changes.colors[color]??0)+1;
      changes.frames.push(now-last);
      last=now;
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.screenshot({path:`${out}/play-start.png`});
  await page.waitForTimeout(63000);
  const unchanged=await page.evaluate(()=>window.pt44);
  assert.ok(unchanged.polls>=30,JSON.stringify(unchanged.polls));
  assert.ok(unchanged.writes>=5,JSON.stringify(unchanged.writes));
  assert.equal(unchanged.disabledWrites,0);
  assert.equal(unchanged.structureWrites,0);
  assert.equal(Object.keys(unchanged.colors).length,1);
  const target=await page.locator('[data-token]:not([hidden])').first().boundingBox();
  assert.ok(target);
  const client=await context.newCDPSession(page);
  const x=target.x+target.width/2,y=target.y+target.height/2;
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-30}]});
  await page.locator('.ghost:not([hidden])').waitFor();
  const ghost=()=>page.locator('.ghost').evaluate(e=>({hidden:e.hidden,style:e.getAttribute('style')}));
  const before=await ghost();
  await page.evaluate(()=>window.rc30.configure({offline:true}));
  await page.waitForTimeout(2500);
  assert.deepEqual(await ghost(),before);
  await client.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
  await page.locator('.ghost[hidden]').waitFor({state:'attached'});
  await page.screenshot({path:`${out}/play-end.png`});
  await context.close();

  const layouts=[];
  for(const [width,height] of [[320,480],[360,640],[390,844],[412,915]]){
    const profile=structuredClone(seed);
    profile.meta.screen='calendar';
    const {page,context}=await episode(browser,host.url,profile,{width,height,protocol:4});
    const hud=()=>page.locator('#screen-header').evaluate(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height,window.scrollY];
    });
    const first=await hud();
    const lower=await page.locator('#hub').evaluate(e=>{e.scrollTop=e.scrollHeight;return e.scrollTop;});
    assert.deepEqual(await hud(),first);
    for(const tab of ['modes','profile','home','calendar']){
      await tap(page,`#tab-${tab}`);
      const landed=await hud();
      assert.ok(landed.every((v,i)=>Math.abs(v-first[i])<=1),JSON.stringify({tab,width,first,landed}));
    }
    const restored=await page.locator('#hub').evaluate(e=>e.scrollTop);
    assert.ok(Math.abs(restored-lower)<=1,JSON.stringify({width,restored,lower}));
    await page.screenshot({path:`${out}/calendar-${width}x${height}.png`});
    layouts.push({width,height,hud:first,scrolled:lower,restored});
    await context.close();
  }
  const {frames,...counts}=unchanged;
  await writeFile(`${out}/report.json`,JSON.stringify({counts,frames:{count:frames.length,maxMs:Math.max(...frames)},layouts},null,2));
  console.log('PT44: unchanged polls/checkpoints, held touch across changed availability, four hub viewports PASS');
} finally {
  await browser.close();
  await host.close();
  await vite.close();
}
