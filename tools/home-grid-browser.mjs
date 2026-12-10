import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';
import {reachBySwipe} from './qa/touch-scroll.mjs';

const out='.test-output/home-grid',now='2026-12-09T12:00:00Z';
await mkdir(out,{recursive:true});
const web=await serve(process.env.HOME_GRID_WEB??'dist'),browser=await chromium.launch();
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false,watch:null},appType:'custom'});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {routes}=await vite.ssrLoadModule('/src/content/catalog.ts');
const rows=[],errors=[];
const keyOf=(width,height,banner,language,wins)=>[width+'x'+height,banner?'banner':'full',language,wins].join('-');
async function measure(page,paired){
 await page.evaluate(async()=>{await document.fonts.ready;await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
 const m=await page.evaluate(()=>{
  const rect=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,right:r.right,bottom:r.bottom};};
  const get=id=>document.getElementById(id);
  const daily=get('daily-primary'),album=get('album-open'),goals=get('home-goals'),league=get('home-league-open');
  const race=get('home-race-open'),stage=document.querySelector('.resume-card'),hub=get('hub');
  const controls=[daily,album,goals,league,race].filter(Boolean);
  return {viewport:[innerWidth,innerHeight],layout:hub.dataset.homeLayout,stage:rect(stage),daily:rect(daily),album:rect(album),goals:rect(goals),
   leagueInside:stage.contains(league),raceInside:!!race&&stage.contains(race),raceExists:!!race,
   order:[...hub.children].map(n=>n.className||n.id),roof:Math.min(rect(hub).bottom,rect(get('root-tabs')).y),
   documentWidth:document.documentElement.scrollWidth,
   controls:controls.map(n=>({id:n.id,height:n.getBoundingClientRect().height,rect:rect(n),hit:n.contains(document.elementFromPoint(n.getBoundingClientRect().x+n.getBoundingClientRect().width/2,n.getBoundingClientRect().y+n.getBoundingClientRect().height/2)),textFits:[...n.querySelectorAll('.quick-copy,.quick-copy strong,.quick-status,.locked-calendar-action,.goals-copy,.race-tile-copy')].every(t=>t.scrollWidth<=t.clientWidth+1)}))};
 });
 assert.equal(m.layout,paired?'paired':'compact',JSON.stringify(m));
 assert.ok(m.documentWidth<=m.viewport[0]+1);
 assert.ok(m.controls.every(c=>c.height>=44&&c.textFits),JSON.stringify(m.controls));
 if(paired){
  assert.ok(m.leagueInside&&(!m.raceExists||m.raceInside),JSON.stringify(m));
  assert.ok(Math.abs(m.daily.y-m.album.y)<=1&&Math.abs(m.daily.height-m.album.height)<=1&&Math.abs(m.daily.width-m.album.width)<=1&&m.daily.right<m.album.x,JSON.stringify(m));
  assert.ok(m.goals.y>=m.stage.bottom-1&&m.goals.bottom<=m.daily.y+1,JSON.stringify(m));
  assert.ok(m.controls.every(c=>c.hit&&c.rect.bottom<=m.roof+1),JSON.stringify(m));
 }else{
  assert.ok(!m.leagueInside&&!m.raceInside);
  assert.ok(m.daily.y>=m.stage.bottom-1&&m.album.y>=m.goals.bottom-1&&Math.abs(m.daily.width-m.album.width)<=1,JSON.stringify(m));
 }
 return m;
}
try{
 const viewports=[
  [320,480,true],[359,681,false],[360,640,false],[360,680,false],
  [360,681,false],[360,731,true],[390,844,false],[390,844,true],
  [412,915,true],[430,932,false],[430,932,true],[800,1280,true],
 ];
 for(const [width,height,banner] of viewports)for(const language of ['ru','en'])for(const wins of [0,22]){
  const id=keyOf(width,height,banner,language,wins);
  const seed=createSave('home-grid-'+id,now,'UTC','initial');
  seed.meta.screen='home';seed.profile.solvedIds=routes.campaignSequence.slice(1,wins+1);
  Object.assign(seed.settings,{language,theme:wins?'dark':'light',sound:false,vibration:false,reducedMotion:true});
  const {page,context}=await episode(browser,web.url,seed,{width,height,banner,protocol:4,now,config:{commerce:true,offline:!banner}});
  page.on('pageerror',e=>errors.push(String(e)));
  try{
   await ready(page);
   if(banner)await page.waitForFunction(h=>innerHeight===h,height-50);
   const paired=width>=360&&height-(banner?50:0)>=681;
   await page.waitForFunction(p=>document.querySelector('#hub').dataset.homeLayout===(p?'paired':'compact'),paired);
   const metrics=await measure(page,paired);
   assert.equal(metrics.raceExists,wins>=15);
   await page.screenshot({path:out+'/'+id+'.png'});
   const before=await save(page);
   if(!paired)await reachBySwipe(page,'#home-goals');
   await tap(page,'#home-goals');await page.locator('#goals-dialog[open]').waitFor();await tap(page,'#goals-close');
   if(!paired)await reachBySwipe(page,'#daily-primary');
   await tap(page,'#daily-primary');await page.locator('#hub[data-screen=calendar]').waitFor();
   assert.equal((await save(page)).attempt.id,before.attempt.id);
   await tap(page,'#tab-home');await page.locator('#hub[data-screen=home]').waitFor();
   if(wins){
    if(!paired)await reachBySwipe(page,'#album-open');
    await tap(page,'#album-open');await page.locator('#hub[data-screen=album]').waitFor();
    await tap(page,'#home');await page.locator('#hub[data-screen=home]').waitFor();
   }
   if(!paired)await reachBySwipe(page,'#new-game');
   await tap(page,'#new-game');await page.locator('#hub[data-screen=modes]').waitFor();
   assert.equal((await save(page)).attempt.id,before.attempt.id);
   rows.push({id,status:'PASS',metrics});
  }catch(e){await page.screenshot({path:out+'/'+id+'-FAIL.png'});rows.push({id,status:'FAIL',error:String(e)});}
  finally{await context.close();}
 }
 const seed=createSave('home-grid-resize',now,'UTC','initial');seed.meta.screen='home';
 const {page,context}=await episode(browser,web.url,seed,{width:390,height:844,protocol:4,now,config:{offline:true}});
 try{
  await ready(page);await measure(page,true);
  const before=await save(page);
  await page.locator('#daily-primary').focus();
  await page.setViewportSize({width:320,height:430});
  await page.waitForFunction(()=>document.querySelector('#hub').dataset.homeLayout==='compact');
  await measure(page,false);assert.equal(await page.evaluate(()=>document.activeElement.id),'daily-primary');
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('#hub').dataset.homeLayout==='paired');
  await measure(page,true);assert.equal(await page.evaluate(()=>document.activeElement.id),'daily-primary');
  const after=await save(page);assert.deepEqual(after.attempt,before.attempt);assert.deepEqual(after.profile,before.profile);
  rows.push({id:'responsive-resize',status:'PASS',focusRetained:true});
 }finally{await context.close();}
 const report={status:rows.every(x=>x.status==='PASS')&&!errors.length?'PASS':'FAIL',scope:'Chromium with scripted 50px banner reservation; no physical phone claim',rows,errors};
 await writeFile(out+'/report.json',JSON.stringify(report,null,2)+'\n');
 assert.equal(report.status,'PASS',JSON.stringify(rows.filter(x=>x.status!=='PASS')));
 console.log('Home layout PASS: '+rows.length+' scenes, prior two-tile composition on roomy displays and compact fallback');
}finally{await browser.close();await vite.close();await web.close();}
