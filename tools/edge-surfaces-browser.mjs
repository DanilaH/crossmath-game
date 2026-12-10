import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {episode,ready,save,serve} from './qa/rc30-harness.mjs';

const out='.test-output/edge-surfaces';
const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
const web=await serve(process.env.EDGE_WEB??'dist'),browser=await chromium.launch();
const screens=['home','modes','calendar','profile','album','league','play','victory'];
const sizes=[[320,430,false],[320,480,true],[320,568,false],[360,640,true],
  [360,681,false],[360,731,true],[390,844,false],[412,915,true]];
const rows=[];
await mkdir(out,{recursive:true});
const current=page=>page.evaluate(()=>window.rc30.windowPaint.at(-1));
const stable=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const changed=(page,prior)=>page.waitForFunction(before=>window.rc30.windowPaint.length>before,prior);
const paintCount=page=>page.evaluate(()=>window.rc30.windowPaint.length);
const geometry=page=>page.evaluate(()=>({
  viewport:[innerWidth,innerHeight],document:[document.documentElement.scrollWidth,visualViewport.scale],
  nodes:['screen-header','board','tray','root-tabs','result'].map(id=>{
    const el=document.getElementById(id);
    const r=el.getBoundingClientRect();
    return [id,r.x,r.y,r.width,r.height];
  }),
}));
const hex=(value)=>'#'+value.match(/\d+/g).slice(0,3).map(c=>Number(c).toString(16).padStart(2,'0')).join('');
async function background(page, selector){
  return hex(await page.locator(selector).evaluate(el=>getComputedStyle(el).backgroundColor));
}
function channels(color){return color.slice(1).match(/../g).map(v=>parseInt(v,16));}
function distance(a,b){return Math.max(...channels(a).map((n,i)=>Math.abs(n-channels(b)[i])));}

try {
 for(const [i,[width,height,banner]] of sizes.entries())for(const theme of ['light','dark'])for(const language of ['ru','en']){
   const screen=screens[i], reduced=(i%2===0)===(theme==='light');
   const seed=structuredClone(fixtures[screen==='victory'?'trophy-result':'after-15']);
   seed.meta.screen=screen==='victory'?'play':screen;
   Object.assign(seed.settings,{language,theme,reducedMotion:reduced,sound:false,vibration:false});
   const id=[screen,width+'x'+height,banner?'reserved':'no-banner',theme,language].join('-');
   const {page,context}=await episode(browser,web.url,seed,{width,height,banner,protocol:4,
     config:{commerce:true,offline:!banner},now:seed.meta.effectiveDay+'T12:00:00Z'});
   try {
     await ready(page);
     await page.waitForFunction(h=>innerHeight===h,height-(banner?50:0));
     await page.waitForFunction(()=>window.rc30.windowPaint.length>0);
     await page.evaluate(async()=>document.fonts.ready);
     await stable(page);
     const before=await current(page), bounds=await geometry(page);
     assert.equal(before.dark,theme==='dark',id);
     assert.deepEqual(bounds.document,[width,1],id);
     for(const side of ['top','bottom','left','right']){
       assert.equal(before[side].length,33,id);
       assert.ok(before[side].every(c=>/^#[0-9a-f]{6}$/.test(c)),id+side);
     }
     if(await page.locator('#root-tabs').isVisible()) {
       const tabs=await background(page,'#root-tabs');
       assert.equal(before.bottom[16],tabs,id);
     }
     await page.screenshot({path:out+'/'+id+'.png'});
     if(screen==='home'){
       const saved=await save(page);
       const count=await paintCount(page);
       // Exercise top-layer order directly, including a sheet that terminates at the viewport.
       // These probes don't drive game actions or change persisted state.
       await page.evaluate(()=>{
         const later=document.createElement('dialog');
         later.id='bounded-edge-probe';
         const earlier=document.createElement('dialog');
         earlier.id='full-edge-probe';
         earlier.style.cssText='position:fixed;inset:auto 0 0;margin:0;max-width:none;width:100%;height:110px;border:0;border-radius:0;background:var(--play-panel)';
         document.body.append(earlier,later);
         later.textContent='Bounded overlay';
         earlier.textContent='Edge sheet';
         later.showModal();
         earlier.showModal();
       });
       await changed(page,count);
       const modal=await current(page);
       assert.equal(modal.bottom[16],await background(page,'#full-edge-probe'));
       assert.ok(distance(modal.top[16],before.top[16])>4);
       assert.deepEqual(await geometry(page),bounds);
       await page.screenshot({path:out+'/'+id+'-nested.png'});
       const nestedCount=await paintCount(page);
       await page.evaluate(()=>document.getElementById('full-edge-probe').close());
       await changed(page,nestedCount);
       const bounded=await current(page);
       assert.notEqual(bounded.bottom[16],modal.bottom[16]);
       const boundedCount=await paintCount(page);
       await page.evaluate(()=>document.getElementById('bounded-edge-probe').close());
       await changed(page,boundedCount);
       const restored=await current(page);
       assert.ok(restored.revision>modal.revision&&modal.revision>before.revision);
       assert.deepEqual({...restored,revision:0},{...before,revision:0});
       assert.deepEqual(await save(page),saved);
       assert.deepEqual(await geometry(page),bounds);
     }
     const typography=await page.evaluate(()=>{
       const controls=[...document.querySelectorAll('#screen-header button,#root-tabs button,#hub h1,.result-title')].filter(el=>el.checkVisibility());
       return controls.map(el=>({id:el.id,text:el.textContent.trim(),size:getComputedStyle(el).fontSize,width:el.getBoundingClientRect().width}));
     });
     assert.ok(typography.every(control=>parseFloat(control.size)>0&&control.width>0),id);
     rows.push({id,requested:[width,height],usable:bounds.viewport,reduced,paint:before,typography,status:'PASS'});
   }catch(error){
     await page.screenshot({path:out+'/'+id+'-failure.png'});
     rows.push({id,status:'FAIL',error:String(error)});
   }finally{await context.close();}
 }
 await writeFile(out+'/report.json',JSON.stringify({scope:'Chromium; simulated bridge/banner, actual game CSS and DOM',rows},null,2)+'\n');
 assert.equal(rows.filter(r=>r.status==='FAIL').length,0,JSON.stringify(rows.filter(r=>r.status==='FAIL')));
 console.log('Edge surfaces PASS · '+rows.length+' viewport / theme / language combinations');
}finally{await browser.close();await web.close();}
