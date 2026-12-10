import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';

const out=process.env.RC62_UX_OUTPUT??'.test-output/rc62-feel-ux';
const baseline=process.env.RC62_UX_BASELINE;
const record=process.env.RC62_UX_RECORD==='1';
const repetitions=Number(process.env.RC62_UX_REPETITIONS??2);
const now='2026-12-03T12:00:00.000Z',archived='2026-11-06';
await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false},appType:'custom'});
const {createSave,settleCompletion}=await vite.ssrLoadModule('/src/app/model.ts');
const {createAttempt,applyCommand}=await vite.ssrLoadModule('/src/core/engine.ts');
const {getPuzzle,routes,dailyVersion}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {calendarPuzzle}=await vite.ssrLoadModule('/src/meta/calendar.ts');
const {buildCampaignPlan,campaignRoute}=await vite.ssrLoadModule('/src/content/campaign47.ts');
const bank=JSON.parse(await readFile('docs/spec/product/content_v2/boards.json','utf8'));
const answers={
 ...JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json','utf8')),
 ...JSON.parse(await readFile('docs/spec/product/content_v2/author_solutions.json','utf8')),
};

const crossBoard=bank.find(puzzle=>{
 const blanks=puzzle.cells.filter(c=>c.given===undefined);
 return puzzle.width<=9&&puzzle.height<=9&&blanks.some(cell=>{
  const axes=puzzle.equations.filter(e=>e.cells.includes(cell.id));
  return axes.length===2&&axes.some(e=>blanks.some(c=>c.id!==cell.id&&e.cells.includes(c.id)))
    &&blanks.some(c=>!axes.some(e=>e.cells.includes(c.id)));
 });
});
assert(crossBoard);
const holes=crossBoard.cells.filter(c=>c.given===undefined);
const cross=holes.find(cell=>{
 const links=crossBoard.equations.filter(e=>e.cells.includes(cell.id));
 return links.length===2&&links.some(e=>holes.some(c=>c.id!==cell.id&&e.cells.includes(c.id)))
   &&holes.some(c=>!links.some(e=>e.cells.includes(c.id)));
});
const axes=crossBoard.equations.filter(e=>e.cells.includes(cross.id));
const remote=holes.find(c=>!axes.some(e=>e.cells.includes(c.id)));
const near=holes.find(c=>c.id!==cross.id&&axes.some(e=>e.cells.includes(c.id)));
const tokens=holes.map(({id})=>{
 const value=answers[crossBoard.puzzleId].answer[id];
 return {id,value};
});
const used=new Set();
const solved=Object.fromEntries(tokens.map(({id,value})=>{
 const serial=crossBoard.tray.findIndex((n,i)=>n===value&&!used.has(i));assert(serial>=0);used.add(serial);return [id,'t'+serial];
}));
const unlocked=(id,screen='home')=>{
 const seed=createSave(id,now,'UTC','campaign');
 seed.profile.solvedIds=routes.campaignSequence.slice(1,23);
 seed.meta.screen=screen;
 seed.settings.reducedMotion=false;
 return seed;
};
function dailyProfile(id,screen,lives=2,status='playing'){
 const seed=unlocked(id,screen);
 const puzzle=calendarPuzzle(archived);
 seed.meta.assignments[archived]={puzzleId:puzzle,calendarVersion:dailyVersion};
 seed.meta.inactive.campaign={attempt:seed.attempt,result:null};
 seed.attempt=createAttempt(getPuzzle(puzzle),'rc62-parked-daily','daily');
 Object.assign(seed.attempt,{dayKey:archived,lives,status});
 seed.meta.activeSlot='daily:'+archived;
 seed.meta.calendarSelectedDay=archived;
 return seed;
}
// Board 1 awards the first-win badge. Start from the next real campaign board.
let winSeed=createSave('rc62-ordinary-win',now,'UTC','rc62-field-1');
winSeed.campaignPlan=buildCampaignPlan(winSeed);
const route=campaignRoute(winSeed);
function place(seed,cellId,tokenId){
 const move=applyCommand(getPuzzle(seed.attempt.puzzleId),seed.attempt,{type:'PlaceFromTray',cellId,tokenId,
  commandId:'fixture-'+seed.attempt.id,expectedRevision:seed.attempt.boardRevision});
 assert.equal(move.outcome,'applied');
 seed.attempt=move.state;
}
winSeed.attempt=createAttempt(getPuzzle(route[0]),'rc62-field-1');
const first=getPuzzle(route[0]),firstBlank=first.cells.find(cell=>cell.given===undefined);
const key=first.tray.indexOf(answers[first.puzzleId].answer[firstBlank.id]);
assert(key>=0);
place(winSeed,firstBlank.id,'t'+key);
winSeed=settleCompletion(winSeed,now);
winSeed.result=null;
winSeed.attempt=createAttempt(getPuzzle(route[1]),'rc62-field-2');
const second=getPuzzle(route[1]),blanks=second.cells.filter(cell=>cell.given===undefined);
assert.equal(blanks.length,2);
const firstToken=second.tray.findIndex(value=>value===answers[second.puzzleId].answer[blanks[0].id]);
const lastToken=second.tray.findIndex((value,index)=>index!==firstToken&&value===answers[second.puzzleId].answer[blanks[1].id]);
assert(firstToken>=0&&lastToken>=0);
place(winSeed,blanks[0].id,'t'+firstToken);
assert.equal(winSeed.attempt.status,'playing');

const browser=await chromium.launch(),rows=[],checks=[];
const web=await serve(baseline??'dist');
const screenshot=(p,name)=>p.screenshot({path:out+'/'+name+'.png'});
async function close(context,page,name){
 const video=page.video();await context.close();
 if(video&&name)await video.saveAs(out+'/'+name+'.webm');
}
async function geometry(page,ids){
 return page.evaluate(ids=>Object.fromEntries(ids.map(id=>{
  const element=document.getElementById(id),r=element.getBoundingClientRect();
  const roof=document.querySelector('#root-tabs').getBoundingClientRect().top;
  return [id,{top:r.top,bottom:r.bottom,roof,hit:element.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}];
 })),ids);
}
try{
 for(const name of baseline?['before','after']:['after']){
  if(name==='after')web.use('dist');
  for(const [width,height] of [[320,480],[390,844]])for(let sample=0;sample<repetitions;sample++){
   const clip=record&&sample===0;
   const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,timezoneId:'UTC',...(clip?{recordVideo:{dir:out,size:{width,height}}}:{})});
   const page=await context.newPage();await page.clock.setFixedTime(new Date(now));
   await context.addInitScript(seed=>{if(!localStorage.getItem('crossmath.save.v1'))localStorage.setItem('crossmath.save.v1',JSON.stringify(seed));},winSeed);
   try{
    await page.goto(web.url);await ready(page);await page.evaluate(()=>document.fonts.ready);
    await tap(page,'#tray [data-token="t'+lastToken+'"]');
    await page.evaluate(()=>{
     window.rc62Timing={};
     document.addEventListener('pointerup',()=>{
      const start=performance.now(),timing=window.rc62Timing;
      const get=()=>Math.round(performance.now()-start);
      const result=document.querySelector('#result'),next=document.querySelector('#next'),equation=document.querySelector('#result-equation'),body=document.querySelector('#result-body');
      const frame=()=>{
       const t=get(),s=JSON.parse(localStorage.getItem('crossmath.save.v1'));
       if(timing.commit===undefined&&s.attempt.status==='won')timing.commit=t;
       const r=next.getBoundingClientRect();
       if(timing.next===undefined&&!next.disabled&&r.width&&next.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))){
        timing.next=t;timing.nextStage=result.dataset.stage;
        timing.nextRect=[r.x,r.y,r.width,r.height];
       }
       if(timing.equation===undefined&&equation.checkVisibility({checkVisibilityCSS:true})&&getComputedStyle(body).opacity>=.8){
        timing.equation=t;timing.equationSize=parseFloat(getComputedStyle(equation).fontSize);
       }
       if(!result.hidden&&result.dataset.stage==='settled')timing.settle=t;
       if(!timing.settle&&t<5000)requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
     },{once:true,capture:true});
    });
    await tap(page,'#board [data-cell="'+blanks[1].id+'"]');
    await page.waitForFunction(()=>window.rc62Timing?.equation!==undefined&&window.rc62Timing?.next!==undefined);
    const receipt=(await save(page)).result;
    assert(!receipt.rankUps&&!receipt.badges?.length&&!receipt.fragments&&!receipt.dailyTrophyMonth);
    assert.equal(await page.locator('#result-rare').evaluate(node=>JSON.parse(node.dataset.labels??'[]').length),0);
    if(name==='after'){
     const timing=await page.evaluate(()=>window.rc62Timing);
     assert(timing.next<=650,JSON.stringify(timing));
     if(height===480)assert(timing.equationSize>=16,JSON.stringify(timing));
    }
    if(clip)await screenshot(page,name+'-victory-'+width);
    if(sample===0&&name==='after'){
     await page.waitForFunction(()=>!document.querySelector('#result').hidden&&document.querySelector('#result-flights').childElementCount>0);
     const confirmed=await save(page);
     const stage=await page.locator('#result').getAttribute('data-stage');
     assert.notEqual(stage,'settled');
     const button=await page.locator('#next').boundingBox();
     const press=performance.now();
     await page.touchscreen.tap(button.x+button.width/2,button.y+button.height/2);
     await page.waitForFunction(id=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!==id,confirmed.attempt.id);
     const following=await save(page);
     assert.equal(following.profile.coins,confirmed.profile.coins);
     assert.equal(following.profile.xp,confirmed.profile.xp);
     const hit=await page.locator('#level').evaluate(e=>document.activeElement===e);
     if(!hit)await page.waitForFunction(()=>document.activeElement.id==='level');
     checks.push({scene:'early-next',width,stage,nextActionMs:Math.round(performance.now()-press),cursor:following.profile.campaignCursor});
    }else await page.waitForFunction(()=>window.rc62Timing?.settle!==undefined);
    rows.push({name,width,height,sample,...await page.evaluate(()=>window.rc62Timing)});
   }finally{await close(context,page,clip?name+'-victory-'+width:null);}
  }

  for(const [width,height,banner] of [[320,480,false],[360,640,false],[390,844,false],[320,480,true]]){
   const seed=dailyProfile('rc62-archived-home','home');
   const {page,context}=await episode(browser,web.url,seed,{width,height,banner,protocol:4,config:{commerce:true,offline:!banner},now});
   try{
    if(banner)await page.waitForFunction(h=>innerHeight===h,height-50);
    const boxes=await geometry(page,['continue-game','daily-primary','album-open','tab-calendar']);
    if(record)await screenshot(page,name+'-home-'+width+(banner?'-banner':''));
    if(name==='after'){
     for(const id of ['continue-game','daily-primary','tab-calendar'])assert(boxes[id].hit,id+' hit area');
     assert(boxes['daily-primary'].bottom<=boxes['daily-primary'].roof+1,JSON.stringify(boxes));
     const workshop=boxes['album-open'];
     assert(workshop.top>=workshop.roof||workshop.bottom<=workshop.roof,JSON.stringify(boxes));
     assert.match(await page.locator('#continue-game').innerText(),/6 нояб|6 ноя/);
     if(banner){
      const hub=await page.locator('#hub').boundingBox();
      const touch=await context.newCDPSession(page);
      const x=hub.x+4,y=boxes['daily-primary'].roof-15;
      try{
       await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
       for(let step=1;step<=8;step++){
        await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*21}]});
        await page.evaluate(()=>new Promise(requestAnimationFrame));
       }
       await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
       await page.waitForFunction(()=>document.querySelector('#hub').scrollTop>0);
       await page.locator('#album-open').waitFor();
       assert((await geometry(page,['album-open']))['album-open'].hit);
       if(record)await screenshot(page,'after-home-'+width+'-banner-swiped');
       await page.locator('#daily-primary').scrollIntoViewIfNeeded();
      }finally{await touch.detach();}
     }
     await tap(page,'#daily-primary');
     await page.locator('.daily-selection[data-day="2026-12-03"]').waitFor();
    }
    checks.push({scene:'home',name,width,height,banner,boxes});
   }finally{await context.close();}
  }

  for(const [lives,status] of [[1,'playing'],[2,'playing'],[3,'playing'],[0,'out-of-lives']]){
   const {page,context}=await episode(browser,web.url,dailyProfile('rc62-lives','calendar',lives,status),{width:390,height:844,protocol:4,config:{offline:true},now});
   try{
    const caption=await page.locator('.daily-selection-copy small').innerText();
    if(name==='after')assert.match(caption,lives?new RegExp(lives===1?'Осталась 1 жизнь':'Осталось '+lives+' жизни'):/Нет жизней/);
    if(lives===2){
     if(record)await screenshot(page,name+'-calendar-lives');
     await page.reload();await ready(page);assert.equal(await page.locator('.daily-selection-copy small').innerText(),caption);
    }
    checks.push({scene:'calendar',name,lives,caption});
   }finally{await context.close();}
  }

  for(const mode of ['single','double']){
   const seed=unlocked('rc62-crossing','play');
   seed.attempt=createAttempt(getPuzzle(crossBoard.puzzleId),'rc62-crossing');
   seed.attempt.placements={...solved};
   for(const blank of [cross,remote,...(mode==='single'?[near]:[])])delete seed.attempt.placements[blank.id];
   const {page,context}=await episode(browser,web.url,seed,{width:390,height:844,protocol:4,config:{offline:true},now,video:record?out:undefined});
   try{
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>{
     window.rc62Cues=[];
     window.addEventListener('crossmath-feedback',e=>{if(e.detail.scheduled)window.rc62Cues.push(e.detail.key);});
    });
    await tap(page,'[data-token="'+solved[cross.id]+'"]');await tap(page,'[data-cell="'+cross.id+'"]');
    const expected=mode==='single'?'right-contact':'right-double';
    if(name==='after'){
     await page.waitForFunction(key=>window.rc62Cues.includes(key),expected);
     const marks=await page.locator('[data-equals-axis]').evaluateAll(nodes=>nodes.filter(node=>node.getAnimations().some(a=>a.effect?.getTiming().duration===250)).map(n=>n.dataset.equalsAxis));
     assert.equal(new Set(marks).size,mode==='single'?1:2);
    }
    if(record)await screenshot(page,name+'-crossing-'+mode);
    checks.push({scene:'crossing',name,mode,cues:await page.evaluate(()=>window.rc62Cues)});
    await page.waitForTimeout(160);
   }finally{await close(context,page,record?name+'-crossing-'+mode:null);}
  }
 }
 for(const paid of [false,true]){
  const seed=dailyProfile('rc62-race','play');
  if(paid)seed.meta.starRace={version:1,started:1,recent:[],totals:{places:[0,0,0],forfeits:0,voids:0,net:0},consumed:{},history:{},invite:{wins:0}};
  const {page,context}=await episode(browser,web.url,seed,{width:390,height:844,protocol:4,config:{offline:true},now});
  try{
   const before=await save(page);
   await tap(page,'#race-strip');
   assert.match(await page.locator('.race-entry-cost').innerText(),paid?/20 монет/:/бесплатный/);
   await tap(page,'#race-modes');
   await page.locator('#hub[data-screen="modes"]').waitFor();
   await tap(page,'#free-open');await tap(page,'#free-tier-easy');
   await page.locator('#race-dialog[open] #race-start:enabled').waitFor();
   const chosen=await save(page);
   assert.equal(chosen.profile.coins,before.profile.coins);
   const parked=chosen.meta.inactive['daily:'+archived].attempt;
   assert(parked.elapsedPlaying>=before.attempt.elapsedPlaying);
   assert.deepEqual({...parked,elapsedPlaying:before.attempt.elapsedPlaying},before.attempt);
   if(record)await screenshot(page,'after-race-return-'+(paid?'paid':'free'));
   await tap(page,'#race-close');
   assert.equal((await save(page)).profile.coins,before.profile.coins);
   checks.push({scene:'race',paid,costConfirmed:false,board:chosen.attempt.puzzleId,daily:chosen.meta.inactive['daily:'+archived].attempt.id});
  }finally{await context.close();}
 }
 const cancelled=dailyProfile('rc62-race-cancel','play');
 const {page,context}=await episode(browser,web.url,cancelled,{width:390,height:844,protocol:4,config:{offline:true},now});
 try{
  await tap(page,'#race-strip');await tap(page,'#race-modes');await tap(page,'#free-open');await tap(page,'#game-choice-close');
  await tap(page,'#free-open');await tap(page,'#free-tier-easy');
  await page.locator('#play-screen:not([hidden])').waitFor();
  assert.equal(await page.locator('#race-dialog').evaluate(node=>node.open),false);
  checks.push({scene:'race-cancel',board:(await save(page)).attempt.puzzleId});
 }finally{await context.close();}
 {
  const {page,context}=await episode(browser,web.url,winSeed,{width:390,height:844,protocol:4,config:{offline:true},now});
  try {
   const before=await save(page);
   const cell='#board [data-cell="'+blanks[1].id+'"]';
   await tap(page,'[data-token="t'+lastToken+'"]');
   await page.evaluate(()=>{
    const original=window.Capacitor.nativePromise;
    window.Capacitor.nativePromise=(plugin,method,args)=>{
     if(plugin!=='GameStorage'||method!=='compareAndSet')return original(plugin,method,args);
     return new Promise((_,reject)=>{
      window.rejectPlacement=()=>{
       window.Capacitor.nativePromise=original;
       reject(Error('Unconfirmed final placement'));
      };
     });
    };
   });
   await page.locator(cell).tap();
   await page.waitForFunction(()=>typeof window.rejectPlacement==='function');
   assert.equal(await page.locator(cell).evaluate(node=>node.classList.contains('pending-placement')),true);
   assert.equal(await page.locator(cell).evaluate(node=>node.classList.contains('placed')),false);
   assert.equal(await page.locator('#result').isHidden(),true);
   assert.equal(await page.locator('#help').isDisabled(),true);
   assert.deepEqual(await save(page),before);
   await page.evaluate(()=>window.rejectPlacement());
   await page.locator('#save-error').waitFor();
   assert.equal(await page.locator(cell).evaluate(node=>node.classList.contains('pending-placement')),false);
   assert.equal(await page.locator('#result').isHidden(),true);
   assert.deepEqual(await save(page),before);
   await tap(page,'#retry');
   await page.locator('#next').waitFor();
   const confirmed=await save(page);
   assert.equal(confirmed.attempt.boardRevision,before.attempt.boardRevision+1);
   assert.equal(confirmed.result.id,'win:'+before.attempt.id);
   assert.equal(confirmed.profile.coins,before.profile.coins+confirmed.result.coins);
   await page.reload();
   await ready(page);
   const restored=await save(page);
   assert.deepEqual(restored.result,confirmed.result);
   assert.equal(restored.profile.coins,confirmed.profile.coins);
   assert.equal(restored.profile.xp,confirmed.profile.xp);
   checks.push({scene:'final-placement-write-failure',recovered:true,paidOnce:true});
  }finally{await context.close();}
 }
 await writeFile(out+'/measurements.json',JSON.stringify({rows,checks},null,2));
 console.log('RC62 Feel and UX PASS · '+rows.length+' wins · '+checks.length+' checks');
}finally{await browser.close();web.close();await vite.close();}
