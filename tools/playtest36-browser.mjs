import assert from 'node:assert/strict';
import {createServer as httpServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {serve,episode,save,tap,ready} from './qa/rc30-harness.mjs';
import {verifyClock36} from './qa/clock36.mjs';
const out='.test-output/playtest36';await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false},appType:'custom'});
const {createSave,decodeSave}=await vite.ssrLoadModule('/src/app/model.ts');

const catalog=await vite.ssrLoadModule('/src/content/catalog.ts');
const bank=[...catalog.boards,...catalog.referenceBoards,...catalog.additionalBoards];assert.equal(bank.length,605);
const sourceHost=httpServer(vite.middlewares);await new Promise(r=>sourceHost.listen(0,'127.0.0.1',r));const moduleUrl=`http://127.0.0.1:${sourceHost.address().port}`;
const fixtures=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8')).fixtures;
const beforeHost=await serve('../rc30-baselines/rc532/artifact-web');
const host=await serve(),browser=await chromium.launch(),rows=[],errors=[];
let passed=false;
const frame=p=>p.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
async function measure(p){await frame(p);return p.evaluate(()=>{
 const rect=e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height};};
 const hud=Object.fromEntries(['screen-header','wallet','rank','xp','pause','home'].map(id=>[id,rect(document.getElementById(id))]));
 const bad=[];for(const e of document.querySelectorAll('.preview-slot,.preview-operator')){
  if(!e.checkVisibility()||!e.textContent.trim())continue;const r=e.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(e);
  const lines=[...range.getClientRects()];if(lines.length!==1||lines.some(b=>b.left<r.left-.7||b.right>r.right+.7||b.top<r.top-.7||b.bottom>r.bottom+.7))bad.push({text:e.textContent,slot:rect(e),lines:lines.map(r=>r.toJSON())});
 }
 const tabs=document.getElementById('root-tabs'),bottom=tabs.hidden?innerHeight:tabs.getBoundingClientRect().top;
 const actions=[...document.querySelectorAll('#hub[data-screen="home"] button')].filter(e=>!e.disabled&&e.checkVisibility({visibilityProperty:true})).map(e=>{
  const r=e.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {id:e.id,...rect(e),hit:!!at&&(e.contains(at)||at.contains(e)),fits:r.top>=0&&r.bottom<=bottom+1};
 });
 return {hud,bad,actions,overflow:document.documentElement.scrollHeight-innerHeight,rawDates:document.body.innerText.match(/\b\d{4}-\d{2}-\d{2}\b/g)??[],viewport:[innerWidth,innerHeight]};
});}
function sameHud(a,b){for(const id of Object.keys(a))for(const axis of ['x','y','w','h'])assert.ok(Math.abs(a[id][axis]-b[id][axis])<=1,`${id}.${axis}: ${a[id][axis]} vs ${b[id][axis]}`);}
try{
 for(const [width,height] of [[320,480],[360,640],[390,844],[412,915]])for(const language of ['ru','en'])for(const theme of ['light','dark'])for(const banner of [false,true]){
  const s=structuredClone(fixtures['after-15']);s.meta.screen='home';Object.assign(s.settings,{language,theme,reducedMotion:!(width===390&&language==='ru'&&theme==='light'&&!banner)});s.profile.coins=999999;
  const key=`${width}x${height}-${language}-${theme}-${banner?'banner':'plain'}`;
  if(!banner){const old=await episode(browser,beforeHost.url,decodeSave(s),{width,height});await old.page.screenshot({path:`${out}/before-${key}.png`});await old.context.close();}
  const {page,context}=await episode(browser,host.url,decodeSave(s),{width,height,banner,...(key==='390x844-ru-light-plain'?{video:out}:{})});page.on('pageerror',e=>errors.push(e.message));if(key==='390x844-ru-light-plain')await page.emulateMedia({reducedMotion:'no-preference'});
  await page.evaluate(()=>{window.pt36Header=document.getElementById('screen-header');window.pt36Wallet=document.getElementById('wallet');window.pt36Rank=document.getElementById('rank');});
  const initial=await measure(page);assert.deepEqual(initial.bad,[]);assert.deepEqual(initial.rawDates,[]);
  if(width>=360){
   assert.ok(initial.overflow<=1,JSON.stringify({key,...initial}));
   const canScrollTo=id=>banner&&['daily-primary','album-open'].includes(id);
   const targetable=r=>r.fits&&r.hit&&r.h>=44&&r.w>=44;
   assert.ok(initial.actions.every(r=>canScrollTo(r.id)||targetable(r)),JSON.stringify({key,actions:initial.actions}));
   const below=initial.actions.filter(r=>canScrollTo(r.id)&&!targetable(r));
   if(below.length){
    const hub=await page.locator('#hub').boundingBox();
    await page.mouse.move(hub.x+hub.width/2,hub.y+hub.height/2);
    await page.mouse.wheel(0,hub.height);
    await page.waitForFunction(()=>document.getElementById('hub').scrollTop>0);
    const scrolled=await measure(page);
    for(const action of below)assert.ok(scrolled.actions.some(r=>r.id===action.id&&targetable(r)),JSON.stringify({key,scrolled:scrolled.actions}));
    await page.mouse.wheel(0,-hub.height);
    await page.waitForFunction(()=>document.getElementById('hub').scrollTop===0);
   }
  }
  for(const screen of ['calendar','modes','profile','home']){await tap(page,`#tab-${screen}`);const current=await measure(page);sameHud(initial.hud,current.hud);assert.deepEqual(current.rawDates,[]);}
  await page.locator('#home-goals').scrollIntoViewIfNeeded();
  await tap(page,'#home-goals');await page.locator('#goals-dialog[open]').waitFor();assert.equal(await page.locator('#goals-body [data-quest]').count(),3);await page.evaluate(()=>window.rc30.back());await page.locator('#goals-dialog:not([open])').waitFor({state:'attached'});assert.equal(await page.evaluate(()=>document.activeElement.id),'home-goals');
  await page.locator('#home-league-open').scrollIntoViewIfNeeded();
  await tap(page,'#home-league-open');sameHud(initial.hud,(await measure(page)).hud);await tap(page,'#home');
  if(width===320&&height===480){
    const reachable=await page.locator('#album-open').evaluate(button=>{
      const r=button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    });
    if(!reachable){
      const hub=await page.locator('#hub').boundingBox();
      await page.mouse.move(hub.x+hub.width/2,hub.y+hub.height/2);
      await page.mouse.wheel(0,Math.min(120,hub.height));
      await page.waitForFunction(()=>document.getElementById('hub').scrollTop>0);
    }
  }
  await tap(page,'#album-open');sameHud(initial.hud,(await measure(page)).hud);await tap(page,'#home');
  const continueId=await page.locator('#continue-game').count()?'#continue-game':'#campaign-primary';await tap(page,continueId);sameHud(initial.hud,(await measure(page)).hud);
  await tap(page,'#pause');await tap(page,'#settings-options summary');await page.locator('#avatar-open').scrollIntoViewIfNeeded();await tap(page,'#avatar-open');assert.equal(await page.locator('#avatar-grid button').count(),16);
  const index=(Math.floor(width/10)+language.length+(theme==='dark'?7:0))%16;await tap(page,`[data-avatar="${index}"]`);assert.equal((await save(page)).settings.avatarIndex,index);
  await page.locator('#resume').scrollIntoViewIfNeeded();await tap(page,'#resume');assert.equal(await page.evaluate(()=>window.pt36Header===document.getElementById('screen-header')&&window.pt36Wallet===document.getElementById('wallet')&&window.pt36Rank===document.getElementById('rank')),true);
  await tap(page,'#home');await page.screenshot({path:`${out}/${key}.png`});rows.push({kind:'layout',key,...initial});await context.close();
 }
 // CSS safe areas are browser-owned; the Android root has already consumed them.
 {
  const seed=createSave('insets36','2026-11-28T12:00:00Z','UTC','insets36');seed.meta.screen='home';
  const {page,context}=await episode(browser,host.url,seed,{width:390,height:844});
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.host),'android');
  const before=await measure(page),cdp=await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:24,left:18,right:22,bottom:20}});await frame(page);
  const actual=await measure(page);sameHud(before.hud,actual.hud);
  const safe=await page.evaluate(()=>{const p=document.createElement('i');p.style.padding='env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';document.body.append(p);const s=getComputedStyle(p),n=getComputedStyle(document.getElementById('root-tabs')),v={top:s.paddingTop,left:s.paddingLeft,right:s.paddingRight,bottom:s.paddingBottom,navLeft:n.paddingLeft,navRight:n.paddingRight};p.remove();return v;});
  assert.deepEqual(safe,{top:'24px',left:'18px',right:'22px',bottom:'20px',navLeft:'4px',navRight:'4px'});
  await tap(page,'#continue-game');sameHud(before.hud,(await measure(page)).hud);rows.push({kind:'native-insets',safe,before:before.hud,after:actual.hud});await context.close();
 }
 {
  const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true}),page=await context.newPage();await page.goto(host.url);await ready(page);
  assert.equal(await page.evaluate(()=>document.documentElement.dataset.host),'browser');
  const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{top:24,left:18,right:22,bottom:20}});await tap(page,'#home');await frame(page);
  const before=await measure(page);assert.equal(before.hud['screen-header'].x,22);assert.equal(before.hud['screen-header'].y,32);
  const nav=await page.locator('#root-tabs').evaluate(e=>({left:getComputedStyle(e).paddingLeft,right:getComputedStyle(e).paddingRight}));assert.deepEqual(nav,{left:'18px',right:'22px'});
  for(const screen of ['calendar','modes','profile','home']){await tap(page,`#tab-${screen}`);sameHud(before.hud,(await measure(page)).hud);}
  await tap(page,'#continue-game');sameHud(before.hud,(await measure(page)).hud);rows.push({kind:'browser-insets',nav,hud:before.hud});await context.close();
 }
 // Execute the actual preview module with every immutable board and inspect text ranges.
 {
  const seed=structuredClone(fixtures['after-15']);seed.meta.screen='home';
  const {page,context}=await episode(browser,host.url,seed,{width:390,height:844});
  const result=await page.evaluate(async({bank,moduleUrl})=>{
   window.__CROSSMATH_ADDITIONAL_BANK__=true;window.__CROSSMATH_LEAGUE__=true;
   const {resumePreview,fitResumePreview}=await import(moduleUrl+'/src/ui/resumePreview.ts');
   const root=document.getElementById('hub'),failures=[];let checked=0;
   for(const height of [62,80,144,260])for(const puzzle of bank){
    const preview=resumePreview(puzzle);root.replaceChildren(preview);Object.assign(preview.style,{width:'190px',height:`${height}px`,rotate:'0deg'});fitResumePreview(preview);
    for(const slot of preview.querySelectorAll('.preview-slot,.preview-operator')){
     if(!slot.checkVisibility()||!slot.textContent.trim())continue;
     const r=slot.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(slot);const lines=[...range.getClientRects()];
     if(lines.length!==1||lines.some(b=>b.left<r.left-.7||b.right>r.right+.7||b.top<r.top-.7||b.bottom>r.bottom+.7))failures.push({id:puzzle.puzzleId,height,text:slot.textContent,slot:r.toJSON(),lines:lines.map(r=>r.toJSON())});
    }checked++;
   }return {checked,failures};
  },{bank,moduleUrl});assert.deepEqual(result.failures.slice(0,10),[]);assert.equal(result.checked,2420);rows.push({kind:'preview-corpus',...result});await context.close();
 }
 // All sixteen selections commit via the real repository and survive a cold load.
 {
  const s=createSave('avatar36','2026-11-28T12:00:00Z','UTC','avatar36');const {page,context}=await episode(browser,host.url,s,{width:390,height:844});
  const profile=(await save(page)).profile;await tap(page,'#pause');await tap(page,'#settings-options summary');
  for(let i=0;i<16;i++){
   await page.locator('#avatar-open').scrollIntoViewIfNeeded();await tap(page,'#avatar-open');
   if(i===15){assert.equal(await page.evaluate(()=>document.activeElement.dataset.avatar),'14');await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.dataset.avatar),'15');await page.keyboard.press('Space');await page.locator('#avatar-dialog:not([open])').waitFor({state:'attached'});}
   else await tap(page,`[data-avatar="${i}"]`);
   assert.equal((await save(page)).settings.avatarIndex,i);assert.deepEqual((await save(page)).profile,profile);
  }
  await page.reload();await ready(page);assert.equal((await save(page)).settings.avatarIndex,15);
  await tap(page,'#settings-options summary');await page.locator('#avatar-open').scrollIntoViewIfNeeded();await tap(page,'#avatar-open');
  await page.evaluate(()=>{const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='crossmath.save.v1'){Storage.prototype.setItem=original;throw Error('PT36 one failed primary');}return original.call(this,k,v);};});
  await tap(page,'[data-avatar="0"]');await page.locator('#avatar-error:visible').waitFor();assert.equal((await save(page)).settings.avatarIndex,15);assert.equal(await page.locator('[data-avatar="15"]').getAttribute('aria-pressed'),'true');
  await tap(page,'[data-avatar="0"]');await page.locator('#avatar-dialog:not([open])').waitFor({state:'attached'});assert.equal((await save(page)).settings.avatarIndex,0);assert.deepEqual((await save(page)).profile,profile);
  await page.locator('#avatar-open').scrollIntoViewIfNeeded();await tap(page,'#avatar-open');await tap(page,'#avatar-close');assert.equal((await save(page)).settings.avatarIndex,0);
  rows.push({kind:'avatars',selections:16,cold:true,failedWriteRetainsPrevious:true,retry:true,cancel:true});await context.close();
 }
 // Real issued sets: locked, zero, partial and a completed historical set.
 {
  const historical=JSON.parse(await readFile('../rc30-baselines/rc532/fixtures.json','utf8')).active;
  for(const [name,input] of [['locked',fixtures.new],['zero',fixtures['after-5']],['partial',fixtures['after-15']],['complete',historical]]){
   const seed=structuredClone(input);seed.meta.screen='home';const {page,context}=await episode(browser,host.url,seed,{width:320,height:480});
   const before=await save(page),set=before.meta.quests,paid=set?.slots.filter(s=>s.paid).length??0;
   if(set)assert.match(await page.locator('#home-goals').innerText(),new RegExp(`${paid}/${set.slots.length}`));else assert.match(await page.locator('#home-goals').innerText(),/5/);
   await page.locator('#home-goals').scrollIntoViewIfNeeded();
   await tap(page,'#home-goals');assert.equal(await page.locator('#goals-body [data-quest]').count(),set?3:0);await tap(page,'#goals-close');assert.deepEqual((await save(page)).profile,before.profile);assert.deepEqual((await save(page)).meta.quests,set);
   rows.push({kind:'goals',name,paid,total:set?.slots.length??0});await context.close();
  }
 }
 // Real foreground clock, one-second changes with independent 2s ad/day work.
 {
  const s=createSave('clock36','2026-11-28T12:00:00Z','UTC','clock36');s.settings.timerVisible=true;const {page,context}=await episode(browser,host.url,s,{width:390,height:844});
  const seen=await page.evaluate(()=>new Promise(resolve=>{const samples=[],start=performance.now();const timer=setInterval(()=>{const text=document.getElementById('play-time').textContent;if(samples.at(-1)?.text!==text)samples.push({ms:performance.now()-start,text});if(performance.now()-start>=5300){clearInterval(timer);resolve(samples);}},50);}));
  assert.ok(seen.length>=6,JSON.stringify(seen));for(let i=1;i<seen.length;i++)assert.ok(seen[i].ms-seen[i-1].ms<=1250,JSON.stringify(seen));
  await tap(page,'#pause');const frozen=await page.locator('#play-time').textContent();await page.waitForTimeout(1100);assert.equal(await page.locator('#play-time').textContent(),frozen);await tap(page,'#resume');await page.waitForTimeout(1100);assert.notEqual(await page.locator('#play-time').textContent(),frozen);
  rows.push({kind:'clock',seen,pause:true});await context.close();
 }
 rows.push(await verifyClock36(browser,host.url,createSave('fake-clock36','2026-11-28T12:00:00Z','UTC','fake-clock36')));
 assert.equal(rows.filter(r=>r.kind==='layout').length,32);assert.equal(rows.filter(r=>r.kind==='goals').length,4);assert.equal(rows.filter(r=>r.kind==='native-insets').length,1);assert.equal(rows.filter(r=>r.kind==='browser-insets').length,1);assert.equal(rows.filter(r=>r.kind==='fake-clock').length,1);assert.equal(rows.length,42);assert.deepEqual(errors,[]);passed=true;
}finally{await writeFile(out+'/report.json',JSON.stringify({status:passed?'PASS':'FAIL',rows,errors,scope:'Packaged Chromium trusted touch; physical phone NOT RUN'},null,2));await browser.close();host.close();beforeHost.close();sourceHost.close();await vite.close();}
console.log('P1-01 PASS · stable keyed HUD, 32 layout/theme/locale states, all avatars, real 5-second timer');
