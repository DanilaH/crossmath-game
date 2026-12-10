import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {serve,episode,save} from './qa/rc30-harness.mjs';
import {pickupGeometry,fingerForTarget} from './qa/touch34.mjs';

const out='.test-output/playtest45';
await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {createAttempt}=await vite.ssrLoadModule('/src/core/engine.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const baseline=process.env.PT45_BASELINE;
const host=await serve(baseline??'dist'), browser=await chromium.launch();
const rows=[];
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
try {
 for(const [width,height] of [[320,480],[360,640],[390,844],[412,915]])for(const banner of [false,true]){
  const seed=createSave('pt45',new Date().toISOString(),'UTC','pt45');
  seed.attempt=createAttempt(getPuzzle('cm-own-02-220'),'pt45-board');
  const {page,context}=await episode(browser,host.url,seed,{width,height,banner,protocol:4});
  await page.waitForFunction(expected=>innerHeight===expected,height-(banner?50:0));
  await frame(page);
  const token=page.locator('#tray [data-token]:not([hidden])').first();
  const tokenId=await token.getAttribute('data-token');
  const rect=await token.boundingBox();
  assert.ok(rect);
  const start={x:rect.x+rect.width/2,y:rect.y+rect.height/2},geo=await pickupGeometry(page,start,!!baseline);
  const shot=width===390&&!banner;
  if(shot)await page.evaluate(()=>{
   const dot=document.createElement('span');
   Object.assign(dot.style,{position:'fixed',width:'16px',height:'16px',border:'2px solid #d12746',background:'#ffffff99',borderRadius:'50%',pointerEvents:'none',zIndex:1000,translate:'-50% -50%'});
   dot.hidden=true;document.body.append(dot);
   for(const type of ['pointerdown','pointermove','pointerup','pointercancel'])document.addEventListener(type,event=>{
    Object.assign(dot.style,{left:event.clientX+'px',top:event.clientY+'px'});dot.hidden=type==='pointerup'||type==='pointercancel';
   });
  });
  const client=await context.newCDPSession(page);
  const gesture=(type,point)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
  const read=()=>page.locator('#ghost').evaluate(e=>{const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2,size:r.width,hidden:e.hidden,target:document.querySelector('#board .hover')?.dataset.cell};});
  const near=(a,b)=>assert.ok(Math.abs(a-b)<1.25,`${a} ≠ ${b}`);
  const previous=await save(page);
  await gesture('touchStart',start);await frame(page);
  const initial=await read();
  if(!baseline){assert.equal(initial.hidden,false);near(initial.y,geo.origin.y);near(initial.x,geo.origin.x);near(initial.size,geo.size);}
  if(shot)await page.screenshot({path:`${out}/${baseline?'before':'after'}-00.png`});
  const steps=[];
  for(const [index,delta] of [-20,-60,-100,-60,-20].entries()){
   await gesture('touchMove',{x:start.x,y:start.y+delta});await frame(page);
   const current=await read();steps.push({delta,...current});
   if(!baseline){near(current.x,geo.origin.x);near(current.y,Math.max(geo.top+geo.size/2,geo.origin.y+delta*geo.gain));}
   if(shot)await page.screenshot({path:`${out}/${baseline?'before':'after'}-0${index+1}.png`});
  }
  await gesture('touchCancel');await frame(page);
  assert.deepEqual((await save(page)).attempt.placements,previous.attempt.placements);
  if(!baseline){
   await gesture('touchStart',start);await gesture('touchEnd');await frame(page);
   assert.deepEqual((await save(page)).attempt.placements,previous.attempt.placements);
   assert.equal(await token.getAttribute('aria-pressed'),'true');
   const r=await token.boundingBox();assert.ok(r);
   const pickupStart={x:r.x+r.width/2,y:r.y+r.height/2};
   const currentGeo=await pickupGeometry(page,pickupStart,!!baseline);
   const targets=await page.locator('#board [data-cell]:enabled').evaluateAll(nodes=>nodes.filter(e=>e.tagName==='BUTTON').map(e=>{const r=e.getBoundingClientRect();return {id:e.dataset.cell,x:r.x+r.width/2,y:r.y+r.height/2,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};}));
   const visible=targets.filter(t=>t.hit&&t.x>=currentGeo.left+currentGeo.size/2-1&&t.x<=currentGeo.right-currentGeo.size/2+1&&t.y>=currentGeo.top+currentGeo.size/2-1&&t.y<=currentGeo.bottom-currentGeo.size/2+1);
   const target=visible.sort((a,b)=>a.y-b.y)[0];
   assert.ok(target);
   const aim=fingerForTarget(target,pickupStart,currentGeo);
   await gesture('touchStart',pickupStart);await gesture('touchMove',aim);
   await page.waitForFunction(id=>document.querySelector('#board .hover')?.dataset.cell===id,target.id);
   assert.equal((await read()).target,target.id);
   await gesture('touchEnd');await page.waitForFunction(revision=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.boardRevision===revision,previous.attempt.boardRevision+1);
   assert.equal((await save(page)).attempt.placements[target.id],tokenId);
  }
  rows.push({width,height,banner,geo,initial,steps});
  await context.close();
 }
 await writeFile(`${out}/${baseline?'before':'after'}.json`,JSON.stringify(rows,null,2));
 console.log('PT45 gesture trace · '+rows.length+' viewport/banner combinations');
}finally{await browser.close();await host.close();await vite.close();}
