import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {mkdir,writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {serve,ready,save,episode} from './qa/rc30-harness.mjs';
const out='.test-output/playtest38';await mkdir(out,{recursive:true});
const modules=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await modules.ssrLoadModule('/src/app/model.ts');
const host=await serve(),browser=await chromium.launch(),rows=[],errors=[];
async function scene({rate=1,muted=false,noContext=false,noMotor=false,missing=false,reduced=false,seed,video=false}={}){
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:reduced?'reduce':'no-preference',...(video?{recordVideo:{dir:out+'/video',size:{width:390,height:844}}}:{})});
 const page=await context.newPage();page.setDefaultTimeout(8000);page.on('pageerror',e=>errors.push(e.message));
 if(missing)await page.route('**/audio/*.wav',route=>route.abort());
 await context.addInitScript(({seed,muted,noContext,noMotor})=>{
  if(seed)localStorage.setItem('crossmath.save.v1',JSON.stringify(seed));
  window.pt38=[];const trace=(type,detail)=>window.pt38.push({type,at:performance.now(),...detail});
  window.addEventListener('crossmath-feedback',e=>trace('cue',e.detail));
  window.addEventListener('crossmath-button-feel',e=>trace('feel',e.detail));
  window.addEventListener('crossmath-result-cue',e=>trace('result',e.detail));
  Object.defineProperty(navigator,'vibrate',{configurable:true,writable:true,value:noMotor?undefined:pattern=>{if(pattern!==0)trace('haptic',{pattern});return true;}});
  if(noContext)window.AudioContext=class{constructor(){throw Error('unsupported audio');}};
  else{const start=AudioBufferSourceNode.prototype.start;AudioBufferSourceNode.prototype.start=function(...args){const context=this.context,began=context.currentTime,duration=this.buffer.duration;trace('source',{duration});this.addEventListener('ended',()=>trace('source-end',{duration,elapsedAudio:context.currentTime-began}),{once:true});return start.apply(this,args);};}
  const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(window.pt38Fail&&k==='crossmath.save.v1')throw Error('PT38 before root');return original.call(this,k,v);};
 },{seed,muted,noContext,noMotor});
 if(rate!==1){const cdp=await context.newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate});}
 await page.goto(host.url);await ready(page);await page.waitForTimeout(350);
 return {page,context};
}
const trace=p=>p.evaluate(()=>window.pt38),clear=p=>p.evaluate(()=>{window.pt38=[];});
async function tap(p,selector){const l=p.locator(selector);await l.scrollIntoViewIfNeeded();await l.tap();await p.waitForTimeout(180);await p.locator('#pause:not(:disabled)').waitFor({state:'attached'});}
try{
 for(const rate of [1,4]){
  const {page,context}=await scene({rate,video:rate===1&&process.env.PT38_CAPTURE==='1'});assert.equal((await save(page)).settings.sound,true);assert.equal((await save(page)).settings.vibration,true);
  await clear(page);const box=await page.locator('#pause').boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.waitForTimeout(90);
  const pressed=await page.locator('#pause').evaluate(n=>({box:n.getBoundingClientRect().toJSON(),faces:[...n.children].map(c=>getComputedStyle(c).transform)}));
  assert.ok(pressed.faces.some(t=>t!=='none'));assert.ok(Math.abs(pressed.box.x-box.x)<.1&&Math.abs(pressed.box.y-box.y)<.1);
  await page.screenshot({path:out+`/button-down-${rate}.png`});await page.mouse.up();await page.waitForTimeout(220);await page.locator('#pause-dialog[open]').waitFor();
  let log=await trace(page);assert.equal(log.filter(e=>e.type==='cue'&&e.key==='ui'&&e.scheduled).length,1,JSON.stringify(log));
  assert.equal(log.filter(e=>e.type==='haptic').length,1);assert.ok(log.some(e=>e.type==='source-end'&&e.elapsedAudio>=.05),'The accepted UI sample finishes; a routine render cannot cut it off');rows.push({case:'accepted pause',rate,pressed,trace:log});
  await clear(page);await page.locator('#resume').focus();await page.keyboard.press('Space');await page.waitForTimeout(250);
  log=await trace(page);assert.equal(log.filter(e=>e.type==='cue'&&e.key==='ui').length,1);assert.equal(await page.locator('#pause-dialog').evaluate(n=>n.open),false);rows.push({case:'keyboard resume',rate,trace:log});
  // A real ordinary dialog button is still eligible under soft pause.
  await tap(page,'#pause');await clear(page);await tap(page,'#restart');log=await trace(page);assert.equal(log.filter(e=>e.type==='cue'&&e.key==='ui').length,1);await tap(page,'#restart-no');
  await clear(page);for(let i=0;i<12;i++){await tap(page,'#restart');await tap(page,'#restart-no');}log=await trace(page);assert.equal(log.filter(e=>e.type==='cue'&&e.key==='ui'&&e.scheduled).length,24);assert.equal(log.filter(e=>e.type==='source').length,24);rows.push({case:'repeated ordinary controls',rate,trace:log});
  await tap(page,'#settings-options summary');await clear(page);await page.locator('#sound').uncheck();await page.waitForTimeout(200);
  assert.equal((await save(page)).settings.sound,false);assert.equal((await trace(page)).filter(e=>e.type==='source').length,0);rows.push({case:'sound OFF independent',rate,trace:await trace(page)});
  await page.locator('#vibration').uncheck();await page.waitForTimeout(200);await clear(page);await tap(page,'#resume');assert.equal((await trace(page)).filter(e=>['source','haptic'].includes(e.type)).length,0);
  await tap(page,'#pause');await tap(page,'#settings-options summary');await page.locator('#sound').check();await page.locator('#vibration').check();await page.waitForTimeout(200);
  await page.evaluate(()=>{window.pt38Fail=true;});await clear(page);await page.locator('#theme').click();await page.waitForTimeout(250);log=await trace(page);
  assert.equal(log.filter(e=>['source','haptic'].includes(e.type)).length,0);assert.equal((await save(page)).settings.theme,'light');rows.push({case:'write failure is silent',rate,trace:log});
  await context.close();
 }
 // A refused Rank press cannot borrow a navigation ACK or an automatic time checkpoint.
 for(const rate of [1,4]){
  const seed=createSave('refused38-'+rate,'2026-11-29T12:00:00Z','UTC','attempt');
  const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,realPerformance:true});
  if(rate!==1)await(await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate',{rate});
  await page.waitForTimeout(400);
  await page.evaluate(()=>{
   window.pt38=[];window.addEventListener('crossmath-feedback',e=>window.pt38.push({type:'cue',...e.detail}));
   const original=window.Capacitor.nativePromise;let held=false;
   window.Capacitor.nativePromise=function(plugin,method,options){
    if(!held&&plugin==='GameStorage'&&method==='compareAndSet'){held=true;return new Promise((resolve,reject)=>{window.commit38=()=>original.call(this,plugin,method,options).then(resolve,reject);});}
    return original.call(this,plugin,method,options);
   };
   // Release only after the Rank target handler has honestly refused while busy.
   document.addEventListener('click',e=>{if(e.target.closest?.('#rank'))window.commit38?.();});
  });
  await page.locator('#home').tap();await page.waitForFunction(()=>!!window.commit38);assert.equal(await page.locator('#rank').isDisabled(),false);
  await page.locator('#rank').tap();await page.locator('#pause:not(:disabled)').waitFor({state:'attached'});await page.waitForTimeout(250);
  const log=await trace(page);assert.equal(log.filter(e=>e.key==='ui').length,1,'Only the confirmed Home navigation owns a UI cue; refused Rank/automatic checkpoint own none');
  assert.equal(await page.locator('dialog[open]').count(),0);assert.equal((await save(page)).meta.screen,'home');const resume=await page.locator('#continue-game').count()?'#continue-game':'#campaign-primary';await tap(page,resume);await clear(page);await tap(page,'#help');const helpLog=await trace(page);assert.equal(helpLog.filter(e=>e.key==='ui').length,1,'A legitimate Help opening keeps its UI cue while an automatic checkpoint runs');assert.equal(await page.locator('#help-dialog').evaluate(n=>n.open),true);rows.push({case:'refused press during real pending navigation',rate,trace:log,acceptedHelpTrace:helpLog});await context.close();
 }
 for(const options of [{missing:true},{noContext:true},{noMotor:true},{reduced:true}]){
  const {page,context}=await scene(options);await clear(page);await tap(page,'#pause');await tap(page,'#resume');const log=await trace(page);
  assert.equal((await save(page)).attempt.status,'playing');if(options.missing||options.noContext)assert.equal(log.filter(e=>e.type==='source').length,0);if(options.noMotor)assert.equal(log.filter(e=>e.type==='haptic').length,0);
  if(options.reduced)assert.equal(await page.locator('#pause').evaluate(n=>n.getAnimations({subtree:true}).some(a=>a.effect.getKeyframes().some(k=>k.transform))),false);
  rows.push({case:'degraded host',options,trace:log});await context.close();
 }
 for(const sound of [false,true])for(const vibration of [false,true]){
  const seed=createSave('old38','2026-11-29T12:00:00Z','UTC','attempt');Object.assign(seed.settings,{sound,vibration});
  const {page,context}=await scene({seed});assert.deepEqual((await save(page)).settings,seed.settings);rows.push({case:'saved preferences',sound,vibration});await context.close();
 }
 // Native lifecycle/bridge simulation is explicitly distinct from a motor/SDK run.
 {
  const seed=createSave('native38','2026-11-29T12:00:00Z','UTC','attempt');
  const {page,context}=await episode(browser,host.url,seed,{width:390,height:844});
  await page.evaluate(()=>{window.pt38=[];window.addEventListener('crossmath-feedback',e=>window.pt38.push(e.detail));});await page.waitForTimeout(350);
  await tap(page,'#pause');await page.evaluate(()=>{window.pt38=[];window.rc30.haptics=[];window.rc30.background(false);});
  await tap(page,'#restart');assert.deepEqual(await page.evaluate(()=>window.pt38),[]);
  assert.equal(await page.evaluate(()=>window.rc30.haptics.filter(e=>e.method==='pulse').length),0);
  assert.ok(await page.evaluate(()=>window.rc30.haptics.some(e=>e.method==='configure'&&!e.options.ui&&!e.options.gameplay)));
  await page.evaluate(()=>window.rc30.background(true));await page.waitForTimeout(120);assert.deepEqual(await page.evaluate(()=>window.pt38),[]);
  await tap(page,'#restart-no');assert.equal(await page.evaluate(()=>window.pt38.filter(e=>e.key==='ui'&&e.scheduled).length),1);
  const native=await page.evaluate(()=>window.rc30.haptics);const epochs=native.filter(e=>e.method==='configure').map(e=>e.options.epoch);assert.ok(epochs.every((e,i)=>!i||e>epochs[i-1]));
  rows.push({case:'pause plus native background/resume',trace:await page.evaluate(()=>window.pt38),native,scope:'Stubbed Capacitor transport; real native gate separately JVM tested; not motor evidence'});await context.close();
 }
 assert.deepEqual(errors,[]);await writeFile(out+'/report.json',JSON.stringify({status:'PASS',cases:rows,errors,scope:'Packaged Chromium trusted input/audio scheduling; stubbed web vibration, not a physical motor or Android latency measurement'},null,2));console.log('PT38 PASS · '+rows.length+' actual-input scenarios');
}catch(error){await writeFile(out+'/failure.json',JSON.stringify({error:String(error),rows,errors},null,2));throw error;}
finally{await browser.close();host.close();await modules.close();}
