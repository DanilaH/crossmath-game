import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';
import {pickupGeometry,fingerForTarget} from './qa/touch34.mjs';

const out=process.env.UX61_OUT??'.test-output/ux61';
const baseline=process.env.UX61_BEFORE;
const record=process.env.UX61_VIDEO==='1';
await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',appType:'custom',server:{middlewareMode:true,hmr:false,watch:null}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {applyCommand,createAttempt}=await vite.ssrLoadModule('/src/core/engine.ts');
const {getPuzzle,routes,dailyVersion}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {calendarPuzzle}=await vite.ssrLoadModule('/src/meta/calendar.ts');
const browser=await chromium.launch();
const measurements=[];
const now='2026-12-02T12:00:00.000Z';
const frames=p=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const shot=(page,name)=>page.screenshot({path:out+'/'+name+'.png'});
function fixture(screen){
 const state=createSave('ux61',now,'UTC','ux61-campaign');
 state.profile.solvedIds=routes.campaignSequence.slice(0,20);
 state.meta.screen=screen;
 return state;
}
async function run(web,label,seed,size,check,extra={}){
 const [width,height]=size;
 const {page,context}=await episode(browser,web.url,seed,{width,height,protocol:4,...extra});
 try {
  await page.evaluate(()=>document.fonts.ready);
  await frames(page);
  await check(page,context);
 }catch(error){
  await shot(page,label+'-error');
  throw new Error(label,{cause:error});
 }finally {
  const video=page.video();
  await context.close();
  if(video)await video.saveAs(out+'/'+label+'.webm');
 }
}
async function boardMetrics(page){
 return page.evaluate(()=>{
  const board=document.querySelector('#board'),scroller=board.parentElement;
  const cells=[...board.querySelectorAll('[data-cell]')];
  const shown=cells.filter(node=>{
   const r=node.getBoundingClientRect();
   return node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  const tools=['sort','help'].map(id=>{
   const node=document.getElementById(id),box=node.getBoundingClientRect();
   return {id,top:box.top,bottom:box.bottom,hit:node.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2))};
  });
  return {viewport:[innerWidth,innerHeight],step:parseFloat(board.style.getPropertyValue('--step')),
    total:cells.length,visible:shown.length,missing:cells.filter(node=>!shown.includes(node)).map(node=>node.dataset.cell),
    overflow:scroller.scrollHeight-scroller.clientHeight,offset:scroller.scrollTop,
    cue:document.querySelector('#board-more')?.hidden===false,tools};
 });
}
async function swipeBoard(page,context){
 const r=await page.locator('.board-scroll').boundingBox();
 const session=await context.newCDPSession(page);
 const x=r.x+r.width-8,y=r.y+r.height-12;
 const distance=Math.min(r.height-24,160);
 try {
  await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let step=1;step<=8;step++){
   await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-distance*step/8}]});
   await page.evaluate(()=>new Promise(requestAnimationFrame));
  }
  await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await frames(page);
 }finally{await session.detach();}
}
async function exposeCells(page,context,cells){
 let metrics=await boardMetrics(page);
 for(let swipe=0;swipe<3&&cells.some(cell=>metrics.missing.includes(cell));swipe++){
  await swipeBoard(page,context);
  metrics=await boardMetrics(page);
 }
 assert(cells.every(cell=>!metrics.missing.includes(cell)),JSON.stringify(metrics));
}
const center=async locator=>{
 const r=await locator.boundingBox();
 return {x:r.x+r.width/2,y:r.y+r.height/2};
};
async function bottomCells(page,context,cells){
 const client=await context.newCDPSession(page);
 const touch=(type,point)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:point?[point]:[]});
 const exposed=() => page.evaluate(()=>Object.keys(JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements));
 for(const id of cells){
  const target=`[data-cell="${id}"]`;
  const chip=await page.locator('#tray [data-token]:not([hidden])').first().getAttribute('data-token');
  const source=`[data-token="${chip}"]`;
  await tap(page,source);
  await exposeCells(page,context,[id]);
  await tap(page,target);
  assert((await exposed()).includes(id));
  await tap(page,target);
  await tap(page,'#return');
  assert(!(await exposed()).includes(id));
  await tap(page,'#undo');
  assert((await exposed()).includes(id));
  await tap(page,'#undo');
  assert(!(await exposed()).includes(id));
  const from=await center(page.locator(source)),to=await center(page.locator(target));
  const geometry=await pickupGeometry(page,from);
  await touch('touchStart',from);
  await touch('touchMove',{x:from.x,y:from.y-22});
  await touch('touchMove',fingerForTarget(to,from,geometry));
  await page.locator(target+'.hover').waitFor();
  await touch('touchEnd');
  await page.waitForFunction(cell=>Boolean(JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements[cell]),id);
  const placed=await center(page.locator(target));
  const tray=await page.locator('#traybox').boundingBox();
  await touch('touchStart',placed);
  await touch('touchMove',{x:placed.x,y:tray.y+tray.height/2});
  await frames(page);
  await touch('touchEnd');
  await page.waitForFunction(cell=>!JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.placements[cell],id);
 }
 const original=await save(page);
 const chip=page.locator('#tray [data-token]:not([hidden])').first();
 await touch('touchStart',await center(chip));
 await page.setViewportSize({width:320,height:480});
 await page.locator('#ghost[hidden]').waitFor({state:'attached'});
 await touch('touchEnd');
 assert.deepEqual((await save(page)).attempt.placements,original.attempt.placements);
 assert.equal((await save(page)).attempt.boardRevision,original.attempt.boardRevision);
 await client.detach();
}
try {
 for(const [name,dir] of [...(baseline?[['before',baseline]]:[]),['after',process.env.UX61_WEB??'dist']]){
  const web=await serve(dir);
  try {
   for(const [size,banner] of [...[[320,430],[320,480],[360,640],[390,844]].flatMap(size=>[[size,false],[size,true]]),[[320,408],true]]){
    const seed=fixture('play');
    seed.attempt=createAttempt(getPuzzle('cm-own-02-220'),'ux61-dense');
    const key=name+'-01-'+size.join('x')+(banner?'-banner':'');
    await run(web,key,seed,size,async(page,context)=>{
     if(banner)await page.waitForFunction(h=>innerHeight===h,size[1]-50);
     const first=await boardMetrics(page);
     await shot(page,key);
     const row={id:'UX-01',key,first};
     if(first.overflow>2){
      await swipeBoard(page,context);
      row.afterSwipe=await boardMetrics(page);
      if(name==='after'){
       assert(first.cue);
       assert(row.afterSwipe.offset>0);
      }
      if(size[1]===430&&!banner)await shot(page,key+'-scrolled');
      if(name==='after'&&size[1]===430&&!banner){
       await exposeCells(page,context,first.missing);
       await bottomCells(page,context,first.missing);
       row.tapDragReturnUndo=first.missing;
       row.resizeCancelled=true;
      }
     }else if(name==='after')assert(!first.cue);
     if(name==='after'){
      assert.equal(first.total,29);
      assert(first.tools.every(tool=>tool.hit&&tool.bottom<=first.viewport[1]),JSON.stringify(first.tools));
      if(size[1]===408){
       await tap(page,'#help');
       await page.locator('#help-dialog[open]').waitFor();
       await tap(page,'#close-help');
       assert.equal((await save(page)).attempt.id,seed.attempt.id);
      }
     }
     measurements.push(row);
    },{banner});
   }
   for(const [size,language,theme] of [[[320,480],'ru','light'],[[360,640],'en','dark'],[[390,844],'ru','dark'],[[412,915],'en','light']]){
    const seed=fixture('home');
    Object.assign(seed.settings,{language,theme});
    const key=name+'-02-'+size.join('x')+'-'+language+'-'+theme;
    await run(web,key,seed,size,async page=>{
     await shot(page,key);
     const boxes={};
     for(const id of ['continue-game','new-game','home-league-open','daily-primary','album-open','tab-calendar']){
      const loc=page.locator('#'+id);
      boxes[id]={rect:await loc.boundingBox(),label:await loc.textContent()};
     }
     if(name==='after'){
      assert(boxes['continue-game'].rect.width>size[0]*.8);
      assert(boxes['continue-game'].rect.y+boxes['continue-game'].rect.height<=size[1]);
      assert(boxes['tab-calendar'].rect.y+boxes['tab-calendar'].rect.height<=size[1]);
      const fold=boxes['tab-calendar'].rect.y;
      assert(boxes['daily-primary'].rect.y+boxes['daily-primary'].rect.height<=fold);
      const workshop=boxes['album-open'].rect;
      assert(workshop.y>=fold||workshop.y+workshop.height<=fold,JSON.stringify({fold,workshop,boxes}));
     }
     measurements.push({id:'UX-02',key,boxes});
    });
   }
   const calendarKey=name+'-03-calendar';
   await run(web,calendarKey,fixture('calendar'),[390,844],async page=>{
    const initial=(await save(page)).attempt;
    await page.locator('#calendar-prev-month').focus();
    const positions=[];
    for(const [index,month] of ['11','10','09','08','07','06'].entries()){
     await page.keyboard.press(index%2?'Space':'Enter');
     await page.locator('#month-trophy[data-month="2026-'+month+'"]').waitFor();
     await frames(page);
     const active=await page.evaluate(()=>document.activeElement.id);
     positions.push(active);
     if(index===0)await shot(page,calendarKey);
     if(name==='before')break;
     assert.equal(active,month==='06'?'calendar-month':'calendar-prev-month');
    }
    assert.equal((await save(page)).attempt.id,initial.id);
    if(name==='after'){
     await page.locator('#calendar-next-month').focus();
     for(const month of ['07','08','09','10','11','12']){
      await page.keyboard.press('Enter');
      await page.locator('#month-trophy[data-month="2026-'+month+'"]').waitFor();
      await frames(page);
      assert.equal(await page.evaluate(()=>document.activeElement.id),month==='12'?'calendar-month':'calendar-next-month');
     }
    }
    measurements.push({id:'UX-03',key:calendarKey,positions});
   },record?{video:out}:{});
   const menuKey=name+'-04-choice';
   const menu=fixture('home');
   const second=getPuzzle(routes.campaignSequence[1]);
   menu.profile.solvedIds=routes.campaignSequence.slice(0,1);
   menu.profile.campaignCursor=1;
   menu.attempt=applyCommand(second,createAttempt(second,'ux61-second'),{
    type:'PlaceFromTray',tokenId:'t0',cellId:second.cells.find(cell=>cell.given===undefined).id,
    commandId:'ux61-seeded-move',expectedRevision:0,
   }).state;
   await run(web,menuKey,menu,[320,480],async page=>{
    const before=await save(page);
    await tap(page,'#new-game');
    await shot(page,menuKey);
    if(name==='after'){
      await page.locator('#hub[data-screen=modes]').waitFor();
      assert.equal(await page.locator('#game-choice').isHidden(),true);
      await tap(page,'#tab-home');await page.locator('#hub[data-screen=home]').waitFor();
      await tap(page,'#continue-game');await page.locator('#board:visible').waitFor();
    }else{
      await tap(page,'#choice-campaign');await page.locator('#replace-dialog[open]').waitFor();
      await page.evaluate(()=>window.rc30.back());await page.locator('#replace-dialog:not([open])').waitFor({state:'attached'});
    }
    assert.deepEqual((await save(page)).attempt.placements,before.attempt.placements);
    assert.equal((await save(page)).attempt.id,before.attempt.id);
   });
   const dailyKey=name+'-05-daily-continue';
   const daily=fixture('home');
   daily.attempt=createAttempt(getPuzzle(calendarPuzzle('2026-11-06')),'ux61-archived-daily','daily');
   daily.attempt.dayKey='2026-11-06';
   daily.meta.activeSlot='daily:2026-11-06';
   daily.meta.assignments['2026-11-06']={puzzleId:daily.attempt.puzzleId,calendarVersion:dailyVersion};
   await run(web,dailyKey,daily,[390,844],async page=>{
    assert.equal((await save(page)).attempt.id,daily.attempt.id);
    await shot(page,dailyKey);
    if(name==='after')assert.match(await page.locator('#continue-game').innerText(),/6 ноября/);
    await tap(page,'#daily-primary');
    await page.locator('.daily-selection[data-day="2026-12-02"]').waitFor();
    assert.equal((await save(page)).attempt.id,daily.attempt.id);
   });
   const modesKey=name+'-06-modes';
   await run(web,modesKey,fixture('modes'),[320,480],async page=>{
    await shot(page,modesKey);
    await tap(page,'#free-open');
    await shot(page,name+'-06-difficulties');
    assert.equal(await page.locator('[id^="free-tier-"]').count(),4);
    if(name==='after')assert.equal(await page.locator('.campaign-stops .campaign-stop-mark').count(),5);
   });
   const helpKey=name+'-07-help';
   await run(web,helpKey,fixture('play'),[320,480],async page=>{
    const before=await save(page);
    await tap(page,'#help');
    await page.locator('#apply-help:enabled').waitFor();
    await shot(page,helpKey);
    if(name==='after')assert.match(await page.locator('#apply-help').getAttribute('aria-label'),/Поставить (?:число|и объяснить).*монет/);
    await tap(page,'#close-help');
    assert.equal((await save(page)).profile.coins,before.profile.coins);
    assert.deepEqual((await save(page)).helpReceipts,before.helpReceipts);
   });
   const monthKey=name+'-08-months';
   await run(web,monthKey,fixture('calendar'),[390,844],async page=>{
    await shot(page,name+'-08-date');
    if(name==='after'){
     await tap(page,'#calendar-month-picker');
     await shot(page,monthKey);
     await tap(page,'#calendar-pick-2026-06');
     await page.locator('#month-trophy[data-month="2026-06"]').waitFor();
     await tap(page,'#daily-today');
     await page.locator('.daily-selection[data-day="2026-12-02"]').waitFor();
    }
   },record?{video:out}:{});
   const work=fixture('profile');
   work.profile.fragments=2;
   await run(web,name+'-09-workshop',work,[390,844],async page=>{
    await shot(page,name+'-09-profile');
    await tap(page,'#profile-workshop');
    await shot(page,name+'-09-workshop');
    if(name==='after')assert.equal(await page.locator('#workbench .part-meter').count(),0);
    await tap(page,'#workbench');
    await tap(page,'#close-card');
    await tap(page,'#home');
    await page.locator('#hub[data-screen="profile"]').waitFor();
   });
   await run(web,name+'-10-competition',fixture('home'),[390,844],async page=>{
    await tap(page,'#home-race-open');
    await shot(page,name+'-10-race');
    await page.evaluate(()=>window.rc30.back());
    await page.locator('#race-dialog:not([open])').waitFor({state:'attached'});
    await tap(page,'#home-league-open');
    await shot(page,name+'-10-league');
    await tap(page,'#home');
    await page.locator('#hub[data-screen="home"]').waitFor();
   });
   for(const size of [[320,480],[390,844]]){
    const key=name+'-11-win-'+size.join('x');
    const first=createSave('ux61-win',now,'UTC','ux61-final-move');
    await run(web,key,first,size,async page=>{
     await page.emulateMedia({reducedMotion:'no-preference'});
     await tap(page,'[data-token="t0"]');
     await page.evaluate(()=>{
      window.winTrace={};
      const t=window.winTrace,stamp=key=>{if(t[key]===undefined)t[key]=performance.now()-t.release;};
      document.addEventListener('pointerup',event=>{
       if(!document.elementFromPoint(event.clientX,event.clientY)?.closest('[data-cell]'))return;
       t.release=performance.now();
       function sample(){
        const state=JSON.parse(localStorage.getItem('crossmath.save.v1'));
        const r=document.getElementById('result'),b=document.getElementById('next');
        const rect=b.getBoundingClientRect();
        if(state.result)stamp('saveObserved');
        if(document.querySelector('#board .equation-line[data-state="valid"]'))stamp('equationVisible');
        if(!b.disabled&&b.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)))stamp('nextHit');
        if(r.dataset.stage==='settled'&&t.nextHit!==undefined){stamp('settled');return;}
        requestAnimationFrame(sample);
       }
       requestAnimationFrame(sample);
      },{capture:true,once:true});
     });
     const cell=page.locator('#board [data-cell]').first();
     await tap(page,'[data-cell="'+await cell.getAttribute('data-cell')+'"]');
     await page.waitForFunction(()=>window.winTrace?.nextHit!==undefined);
     await shot(page,key+'-entrance');
     let trace;
     if(size[0]===320){
      const earned=(await save(page)).profile;
      await tap(page,'#next');
      await page.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!=='ux61-final-move');
      assert.equal((await save(page)).profile.coins,earned.coins);
      trace=await page.evaluate(()=>window.winTrace);
     }else{
      await page.locator('#result[data-stage="settled"]').waitFor();
      await shot(page,key+'-settled');
      trace=await page.evaluate(()=>window.winTrace);
      const receipt=(await save(page)).result.id;
      await page.reload();await ready(page);
      assert.equal((await save(page)).result.id,receipt);
     }
     measurements.push({id:'UX-11',key,trace});
    },{realPerformance:true,...(record?{video:out}:{})});
   }
  }finally{web.close();}
 }
 await writeFile(out+'/browser.json',JSON.stringify(measurements,null,2)+'\n');
 console.log('UX 61 geometry and keyboard PASS · '+measurements.length+' states');
}finally{await browser.close();await vite.close();}
