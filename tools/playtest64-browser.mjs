import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,save,serve,tap} from './qa/rc30-harness.mjs';
import {pickupGeometry,fingerForGhost} from './qa/touch34.mjs';

const out='.test-output/playtest64', now='2026-12-06T12:00:00Z';
await mkdir(out,{recursive:true});
const host=await serve(process.env.PT64_WEB??'dist');
const browser=await chromium.launch();
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false,watch:null}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {createAttempt}=await vite.ssrLoadModule('/src/core/engine.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const rows=[];
function seed(name,coins=60,credits=0){
 const s=createSave('pt64-'+name,now,'UTC','initial');
 s.attempt=createAttempt(getPuzzle('cm-own-02-220'),'pt64-'+name+'-board');
 Object.assign(s.profile,{coins,hintCredits:credits});
 Object.assign(s.settings,{language:'ru',sound:false,vibration:false});
 return s;
}
const options={width:390,height:844,protocol:4,now,config:{commerce:true}};
try{
 for(const [name,coins,credits] of [['coins',60,0],['poor',59,0],['credit',60,1]]){
  const {page,context}=await episode(browser,host.url,seed(name,coins,credits),options);
  try{
   await page.evaluate(()=>{
    const WorkerBase=window.Worker;
    window.pt64Held=0;window.pt64Release=undefined;
    window.Worker=class extends WorkerBase{
     constructor(url,opts){super(url,opts);this.hold=String(url).includes('hintProofWorker');}
     postMessage(...args){if(this.hold){window.pt64Held++;window.pt64Release=()=>super.postMessage(...args);return;}return super.postMessage(...args);}
    };
   });
   const before=await save(page);
   await tap(page,'#help');
   await page.waitForFunction(()=>window.pt64Held===1);
   const primary=page.locator('#apply-help');
   const price=page.locator('#help-price');
   assert.match(await primary.getAttribute('aria-label'),credits?/Поставить число.*1 кредит/:/Поставить число.*60 монет/);
   assert.equal(await price.locator('[data-amount]').textContent(),credits?'1':'60');
   assert.equal(await price.locator(credits?'img.icon-hint':'img.icon-coin').count(),1);
   if(name==='poor'){
    assert.equal(await primary.isDisabled(),true);
    assert.equal(await page.getByText('Не хватает 1 монеты',{exact:true}).isVisible(),true);
    await page.screenshot({path:out+'/'+name+'.png'});
    await tap(page,'#close-help');
    const after=await save(page);
    assert.deepEqual(after.attempt.placements,before.attempt.placements);
    assert.equal(after.profile.coins,59);
    assert.deepEqual(after.helpReceipts,before.helpReceipts);
    rows.push({name,disabled:true,balance:59});
   }else{
    await page.waitForFunction(()=>!document.querySelector('#apply-help').disabled);
    assert.equal(await primary.getAttribute('data-help-kind'),'reveal');
    await page.screenshot({path:out+'/'+name+'.png'});
    if(name==='coins'){
     const rect=await primary.boundingBox(),client=await context.newCDPSession(page);
     const pt={x:Math.round(rect.x+rect.width/2),y:Math.round(rect.y+rect.height/2)};
     await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pt]});
     await page.evaluate(()=>window.pt64Release());
     await page.waitForTimeout(700);
     assert.equal(await primary.getAttribute('data-help-kind'),'reveal');
     assert.deepEqual(await primary.boundingBox(),rect);
     await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }else await tap(page,'#apply-help');
    await page.locator('#help-dialog:not([open])').waitFor({state:'attached'});
    await page.waitForFunction(rev=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.boardRevision===rev,before.attempt.boardRevision+1);
    const after=await save(page);
    assert.equal(Object.keys(after.attempt.placements).length,Object.keys(before.attempt.placements).length+1);
    assert.equal(after.attempt.hintsUsed,before.attempt.hintsUsed+1);
    assert.equal(after.profile.coins,credits?coins:coins-60);
    assert.equal(after.profile.hintCredits,0);
    assert.deepEqual(Object.values(after.helpReceipts),[{outcome:'applied',kind:'reveal',costCoins:credits?0:60,costCredits:credits}]);
    await page.reload();
    await page.locator('html[data-state=ready]').waitFor();
    const reopened=await save(page);
    assert.deepEqual(reopened.helpReceipts,after.helpReceipts);
    assert.deepEqual(reopened.attempt.placements,after.attempt.placements);
    assert.equal(reopened.profile.coins,after.profile.coins);
    rows.push({name,proofPending:true,receipt:Object.values(after.helpReceipts)[0],reopened:true});
   }
  }finally{await context.close();}
 }
 for(const sign of [1,-1]){
  const name=sign===1?'left-to-right':'right-to-left';
  const {page,context}=await episode(browser,host.url,seed(name),options);
  try{
   const tokens=await page.locator('#tray [data-token]:not([hidden])').evaluateAll(nodes=>nodes.map(n=>{
    const r=n.getBoundingClientRect();
    return {id:n.dataset.token,x:r.x+r.width/2,y:r.y+r.height/2};
   }).filter(t=>document.elementFromPoint(t.x,t.y)?.closest('[data-token]')?.dataset.token===t.id));
   tokens.sort((a,b)=>sign*(a.x-b.x));
   assert.ok(tokens.length>1);
   const {id,x,y}=tokens[0], start={x,y}, g=await pickupGeometry(page,start);
   const targets=await page.locator('#board button[data-cell]').evaluateAll(nodes=>nodes.map(n=>{
    const r=n.getBoundingClientRect();return {id:n.dataset.cell,x:r.x+r.width/2,y:r.y+r.height/2};
   }));
   const reach=targets.filter(t=>t.x>=g.left+g.size/2-1&&t.x<=g.right-g.size/2+1&&t.y>=g.top+g.size/2-1&&t.y<=g.bottom-g.size/2+1&&sign*(t.x-g.origin.x)>0);
   reach.sort((a,b)=>sign*(b.x-a.x));
   const far=reach[0],near=reach.at(-1);
   assert.ok(far&&near&&Math.abs(far.x-g.origin.x)>2*g.pitch,{name,g,reach});
   const client=await context.newCDPSession(page);
   const touch=(type,p)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:p?[p]:[]});
   const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   const ghost=()=>page.locator('#ghost').evaluate(n=>{const r=n.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
   await touch('touchStart',start);await frame();
   const small=sign*g.pitch/2;
   await touch('touchMove',{x:start.x+small,y:start.y-12});await frame();
   assert.ok(Math.abs((await ghost()).x-g.origin.x-small)<1.5,'half-cell 1:1');
   await touch('touchMove',await fingerForGhost(page,near,start));await frame();
   assert.equal(await page.locator('.cell.hover').getAttribute('data-cell'),near.id);
   await touch('touchCancel');
   await touch('touchStart',start);await frame();
   const aim=await fingerForGhost(page,far,start);
   assert.ok(Math.abs(aim.x-start.x)<Math.abs(far.x-g.origin.x),'far target travel reduced');
   await touch('touchMove',aim);await frame();
   assert.equal(await page.locator('.cell.hover').getAttribute('data-cell'),far.id);
   const stop=await ghost();
   await page.waitForTimeout(150);
   assert.deepEqual(await ghost(),stop,'no drift without pointer motion');
   await page.screenshot({path:out+'/'+name+'.png'});
   await touch('touchEnd');
   await page.waitForFunction(({cell,id})=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements[cell]===id,{cell:far.id,id});
   rows.push({name,pitch:g.pitch,start,far,near,aim,ghost:stop,fingerTravel:Math.abs(aim.x-start.x),unacceleratedTravel:Math.abs(far.x-g.origin.x),placed:id});
  }finally{await context.close();}
 }
 await writeFile(out+'/report.json',JSON.stringify({status:'PASS',scope:'Chromium touch input; not physical Android',rows},null,2)+'\n');
}finally{await browser.close();await vite.close();await host.close();}
