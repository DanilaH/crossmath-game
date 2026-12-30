import {createServer} from 'node:http';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import assert from 'node:assert/strict';

export const save=p=>p.evaluate(()=>JSON.parse(localStorage.getItem('crossmath.save.v1')));
export const ready=p=>p.locator('html[data-state=ready]').waitFor({timeout:30000});
export async function serve(initial='dist'){
 let root=resolve(initial);
 const server=createServer(async(req,res)=>{try{
  const file=resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
  assert.ok(file===root||file.startsWith(root+sep));
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type',({'.js':'text/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.webp':'image/webp'})[extname(file)]??'text/html');
  res.end(await readFile(file===root?root+'/index.html':file));
 }catch{res.writeHead(404).end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 return {url:`http://127.0.0.1:${server.address().port}/`,use:path=>{root=resolve(path);},close:()=>server.close()};
}
// Never scroll the document on behalf of the player. Tray arrows are real UI actions.
export async function tap(page,selector){
 const l=page.locator(selector);await l.waitFor();
 for(let n=0;n<100&&!await l.isEnabled();n++)await page.waitForTimeout(20);
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const hit=()=>l.evaluate(n=>{const r=n.getBoundingClientRect();return !n.disabled&&r.y>=0&&r.bottom<=innerHeight+1&&n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
 if(selector.startsWith('[data-token'))for(let i=0;i<16&&!await hit();i++){
  const above=await l.evaluate(n=>n.getBoundingClientRect().top<document.querySelector('#tray').getBoundingClientRect().top);
  const arrow=page.locator(above?'#tray-prev':'#tray-next');assert.ok(await arrow.isEnabled(),'Tray arrow reaches '+selector);
  await arrow.tap();await page.waitForTimeout(100);
 }
 if(!await hit()){await page.screenshot({path:'.test-output/rc30-hit-failure.png'});console.error(selector,await l.evaluate(n=>({disabled:n.disabled,rect:n.getBoundingClientRect().toJSON(),hit:document.elementFromPoint(n.getBoundingClientRect().x+n.clientWidth/2,n.getBoundingClientRect().y+n.clientHeight/2)?.outerHTML.slice(0,250)})));}
 assert.ok(await hit(),'Reachable touch target '+selector);await l.tap();
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
 // Ordinary commands own the shared writer until the navigation control is enabled again.
 // Fullscreen calls deliberately stay pending so the test can deliver their native callbacks.
 if(!['#ad-hint','#ad-continue','#next','#win-rv-bonus','#store-coin','#store-hint'].includes(selector))await page.locator('#pause:not([disabled])').waitFor({state:'attached'});
}
export async function episode(browser,url,seed,{width=320,height=568,protocol=3,banner=false,config={},video,clockInstall=false,now,realPerformance=false,denyExternal=false}={}){
 const context=await browser.newContext({viewport:{width,height},hasTouch:true,isMobile:true,timezoneId:'UTC',reducedMotion:'reduce',...(video?{recordVideo:{dir:video,size:{width,height}}}:{})});
 if(denyExternal)await context.route('**/*',route=>{const request=route.request().url();return request.startsWith(new URL(url).origin+'/')||request.startsWith('data:')||request.startsWith('blob:')?route.continue():route.abort();});
 let page, phase='context';
 const errors=[],failedRequests=[],httpErrors=[];
 try{
 page=await context.newPage();page.setDefaultTimeout(10000);
 page.on('pageerror',error=>errors.push(String(error)));
 page.on('requestfailed',request=>failedRequests.push({url:request.url(),error:request.failure()?.errorText}));
 page.on('response',response=>{if(response.status()>=400)httpErrors.push({url:response.url(),status:response.status()});});
 await page.exposeFunction('__rc30Resize',visible=>banner?page.setViewportSize({width,height:height-(visible?50:0)}):undefined);
 await context.addInitScript(({seed,protocol,config})=>{
  const key='crossmath.save.v1',journalKey='test.rc30.native',configKey='test.rc30.config';
  if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify(seed));
  if(!localStorage.getItem(configKey)){
   localStorage.setItem(configKey,JSON.stringify(config));
   if(config.legacyAdsNotice)localStorage.setItem('crossmath.ads-setup-dismissed','1');
  }
  const read=()=>JSON.parse(localStorage.getItem(journalKey)??'{"records":{},"calls":[],"acks":[],"admissions":0,"duplicates":0}');
  const write=j=>localStorage.setItem(journalKey,JSON.stringify(j));
  const control=()=>JSON.parse(localStorage.getItem(configKey));
  const listeners=new Map();let serial=0;
  let releaseWrite;
  if(config.layoutGate){
   // Fault injection: a native viewport change is applied but resize notifications arrive late.
   const OriginalObserver=window.ResizeObserver;
   window.ResizeObserver=class extends OriginalObserver{constructor(callback){super((entries,observer)=>{if(!control().holdLayout)callback(entries,observer);});}};
   const add=window.addEventListener,remove=window.removeEventListener,wrapped=new Map();
   window.addEventListener=function(type,listener,options){
    if(type==='resize'&&listener){const original=listener;listener=function(event){if(!control().holdLayout){if(typeof original==='function')original.call(this,event);else original.handleEvent(event);}};wrapped.set(original,listener);}
    return add.call(this,type,listener,options);
   };
   window.removeEventListener=function(type,listener,options){return remove.call(this,type,type==='resize'?(wrapped.get(listener)??listener):listener,options);};
  }
  const emit=(event,value)=>{for(const e of listeners.values())if(e.event===event)e.callback(value);};
  const receipt=r=>({id:r.id,profileId:r.profileId,outcome:r.outcome});
  const c=window.rc30={journal:read,config:control,live:null,events:[],haptics:[],windowPaint:[],windowTrace:[],analytics:[],reminderRequests:0,
   writeHeld:()=>!!releaseWrite,
   releaseWrite:()=>releaseWrite?.(),
   nativeEvent:emit,
   fullscreenListeners:()=>[...listeners.values()].filter(e=>['fullscreenOpened','fullscreenClosed'].includes(e.event)).length,
   terminal(result='shown',evidence){
    const live=c.live;if(!live)throw Error('No scripted presentation');
    const j=read(),r=live.rewarded?j.records[live.options.id]:null;
    if(r){r.closed=true;r.outcome??=result==='failed'?'failed':'cancelled';r.acked=false;write(j);emit('rewardSettled',receipt(r));}
    c.retired=live;c.live=null;emit('fullscreenClosed',{presentationId:live.options.presentationId,result,...(evidence?{evidence}:{})});
   },
   lateReply:payload=>c.retired?.resolve(payload),
   configure:values=>localStorage.setItem(configKey,JSON.stringify({...control(),...values})),
   background:active=>emit('appStateChange',{isActive:active}),back:()=>emit('backButton',{canGoBack:false}),
   finish(outcome='earned'){
    const j=read(),live=c.live,r=live?.rewarded?j.records[live.options.id]:null;
    if(r){r.phase='admitted';r.closed=true;if(outcome){r.outcome=outcome;r.acked=false;}}write(j);
    if(r?.outcome)emit('rewardSettled',receipt(r));
    if(live){c.live=null;emit('fullscreenClosed',{presentationId:live.options.presentationId,result:'shown'});live.resolve({result:'shown'});}
   },
   lateEarn(id){const j=read(),r=j.records[id];if(!r||r.phase!=='admitted')throw Error('Never admitted');r.outcome='earned';r.acked=false;r.closed=true;write(j);emit('rewardSettled',receipt(r));},
   replay(id){const r=read().records[id];if(r?.outcome)emit('rewardSettled',receipt(r));},
   duplicate(id){const r=read().records[id];return window.Capacitor.nativePromise('CrossmathAds','showRewarded',{...r,startBefore:Date.now()+1000});},
  };
  for(const type of ['pointerdown','pointerup','pointercancel','click'])document.addEventListener(type,e=>{c.events.push({type,target:e.target.id||e.target.className,x:e.clientX,y:e.clientY});if(c.events.length>30)c.events.shift();},true);
  function status(){return {protocolVersion:protocol,rewarded:!control().offline,interstitial:!control().offline,banner:!control().offline,rewardKinds:['hint','continue',...(control().commerce?['win-bonus','store-hint','store-coin']:[])]};}
  const methods=['availability','pendingRewards','acknowledge','showRewarded','showInterstitial','cancelUnopened','reconcileReward','setBanner',...(config.commerce?['setInlineBanner']:[])];
  window.androidBridge={};window.Capacitor={
   PluginHeaders:[{name:'CrossmathWindow',methods:['prepareDesk','paintDesk','layout','qaTrace'].map(name=>({name,rtype:'promise'}))},{name:'CrossmathHaptics',methods:['configure','pulse'].map(name=>({name,rtype:'promise'}))},{name:'CrossmathAds',methods:[...methods.map(name=>({name,rtype:'promise'})),{name:'addListener'},{name:'removeListener'}]},
    ...(config.analytics?[{name:'CrossmathAnalytics',methods:['configuration','setConsent','report'].map(name=>({name,rtype:'promise'}))}]:[]),
    ...(config.reminder?[{name:'CrossmathReminder',methods:[...['initialEntry','requestPermission'].map(name=>({name,rtype:'promise'})),{name:'addListener'},{name:'removeListener'}]}]:[]),
    {name:'GameStorage',methods:['get','set','remove','list','compareAndSet'].map(name=>({name,rtype:'promise'}))},
    {name:'App',methods:[{name:'addListener'},{name:'removeListener'},...['getState','minimizeApp'].map(name=>({name,rtype:'promise'}))]}],
   nativeCallback(plugin,method,options,callback){const id=String(++serial);if(method==='addListener')listeners.set(id,{event:options.eventName,callback});if(method==='removeListener')listeners.delete(options.callbackId);return id;},
   async nativePromise(plugin,method,options){
    if(plugin==='CrossmathWindow'){
     if(method==='prepareDesk')return;
     if(method==='layout')return {top:config.nativeTop??0,qa:!!config.windowTrace};
     if(method==='qaTrace'){c.windowTrace.push(options);return;}
     c.windowPaint.push(options);return;
    }
    if(plugin==='CrossmathAnalytics'){
     const analyticsState=()=>{const cfg=control();const allowed=cfg.analytics==='store'?!!cfg.analyticsAllowed:false;const channel=cfg.analytics==='test'?'test':allowed?'production':'disabled';return {channel,allowed,health:channel==='disabled'?'off':'ready',generation:cfg.analyticsGeneration??1};};
     if(method==='configuration'){if(control().analyticsFailQuery)throw Error('Injected analytics query failure');return analyticsState();}
     if(method==='setConsent'){
      if(control().analytics!=='store'||control().analyticsFailChoice)throw Error('Injected analytics choice failure');
      c.configure({analyticsAllowed:!!options.allowed,analyticsGeneration:(control().analyticsGeneration??1)+1});return analyticsState();
     }
     if(method==='report'){const state=analyticsState();if(state.channel==='disabled'||state.generation!==options.generation)throw Error('Unavailable');c.analytics.push(options.event);return;}
    }
    if(plugin==='CrossmathReminder'){
     if(method==='initialEntry'){
      const cfg=control(),open=Boolean(cfg.dailyEntry);if(open)c.configure({dailyEntry:false});return {open};
     }
     if(method==='requestPermission'){c.reminderRequests++;return {granted:control().reminder==='granted'};}
    }
    if(plugin==='CrossmathHaptics'){c.haptics.push({method,options,at:performance.now()});return {accepted:true};}
    if(plugin==='GameStorage'){
     if(method==='compareAndSet'){
      if(control().holdWrite&&options.puts.some(entry=>entry.key===key)){
       c.configure({holdWrite:false});
       await new Promise(resolve=>{releaseWrite=resolve;});releaseWrite=undefined;
      }
      for(const [key,value] of Object.entries(options.expected))if(localStorage.getItem(key)!==value)return {applied:false};
      for(const entry of options.puts)localStorage.setItem(entry.key,entry.value);
      for(const key of options.remove)localStorage.removeItem(key);
      return {applied:true};
     }
     if(method==='get')return {value:localStorage.getItem(options.key)};
     if(method==='set')localStorage.setItem(options.key,options.value);
     if(method==='remove')localStorage.removeItem(options.key);if(method==='list')return {keys:Object.keys(localStorage).filter(k=>k.startsWith(options.prefix))};return;
    }
    if(method==='removeListener'){listeners.delete(options.callbackId);return;}
    if(plugin==='App'){if(method==='getState')return {isActive:true};return;}
    const j=read(),cfg=control();
    if(method==='availability')return status();
    if(method==='pendingRewards')return {receipts:Object.values(j.records).filter(r=>r.outcome&&!r.acked).map(receipt)};
    if(method==='acknowledge'){
     j.acks.push(options);const r=j.records[options.id];
     if(cfg.ack==='reject-before'){write(j);throw Error('Injected ACK failure before commit');}
     if(r?.outcome===options.outcome)r.acked=true;write(j);
     if(cfg.ack==='lost-reply')return new Promise(()=>{});return;
    }
    if(method==='reconcileReward'){
     if(cfg.proof==='reject')throw Error('Injected proof transport failure');
     let r=j.records[options.id];
     if(r&&r.profileId!==options.profileId)throw Error('Wrong profile');
     if(!r||r.phase==='prepared'){
      r=j.records[options.id]={...options,phase:'closed',outcome:'cancelled',acked:false,closed:true};write(j);
      return {state:'closed',receipt:receipt(r)};
     }
     if(r.outcome)return {state:'closed',receipt:receipt(r)};
     return {state:c.live?.options.id===r.id?'opened':'unknown'};
    }
    if(method==='cancelUnopened')return {state:c.live?'opened':'closed'};
    if(method==='setInlineBanner'){j.calls.push({format:'inline',...options});write(j);return;}
    if(method==='setBanner'){j.calls.push({format:'banner',visible:options.visible});write(j);await window.__rc30Resize(options.visible);return;}
    const rewarded=method==='showRewarded';j.calls.push({format:rewarded?'rewarded':'interstitial',id:options.id,...(options.kind?{kind:options.kind}:{})});
    if(rewarded){
     const entry=JSON.parse(localStorage.getItem(key)).ads.requests[options.id];
     if(!entry||entry.request.profileId!==options.profileId)throw Error('Show before durable game reservation');
     if(j.records[options.id]){j.duplicates++;write(j);return {result:'unavailable'};}
    }
    write(j);
    if(cfg.show==='reject-before-prepare')throw Error('Injected dispatch transport failure');
    if(rewarded){j.records[options.id]={...options,phase:'prepared',acked:false};write(j);}
    if(cfg.show==='hold-prepared')return new Promise(()=>{});
    if(Date.now()>=options.startBefore||cfg.offline)return {result:'unavailable'};
    if(rewarded)j.records[options.id].phase='admitted';j.admissions++;write(j);
    emit('fullscreenOpened',{presentationId:options.presentationId});
    return new Promise((resolve,reject)=>{c.live={options,resolve,rewarded};if(cfg.show==='reject-after-open')reject(Error('Injected lost reply after admission'));});
   },
  };
 },{seed,protocol,config});
 if(clockInstall)await page.clock.install({time:new Date(now??seed.meta.effectiveDay+'T12:00:00Z')});
 else if(realPerformance)await context.addInitScript(value=>{const RealDate=Date;class CalendarDate extends RealDate{constructor(...args){super(...(args.length?args:[value]));}static now(){return value;}}window.Date=CalendarDate;},Date.parse(now??seed.meta.effectiveDay+'T12:00:00Z'));
 else await page.clock.setFixedTime(new Date(now??seed.meta.effectiveDay+'T12:00:00Z'));
 phase='DOMContentLoaded';
 const navigation=await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});
 assert.ok(navigation?.ok(),'Game URL returned HTTP '+(navigation?.status()??'no response'));
 phase='ready';await ready(page);return {page,context};
 }catch(error){
  try{
   await mkdir('.test-output/web-startup',{recursive:true});
   const folder=await mkdtemp('.test-output/web-startup/failure-');
   const state=await page?.locator('html').evaluate(node=>({state:node.dataset.state,cover:document.querySelector('#startup')?.textContent?.trim().slice(0,400),coverHidden:document.querySelector('#startup')?.hasAttribute('hidden')}),null,{timeout:2000}).catch(()=>undefined);
   await writeFile(folder+'/report.json',JSON.stringify({phase,url:page?.url()||url,error:String(error),errors,failedRequests,httpErrors,state},null,2));
   if(page)await page.screenshot({path:folder+'/failure.png',timeout:4000}).catch(()=>undefined);
  }catch(diagnosticError){
   console.error('Could not write browser startup diagnostics',diagnosticError);
  }finally{await context.close().catch(()=>undefined);}
  throw error;
 }
}
