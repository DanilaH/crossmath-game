import assert from 'node:assert/strict';
import {mkdir,writeFile,cp} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {serve,episode,save,ready,tap} from './qa/rc30-harness.mjs';
import {fingerForGhost} from './qa/touch34.mjs';
const out='.test-output/playtest34';await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true},appType:'custom'});
const {createSave,decodeSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {createAttempt}=await vite.ssrLoadModule('/src/core/engine.ts');
await cp('dist',out+'/packaged-web',{recursive:true});
const host=await serve(out+'/packaged-web'),browser=await chromium.launch(),rows=[],errors=[];
const expectedKinds={'touch-commands':1,'tool-modal-click':1,multitouch:1,cancel:6,fault:2,layout:32,'sort-pages':3,tint:2};
let passed=false;
function seed(id='cm-own-01-012',language='ru',theme='light'){
 const s=createSave('pt34','2026-11-28T12:00:00Z','UTC','initial');s.meta.screen='play';s.attempt=createAttempt(getPuzzle(id),'pt34-'+id);
 Object.assign(s.settings,{language,theme,reducedMotion:false,sound:false,vibration:false});return decodeSave(s);
}
const frame=p=>p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
async function center(page,selector){const r=await page.locator(selector).first().boundingBox();assert.ok(r,selector);return {x:r.x+r.width/2,y:r.y+r.height/2};}
const cell=id=>`#board [data-cell="${id}"]`,token=id=>`#tray [data-token="${id}"]`;
async function marker(page){await page.evaluate(()=>{
 const dot=document.createElement('span');dot.id='pt34-finger';Object.assign(dot.style,{position:'fixed',width:'14px',height:'14px',border:'2px solid #d72d4c',borderRadius:'50%',background:'#ffffffaa',pointerEvents:'none',zIndex:9999,transform:'translate(-50%,-50%)',display:'none'});document.body.append(dot);
 window.pt34Events=[];for(const type of ['pointerdown','pointermove','pointerup','pointercancel'])document.addEventListener(type,e=>{
  window.pt34Pointer=e.pointerId;window.pt34Events.push({type,pointerType:e.pointerType,trusted:e.isTrusted,target:e.target.id||e.target.dataset.cell||e.target.dataset.token});
  dot.style.left=e.clientX+'px';dot.style.top=e.clientY+'px';dot.style.display=type==='pointerup'||type==='pointercancel'?'none':'block';
 });
});}
async function drag(page,source,aim,{cancel,hold,afterUp,release=aim,record=false}={}){
 const start=await center(page,source),cdp=await page.context().newCDPSession(page);
 const move=point=>cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[point]});
 await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[start]});
 await move({x:start.x,y:start.y-9});await frame(page);
 for(let n=1;n<=6;n++){await move({x:start.x+(aim.x-start.x)*n/6,y:start.y+(aim.y-start.y)*n/6});await frame(page);}
 const preview=await page.evaluate(()=>{const e=document.querySelector('#ghost'),r=e.getBoundingClientRect();return {hidden:e.hidden,x:r.x+r.width/2,y:r.y+r.height/2,size:r.width,target:document.querySelector('.cell.hover')?.dataset.cell};});
 if(record)await page.screenshot({path:out+'/touch-drag.png'});
 if(hold)await hold();
 if(cancel==='blur')await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
 if(cancel==='capture')await page.evaluate(()=>document.body.releasePointerCapture(window.pt34Pointer));
 if(cancel==='resize')await page.setViewportSize({width:page.viewportSize().width,height:page.viewportSize().height-1});
 if(cancel==='background')await page.evaluate(()=>window.rc30.background(false));
 if(cancel==='modal')await page.locator('#pause').evaluate(e=>e.click());
 if(cancel==='pointer')await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});
 else {if(release!==aim)await move(release);await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});}
 if(afterUp)await afterUp();await cdp.detach();await page.waitForTimeout(180);await frame(page);return preview;
}
try{
 // Real touch placement, replacement, swap, no-op, all return paths, Undo and cold restore.
 const {page,context}=await episode(browser,host.url,seed(),{width:390,height:844,video:out});await page.emulateMedia({reducedMotion:'no-preference'});await frame(page);await marker(page);
 page.on('pageerror',e=>errors.push(e.message));
 const s0=await save(page),start=await center(page,token('t0')),aim=await center(page,cell(0)),finger=await fingerForGhost(page,aim,start);
 const preview=await drag(page,token('t0'),finger,{record:true,afterUp:async()=>{
  await page.locator('#pause:enabled').waitFor();
  const durations=await page.locator('#board').evaluate(e=>e.getAnimations({subtree:true}).filter(a=>a.effect.getKeyframes().some(f=>f.translate!==undefined)).map(a=>a.effect.getTiming().duration));assert.ok(durations.includes(105),'Accepted pending face settles in 105ms');
  await page.locator(token('t1')).tap();assert.equal(await page.locator(token('t1')).getAttribute('aria-pressed'),'true','Next input is available during landing');
 }});assert.equal(preview.target,'0');assert.ok(Math.abs(preview.x-aim.x)<1&&Math.abs(preview.y-aim.y)<1);assert.ok(finger.y>preview.y,'Thumb stays below the dragged number');
 assert.equal((await save(page)).attempt.placements[0],'t0');assert.equal((await save(page)).attempt.boardRevision,1);
 await tap(page,cell(1));
 const original=await save(page),startBoard=await center(page,cell(0)),empty=await center(page,cell(3));await drag(page,cell(0),empty);assert.equal((await save(page)).attempt.placements[3],'t0');assert.equal((await save(page)).attempt.placements[0],undefined);await tap(page,'#undo');assert.deepEqual((await save(page)).attempt.placements,original.attempt.placements);
 let before=await save(page);let from=await center(page,cell(0)),to=await center(page,cell(1));
 await drag(page,cell(0),to);let after=await save(page);assert.equal(after.attempt.placements[0],'t1');assert.equal(after.attempt.placements[1],'t0');assert.equal(after.attempt.boardRevision,before.attempt.boardRevision+1);
 await tap(page,'#undo');assert.deepEqual((await save(page)).attempt.placements,before.attempt.placements);
 from=await center(page,cell(0));before=await save(page);await drag(page,cell(0),{x:from.x,y:from.y-9});assert.equal((await save(page)).attempt.boardRevision,before.attempt.boardRevision,'Source hold is no-op');
 const fixed=await center(page,'#board .given');await drag(page,cell(0),fixed);after=await save(page);assert.equal(after.attempt.placements[0],undefined);assert.equal(after.attempt.placements[1],'t1');
 await tap(page,'#undo');const undone=await save(page);if(JSON.stringify(undone.attempt.placements)!==JSON.stringify(before.attempt.placements))console.log(JSON.stringify({before:before.attempt,returned:after.attempt,undone:undone.attempt,events:await page.evaluate(()=>window.rc30.events)},null,2));assert.deepEqual(undone.attempt.placements,before.attempt.placements);
 await drag(page,cell(0),await center(page,'#traybox'));assert.equal((await save(page)).attempt.placements[0],undefined);await tap(page,'#undo');
 from=await center(page,token('t2'));to=await center(page,cell(0));await drag(page,token('t2'),await fingerForGhost(page,to,from));assert.equal((await save(page)).attempt.placements[0],'t2');assert.equal(await page.locator(token('t0')).isVisible(),true);
 before=await save(page);await drag(page,token('t0'),{x:2,y:75});assert.equal((await save(page)).attempt.boardRevision,before.attempt.boardRevision);
 await page.reload();await ready(page);assert.deepEqual((await save(page)).attempt,before.attempt);rows.push({kind:'touch-commands',hoverEqualsCommit:true,swaps:1,noDoubleCommand:true,returnSamePhysicalId:true,coldRestore:true});
 const recording=page.video();await context.close();if(recording)await recording.saveAs(out+'/touch-1x.webm');
 // A dock touch can open a modal under the same coordinates: its late click must not activate that modal.
 {
  const {page,context}=await episode(browser,host.url,seed('cm-own-01-005'),{width:320,height:568});await frame(page);
  const before=await save(page),point=await center(page,'#help'),cdp=await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[point]});await page.waitForTimeout(50);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await frame(page);
  await page.locator('#help-dialog[open]').waitFor();const opened=await save(page);
  assert.deepEqual(opened.helpReceipts,before.helpReceipts);assert.equal(opened.profile.coins,before.profile.coins);assert.equal(opened.profile.hintCredits,before.profile.hintCredits);assert.deepEqual(opened.attempt.placements,before.attempt.placements);assert.equal(opened.attempt.hintsUsed,0);
  await tap(page,'#explain');await tap(page,'#apply-help');await page.locator('#help-dialog').waitFor({state:'hidden'});
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.hintsUsed===1);
  const applied=await save(page);assert.equal(Object.keys(applied.helpReceipts).length,1);assert.equal(applied.attempt.boardRevision,before.attempt.boardRevision+1);assert.equal(applied.profile.coins,before.profile.coins-60);assert.equal(applied.attempt.hintsUsed,1);
  await page.reload();await ready(page);assert.deepEqual((await save(page)).helpReceipts,applied.helpReceipts);assert.equal((await save(page)).profile.coins,applied.profile.coins);
  rows.push({kind:'tool-modal-click',realTouch:true,openDoesNotApplyOrCharge:true,separateApplyOnce:true,coldRestore:true});await context.close();
 }
 // A secondary finger cannot steal the primary source or produce a second command.
 {
  const s=seed();s.attempt.placements[0]='t0';const {page,context}=await episode(browser,host.url,s,{height:844});await marker(page);await frame(page);
  const before=await save(page),point=await center(page,cell(0)),cdp=await context.newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{...point,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:point.x,y:point.y-9,id:1}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:point.x,y:point.y-9,id:1},{x:200,y:600,id:2}]});
  await cdp.send('Input.dispatchTouchEvent',{type:'touchCancel',touchPoints:[]});await frame(page);assert.deepEqual((await save(page)).attempt,before.attempt);assert.equal(await page.locator('#ghost').isHidden(),true);rows.push({kind:'multitouch',noSteal:true,noCommand:true});await context.close();
 }
 // Cancellation must not commit or remove a board chip, including lost capture.
 for(const cancel of ['pointer','capture','blur','resize','background','modal']){
  const s=seed();s.attempt.placements[0]='t0';const {page,context}=await episode(browser,host.url,s,{height:844});await marker(page);await frame(page);
  const before=await save(page),from=await center(page,cell(0)),aim={x:from.x+60,y:from.y+60};await drag(page,cell(0),aim,{cancel});
  const after=await save(page);assert.deepEqual(after.attempt.placements,before.attempt.placements,cancel);assert.deepEqual(after.attempt.commandIds,before.attempt.commandIds,cancel);assert.equal(await page.locator('#ghost').isHidden(),true);rows.push({kind:'cancel',cancel});await context.close();
 }
 // Failed durable write cannot create a false landing or a missing physical chip.
 for(const fault of ['write','stale']){
  const s=seed();s.attempt.placements[0]='t0';const {page,context}=await episode(browser,host.url,s,{height:844});await marker(page);await frame(page);
  const before=await save(page),from=await center(page,cell(0));
  await drag(page,cell(0),await center(page,'#traybox'),{hold:()=>page.evaluate(fault=>{
   if(fault==='stale'){const key='crossmath.save.v1',s=JSON.parse(localStorage.getItem(key));s.revision++;s.settings.language='en';localStorage.setItem(key,JSON.stringify(s));}
   else{const original=window.Capacitor.nativePromise;window.Capacitor.nativePromise=(p,m,a)=>p==='GameStorage'&&m==='compareAndSet'?Promise.reject(Error('PT34 write failure')):original(p,m,a);}
  },fault)});
  assert.deepEqual((await save(page)).attempt.placements,before.attempt.placements,fault);assert.equal(await page.locator('#save-error').isVisible(),true,fault+' rejects the completed Return');assert.equal(await page.locator('#ghost').isHidden(),true);rows.push({kind:'fault',fault});await context.close();
 }
 // Layout/target matrix uses actual CDP touch and the packaged RC; banner changes WebView bounds.
 for(const [width,height] of [[320,480],[360,640],[390,844],[412,915]])for(const banner of [false,true])for(const language of ['ru','en'])for(const theme of ['light','dark']){
  const p=getPuzzle('cm-own-02-220'),s=seed(p.puzzleId,language,theme),hole=p.cells.find(c=>c.given===undefined);
  const {page,context}=await episode(browser,host.url,s,{width,height,banner});await page.waitForFunction(h=>innerHeight===h,height-(banner?50:0));await marker(page);await frame(page);
  const before=await save(page),from=await center(page,token('t0')),to=await center(page,cell(hole.id));
  const preview=await drag(page,token('t0'),await fingerForGhost(page,to,from));assert.equal(preview.target,String(hole.id));assert.equal((await save(page)).attempt.placements[hole.id],'t0');
  const layout=await page.evaluate(()=>({hit:parseFloat(document.querySelector('#board').style.getPropertyValue('--hit')),pitch:parseFloat(document.querySelector('#board').style.getPropertyValue('--step')),tools:[...document.querySelectorAll('.tools button')].every(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;}),width:document.documentElement.scrollWidth,view:innerWidth}));assert.ok(layout.tools&&layout.width<=layout.view);
  const placed=await save(page);await tap(page,'#sort');const sorted=await save(page);const available=sorted.attempt.trayOrder.filter(id=>!Object.values(sorted.attempt.placements).includes(id));
  assert.deepEqual(sorted.attempt.trayOrder.slice(0,available.length),available);await tap(page,'#undo');assert.deepEqual((await save(page)).attempt.trayOrder,placed.attempt.trayOrder);assert.deepEqual((await save(page)).attempt.placements,placed.attempt.placements);
  await page.screenshot({path:`${out}/${width}x${height}-${language}-${theme}-${banner?'banner':'plain'}.png`});rows.push({kind:'layout',width,height,banner,language,theme,...layout,ghostSize:preview.size,revision:before.attempt.boardRevision});await context.close();
 }
 // Ascending available chips with internal holes still require compaction. Full
 // permutation and allocated board/tray space survive packing, Return and reload.
 for(const [pageIndex,keep] of [3,6,8].entries()){
  const p=getPuzzle('cm-own-02-220'),s=seed(p.puzzleId),holes=p.cells.filter(c=>c.given===undefined);
  s.attempt.trayOrder.sort((a,b)=>p.tray[Number(a.slice(1))]-p.tray[Number(b.slice(1))]);
  const used=s.attempt.trayOrder.filter((_,i)=>i%2===1).concat(s.attempt.trayOrder.filter((_,i)=>i%2===0)).slice(0,p.tray.length-keep);
  used.forEach((id,i)=>s.attempt.placements[holes[i].id]=id);
  const {page,context}=await episode(browser,host.url,s,{height:480});await frame(page);
  const geometry=()=>page.evaluate(()=>{const tray=document.querySelector('#tray');return {tray:document.querySelector('#traybox').getBoundingClientRect().height,hit:document.querySelector('#board').style.getPropertyValue('--hit'),slots:[...document.querySelectorAll('#tray .slot')].filter(e=>!e.hidden).length,nav:!document.querySelector('#tray-nav').hidden,scroll:tray.scrollTop,pages:Math.max(1,Math.ceil((tray.scrollHeight+5)/(tray.clientHeight+5)))};});
  const before=await save(page),g=await geometry();await tap(page,'#sort');const sorted=await save(page),packed=await geometry();
  assert.equal(packed.slots,keep);assert.equal(packed.pages,pageIndex+1,'Actual 1/2/3-page physical tray geometry');assert.equal(packed.tray,g.tray);assert.equal(packed.hit,g.hit);assert.equal(packed.scroll,0);
  const expected=before.attempt.trayOrder.filter(id=>!used.includes(id)).sort((a,b)=>p.tray[Number(a.slice(1))]-p.tray[Number(b.slice(1))]);assert.deepEqual(sorted.attempt.trayOrder,[...expected,...before.attempt.trayOrder.filter(id=>used.includes(id))]);
  await tap(page,'#sort');assert.equal((await save(page)).attempt.boardRevision,sorted.attempt.boardRevision);
  if(packed.nav){await tap(page,'#tray-next');assert.ok((await geometry()).scroll>0);await tap(page,'#sort');assert.equal((await geometry()).scroll,0,'Repeated no-change Sort still returns to page one');assert.equal((await save(page)).attempt.boardRevision,sorted.attempt.boardRevision);}
  const id=Number(Object.keys(sorted.attempt.placements)[0]),returned=sorted.attempt.placements[id];await tap(page,cell(id));await tap(page,'#return');assert.equal(await page.locator(token(returned)).isVisible(),true);
  const r=await page.locator(token(returned)).boundingBox(),port=await page.locator('#tray').boundingBox();assert.ok(r.y>=port.y-1&&r.y+r.height<=port.y+port.height+1,'Return exposes its exact physical slot');
  await tap(page,'#undo');await tap(page,'#undo');assert.deepEqual((await save(page)).attempt.placements,before.attempt.placements);assert.deepEqual((await save(page)).attempt.trayOrder,before.attempt.trayOrder);
  await page.reload();await ready(page);assert.deepEqual((await save(page)).attempt.trayOrder,before.attempt.trayOrder);rows.push({kind:'sort-pages',available:keep,geometryUnchanged:true,returnExposed:true,undoReloadExact:true,...packed});await context.close();
 }
 // Persistent per-axis colour and contrast, including given cells and Undo.
 for(const theme of ['light','dark']){
  const s=seed('cm-own-01-012','ru',theme);s.attempt.placements={'0':'t0','1':'t1','3':'t2'};
  const {page,context}=await episode(browser,host.url,s,{height:640});await frame(page);
  const states=await page.locator('#board .given,#board .cell').evaluateAll(nodes=>nodes.map(e=>{const t=e.matches('.given')?e:e.firstElementChild,c=getComputedStyle(t);return {id:e.dataset.cell,row:e.dataset.rowState,column:e.dataset.columnState,bg:c.backgroundColor,ink:c.color,image:c.backgroundImage};}));
  assert.ok(states.some(x=>x.row==='valid'&&x.column==='invalid'||x.row==='invalid'&&x.column==='valid'));
  assert.ok(states.some(x=>x.row==='valid'&&x.column==='valid'&&!x.id));
  const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number),lum=c=>rgb(c).map(n=>{const v=n/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((v,n,i)=>v+n*[.2126,.7152,.0722][i],0);
  for(const x of states.filter(x=>x.row!=='neutral'||x.column!=='neutral')){const a=lum(x.ink),b=lum(x.bg);assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=4.5,JSON.stringify(x));}
  await page.screenshot({path:out+'/equations-'+theme+'.png'});await tap(page,cell(3));await tap(page,'#return');assert.equal(await page.locator(cell(0)).getAttribute('data-column-state'),'neutral');await tap(page,'#undo');assert.equal(await page.locator(cell(0)).getAttribute('data-column-state'),'invalid');
  rows.push({kind:'tint',theme,axisColors:true,givenTint:true,contrast45:true,returnUndo:true});await context.close();
 }
 const actualKinds=Object.fromEntries(Object.keys(expectedKinds).map(kind=>[kind,rows.filter(row=>row.kind===kind).length]));
 assert.deepEqual(actualKinds,expectedKinds,'Every registered PT34 scenario must execute');
 assert.equal(rows.length,Object.values(expectedKinds).reduce((sum,n)=>sum+n,0),'No missing or unregistered PT34 scenario');
 assert.deepEqual(errors,[]);passed=true;console.log('PT34 browser PASS · '+rows.length+' touch/cancel/fault/layout scenarios');
}catch(error){errors.push(String(error));throw error;}finally{await writeFile(out+'/report.json',JSON.stringify({status:passed?'PASS':'FAIL',expectedKinds,rows,errors,scope:'Actual packaged RC + real Chromium touch, scripted native bridge/banner bounds; physical finger/latency NOT RUN'},null,2));await browser.close();host.close();await vite.close();}
