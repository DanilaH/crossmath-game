import {fingerForGhost} from './qa/touch34.mjs';
import {reachTrayToken,scrollSettled} from './qa/touch-scroll.mjs';
import {chromium} from '@playwright/test';
import {createServer as viteServer} from 'vite';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {serve,episode,save,ready,tap} from './qa/rc30-harness.mjs';
const rcStamp=JSON.parse(await readFile('dist/native-build.json','utf8'));assert.equal(rcStamp.releaseCandidate,true);assert.equal(rcStamp.freeIssuancePolicy,'d4-v2');assert.equal(rcStamp.contentLab,false);
const out='.test-output/rc30-banner';await mkdir(out,{recursive:true});
const banks=JSON.parse(await readFile('src/content/additionalBoards.json','utf8'));
const map=JSON.parse(await readFile('docs/acceptance/release29/content-map.json','utf8'));
const raw=JSON.parse(await readFile('docs/experiments/content03/author_solutions.json','utf8'));
const answers=Object.fromEntries(map.map(m=>[m.product,raw[m.source].answer]));
const modules=await viteServer({mode:'release-candidate',server:{middlewareMode:true},appType:'custom'});
const {createSave,decodeSave}=await modules.ssrLoadModule('/src/app/model.ts'),{createAttempt}=await modules.ssrLoadModule('/src/core/engine.ts');
function seed(p,language,theme){
 const s=createSave('rc30-banner','2026-11-28T12:00:00Z','UTC','initial');s.settings={...s.settings,language,theme};s.profile.coins=1234;
 s.attempt=createAttempt(p,'touch-'+p.puzzleId,p.bucket==='daily'?'daily':'free');s.meta.screen='play';s.meta.activeSlot=p.bucket==='daily'?'daily:2026-11-28':'free';
 if(p.bucket==='daily'){s.attempt.dayKey='2026-11-28';s.meta.assignments['2026-11-28']={puzzleId:p.puzzleId,calendarVersion:'calendar-v3'};}
 else{s.attempt.freeTrack='relax';s.attempt.freeIndex=0;s.attempt.freeAssignmentVersion=1;s.meta.freeProgress={relax:0,challenge:0};}
 return decodeSave(s);
}
async function swipeBoard(page,direction){
 const port=page.locator('.board-scroll'),cdp=await page.context().newCDPSession(page);
 try{
   const rect=await port.boundingBox(),grid=await page.locator('#board').boundingBox();
   const x=Math.round(rect.x+Math.max(4,Math.min(12,(grid.x-rect.x)/2)));
   const y=Math.round(rect.y+rect.height*(direction>0?.8:.2)),end=Math.round(rect.y+rect.height*(direction>0?.2:.8));
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
   for(let i=1;i<=8;i++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(end-y)*i/8}]});await page.waitForTimeout(24);}
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await scrollSettled(page,'.board-scroll');
 }finally{await cdp.detach();}
}
async function measure(page){
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 const data=await page.evaluate(()=>{
  const board=document.querySelector('#board'),port=board.parentElement,b=board.getBoundingClientRect(),v=port.getBoundingClientRect(),rect=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};};
  const numbers=[...board.querySelectorAll('.given,.placed .tile')];
  return {width:innerWidth,height:innerHeight,pageWidth:document.documentElement.scrollWidth,font:getComputedStyle(document.documentElement).fontSize,
   board:rect(board),port:rect(port),tray:rect(document.querySelector('#traybox')),tools:rect(document.querySelector('.tools')),
   fits:b.left>=v.left-1&&b.right<=v.right+1&&b.top>=v.top-1&&b.bottom<=v.bottom+1,
   verticalPan:b.left>=v.left-1&&b.right<=v.right+1&&port.scrollHeight>port.clientHeight+1,
   hitIds:[...board.querySelectorAll('[data-cell]')].filter(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}).map(n=>n.dataset.cell),
   totalCells:board.querySelectorAll('[data-cell]').length,
   numbersFit:numbers.every(n=>{const r=document.createRange();r.selectNodeContents(n);return r.getBoundingClientRect().width<=n.clientWidth+1;}),
   cellsHit:[...board.querySelectorAll('[data-cell]')].every(n=>{const r=n.getBoundingClientRect();return r.y>=0&&r.bottom<=innerHeight&&n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}),
   controls:['#help','#pause','#sort','#undo'].every(id=>{const r=document.querySelector(id).getBoundingClientRect();return r.y>=0&&r.bottom<=innerHeight+1;})};
 });
 if(!data.fits&&data.verticalPan){
  const port=page.locator('.board-scroll'),start=await port.evaluate(n=>n.scrollTop);
  const hit=()=>page.locator('#board [data-cell]').evaluateAll(nodes=>nodes.filter(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}).map(n=>n.dataset.cell));
  {
   if(start>1)await swipeBoard(page,-1);
   await page.waitForFunction(()=>document.querySelector('.board-scroll').scrollTop<=1);
   assert.equal(await page.locator('#board-more').isVisible(),true,'Visible pan instruction');
   const visible=new Set(await hit());
   await swipeBoard(page,1);
   const moved=await port.evaluate(n=>n.scrollTop);
   assert.ok(moved>1,'Physical touch must move the board');
   for(const id of await hit())visible.add(id);
   assert.equal(visible.size,data.totalCells,'Every cell reachable in top or bottom touch position');
   data.panVerified=true;data.scrollDistance=moved;data.cellsHit=true;
   await swipeBoard(page,-1);
   await page.waitForFunction(()=>document.querySelector('.board-scroll').scrollTop<=1);
  }
 }
 if((!data.fits&&!data.panVerified)||!data.cellsHit){await page.screenshot({path:out+'/failure.png'});await writeFile(out+'/failure.json',JSON.stringify({puzzleId:(await save(page)).attempt.puzzleId,...data},null,2));}
 assert.equal(data.font,'16px');assert.ok(data.fits||data.panVerified,'Full fit or proven vertical pan');for(const k of ['numbersFit','cellsHit','controls'])assert.ok(data[k],k+': '+JSON.stringify(data));assert.ok(data.pageWidth<=321);return data;
}
const host=await serve(),browser=await chromium.launch(),rows=[],errors=[];
try{
 const requested=process.env.RC30_BANNER_HEIGHT;
 assert.ok(!requested||['480','568'].includes(requested),'Unsupported banner shard height');
 assert.ok(!requested||!process.env.RC30_LAYOUT_ACK_ONLY,'Cannot combine board and delayed-layout shards');
 const tuples=(requested?[Number(requested)]:[480,568]).flatMap(height=>['ru','en'].flatMap(language=>['light','dark'].map(theme=>({height,language,theme}))));
 async function runTuple({height,language,theme}){
  const {page,context}=await episode(browser,host.url,seed(banks[0],language,theme),{height,banner:true});
  page.on('pageerror',e=>errors.push(e.message));const cdp=await context.newCDPSession(page);
  for(const p of banks){

   await page.evaluate(s=>localStorage.setItem('crossmath.save.v1',JSON.stringify(s)),seed(p,language,theme));await page.reload();await ready(page);
   await page.waitForFunction(h=>innerHeight===h,height-50);const geometry=await measure(page);
   const cell=geometry.panVerified?p.cells.filter(c=>c.given===undefined).sort((a,b)=>b.y-a.y||b.x-a.x)[0]:p.cells.find(c=>c.given===undefined),i=p.tray.findIndex(v=>v===answers[p.puzzleId][cell.id]),token=`[data-token="t${i}"]`,target=`#board [data-cell="${cell.id}"]`;
   // Reach even the last tray item with the player's paging arrows, then return to the chosen tile.
   await tap(page,`[data-token="t${p.tray.length-1}"]`);if(i!==p.tray.length-1)await tap(page,token);
   if(geometry.panVerified)await swipeBoard(page,1);
   if(p.puzzleId==='cm-own-03-041'&&height===480)await page.screenshot({path:out+'/R03-'+language+'-'+theme+'-bottom.png'});
   await tap(page,target);await page.locator('#undo:enabled').waitFor();
   assert.equal((await save(page)).attempt.placements[cell.id],'t'+i);
   if(p.puzzleId==='cm-own-03-041'&&height===480)await page.screenshot({path:out+'/R03-'+language+'-'+theme+'-placed.png'});
   await tap(page,'#undo');await page.locator('#help:enabled').waitFor();
   assert.equal((await save(page)).attempt.placements[cell.id],undefined);
   await reachTrayToken(page,token);
   if(geometry.panVerified&&await page.locator('.board-scroll').evaluate(n=>n.scrollHeight-n.clientHeight-n.scrollTop>1))await swipeBoard(page,1);
   await scrollSettled(page,'.board-scroll');
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
   const a=await page.locator(token).boundingBox(),b=await page.locator(target).boundingBox(),from={x:a.x+a.width/2,y:a.y+a.height/2},to=await fingerForGhost(page,{x:b.x+b.width/2,y:b.y+b.height/2},from);
   const revision=(await save(page)).attempt.boardRevision;
   const distance=Math.hypot(to.x-from.x,to.y-from.y);
   // A raised ghost near the bottom row may already be almost at its target.
   // Cross the real 8px drag threshold before returning to the intended center.
   const via=distance<10?{x:from.x,y:from.y-18}:{x:(from.x+to.x)/2,y:(from.y+to.y)/2};
   try{
    await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[from]});
    await page.waitForTimeout(40);await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[via]});
    await page.waitForTimeout(40);await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[to]});
    await page.waitForFunction(id=>document.querySelector('#board .hover')?.dataset.cell===String(id),cell.id,{timeout:1500});
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await page.waitForFunction(rev=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.boardRevision===rev+1,revision);
    await page.locator('#undo:enabled').waitFor();
   }catch(error){
    const key=[p.puzzleId,height,language,theme].join('-');
    await page.screenshot({path:out+'/drag-failure-'+key+'.png'});
    const observed=await page.evaluate(()=>({events:window.rc30.events,ghost:document.querySelector('#ghost').getBoundingClientRect().toJSON(),hover:document.querySelector('#board .hover')?.dataset.cell,scrollTop:document.querySelector('.board-scroll').scrollTop}));
    await writeFile(out+'/drag-failure-'+key+'.json',JSON.stringify({key,cell:cell.id,from,via,to,distance,geometry,observed,revision,save:await save(page),error:String(error)},null,2));
    throw error;
   }
   const played=await save(page);assert.equal(played.attempt.placements[cell.id],'t'+i);
   await page.waitForTimeout(350);await tap(page,'#pause');await page.waitForFunction(h=>innerHeight===h,height).catch(async e=>{await page.screenshot({path:out+'/pause-failure.png'});console.error(p.puzzleId);console.error(JSON.stringify(await page.evaluate(()=>({events:window.rc30.events,height:innerHeight,pause:document.querySelector('#pause-dialog').open,journal:window.rc30.journal(),paused:JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.userPaused})),null,2));throw e;});await tap(page,'#resume');await page.waitForFunction(h=>innerHeight===h,height-50);
   assert.deepEqual((await save(page)).attempt.placements,played.attempt.placements);assert.equal((await save(page)).profile.coins,1234);
   await measure(page);
   if(p===banks[0]||p===banks[40]||p===banks.at(-1)){
    await page.screenshot({path:`${out}/${p.puzzleId}-${height}-${language}-${theme}.png`});await page.reload();await ready(page);await page.waitForFunction(h=>innerHeight===h,height-50);
    assert.deepEqual((await save(page)).attempt.placements,played.attempt.placements);
   }
   rows.push({puzzleId:p.puzzleId,fullHeight:height,language,theme,geometry,targetCell:cell.id,panBeforeBottomTap:Boolean(geometry.panVerified),tap:true,drag:true,undo:true,lastTrayItem:true,bannerHideShowRetained:true});
  }
  await context.close();console.log(`RC-02 ${height} ${language} ${theme}: 90 fields PASS`);
 }
 if(!process.env.RC30_LAYOUT_ACK_ONLY)for(let i=0;i<tuples.length;i+=4)await Promise.all(tuples.slice(i,i+4).map(runTuple));
 const layoutFaults=[];
 if(!requested)for(const language of ['ru','en'])for(const theme of ['light','dark']){
  const p=banks.find(p=>p.puzzleId==='cm-own-03-052');
  const {page,context}=await episode(browser,host.url,seed(p,language,theme),{height:568,banner:true,config:{layoutGate:true}});
  page.on('pageerror',e=>errors.push(e.message));await page.waitForFunction(()=>innerHeight===518);await measure(page);
  await tap(page,'#pause');await page.waitForFunction(()=>innerHeight===568);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const before=await save(page);await page.evaluate(()=>window.rc30.configure({holdLayout:true}));
  await tap(page,'#resume');await page.waitForFunction(()=>innerHeight===518);
  const geometry=await measure(page);assert.deepEqual((await save(page)).attempt.placements,before.attempt.placements);
  await page.screenshot({path:`${out}/delayed-layout-${language}-${theme}.png`});
  layoutFaults.push({puzzleId:p.puzzleId,language,theme,geometry,resizeNotificationsWithheld:true});await context.close();
 }
 assert.equal(rows.length,process.env.RC30_LAYOUT_ACK_ONLY?0:banks.length*tuples.length);
 assert.equal(layoutFaults.length,requested?0:4);
 assert.deepEqual(errors,[]);const report={status:'PASS',cases:rows.length,rows,layoutFaults,errors,scope:'All 90 integrated fields, 50px scripted native sibling reservation; viewport430/518. Actual UI + touch/drag and delayed-resize fault injection. NOT rendered SDK banner or device proof.'};
 await writeFile(out+(process.env.RC30_LAYOUT_ACK_ONLY?'/layout-fault-report.json':'/report.json'),JSON.stringify(report,null,2));
 console.log('RC-02: '+rows.length+' board cases, '+layoutFaults.length+' delayed layout cases PASS');
}finally{await browser.close();host.close();await modules.close();}
