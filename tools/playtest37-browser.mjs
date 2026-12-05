import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {serve,episode,tap,save,ready} from './qa/rc30-harness.mjs';
import {capture38} from './qa/capture38.mjs';
const out='.test-output/playtest37';await mkdir(out,{recursive:true});
const modules=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave,decodeSave,rankThreshold}=await modules.ssrLoadModule('/src/app/model.ts');
const {GameSession}=await modules.ssrLoadModule('/src/app/session.ts');
const {SaveRepository}=await modules.ssrLoadModule('/src/app/saveRepository.ts');
const {getPuzzle}=await modules.ssrLoadModule('/src/content/catalog.ts');
const {campaignRoute}=await modules.ssrLoadModule('/src/content/campaign47.ts');
const {createAttempt}=await modules.ssrLoadModule('/src/core/engine.ts');
const fixtures=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8')).fixtures;
const rich=JSON.parse(await readFile('.test-output/league22/rich-wins.json','utf8'));
const answers={...JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json','utf8')),...JSON.parse(await readFile('docs/spec/product/content_v2/author_solutions.json','utf8')),...JSON.parse(await readFile('src/content/expansionAnswers.json','utf8'))};
const map=JSON.parse(await readFile('docs/acceptance/release29/content-map.json','utf8')),extra=JSON.parse(await readFile('docs/experiments/content03/author_solutions.json','utf8'));for(const row of map)answers[row.product]=extra[row.source];
let serial=0;
async function sessionFor(seed,now=seed.meta.effectiveDay+'T12:00:00Z'){
 const kv=new Map([['crossmath.save.v1',JSON.stringify(seed)]]),repo=new SaveRepository({getItem:async k=>kv.get(k)??null,setItem:async(k,v)=>{kv.set(k,v);},removeItem:async k=>{kv.delete(k);}},()=>structuredClone(seed));
 const session=new GameSession(await repo.load(),repo,()=>`p37-${++serial}`,()=>now);await session.restore();return session;
}
function remaining(seed){const p=getPuzzle(seed.attempt.puzzleId),used=new Set(Object.values(seed.attempt.placements));return p.cells.filter(c=>c.given===undefined&&!seed.attempt.placements[c.id]).map(c=>{const i=p.tray.findIndex((n,i)=>n===answers[p.puzzleId].answer[c.id]&&!used.has('t'+i));assert.ok(i>=0);used.add('t'+i);return {type:'PlaceFromTray',tokenId:'t'+i,cellId:c.id};});}
async function nearSession(session){const actions=remaining(session.state);assert.ok(actions.length);for(const action of actions.slice(0,-1))assert.equal((await session.command(action,0)).outcome,'applied');return {seed:structuredClone(session.state),last:actions.at(-1)};}
async function near(seed,now){return {...await nearSession(await sessionFor(seed,now)),now:now??seed.meta.effectiveDay+'T12:00:00Z'};}
async function win(session){const q=await nearSession(session);await session.command(q.last,0);assert.ok(session.state.result);}
const base=createSave('p37-first','2026-11-28T12:00:00Z','UTC','first37');
const first=await near(base);
const exceptionalSeed=structuredClone(rich.find(r=>r.milestone===3).save);exceptionalSeed.profile.xp=rankThreshold(exceptionalSeed.profile.rank)-1;
let exceptional,sameLeague;
for(let minute=9*60;minute<=23*60;minute+=15){
 const now=`2026-11-23T${String(Math.floor(minute/60)).padStart(2,'0')}:${String(minute%60).padStart(2,'0')}:00Z`,s=await sessionFor(exceptionalSeed,now),q=await nearSession(s);await s.command(q.last,0);const l=s.state.result.league;
 if(l?.fromPlace>l?.toPlace&&!exceptional)exceptional={...q,now};
 if(l?.fromPlace===l?.toPlace&&!sameLeague)sameLeague={...q,now};
 if(exceptional&&sameLeague)break;
}
assert.ok(exceptional,'Actual immutable League schedule has a real rise sample');assert.ok(sameLeague,'Actual schedule also has a same-place sample');
const questSession=await sessionFor({...structuredClone(fixtures['after-15']),meta:{...structuredClone(fixtures['after-15'].meta),screen:'play'}});
let fullSet;
for(let n=0;n<30&&!fullSet;n++){
 const index=questSession.state.meta.quests?.slots.findIndex(s=>!s.paid);assert.ok(index>=0);assert.equal(await questSession.openQuest(index,true),'opened');const q=await nearSession(questSession);await questSession.command(q.last,0);
 if(questSession.state.result?.setCoins)fullSet={...q,now:q.seed.meta.effectiveDay+'T12:00:00Z'};else await questSession.next();
}
assert.ok(fullSet,'Actual last quest claims the full-set receipt');
const finishSession=await sessionFor({...structuredClone(fixtures['after-228']),meta:{...structuredClone(fixtures['after-228'].meta),screen:'play'}});
await finishSession.restore(true,true);
const finishSeed=structuredClone(finishSession.state),finishRoute=campaignRoute(finishSeed);
assert.equal(finishRoute.length,600);
finishSeed.profile.campaignCursor=finishRoute.length-1;
finishSeed.profile.solvedIds=[...new Set([...finishSeed.profile.solvedIds,...finishRoute.slice(0,-1)])];
finishSeed.attempt=createAttempt(getPuzzle(finishRoute.at(-1)), 'p37-campaign-finish');
finishSeed.result=null;
const campaignFinish=await near(finishSeed);
const repeatSession=await sessionFor(first.seed);await repeatSession.command(first.last,0);await repeatSession.restart();const repeat={...await nearSession(repeatSession),now:first.now};
const daily=await near(fixtures['trophy-before']),archived=await near(fixtures['past-trophy-before']);
const instrument=await near(rich.find(r=>r.milestone===228).save);
const plain=await serve(),before=await serve('../rc30-baselines/rc533/artifact-web'),browser=await chromium.launch();
const rows=[],errors=[];let passed=false,currentCase;
async function open(q,options={}){
 const seed=structuredClone(q.seed);Object.assign(seed.settings,{sound:false,vibration:false,reducedMotion:false},options.settings??{});
 const ep=await episode(browser,plain.url,decodeSave(seed),{width:390,height:844,now:q.now,...options});ep.page.on('pageerror',e=>errors.push(e.message));await ep.page.emulateMedia({reducedMotion:seed.settings.reducedMotion?'reduce':'no-preference'});await ep.page.evaluate(()=>document.fonts.ready);return ep;
}
async function trace(page){await page.evaluate(()=>{
 let order=0;window.result37={stages:[],wallet:[],frames:[],cues:[],ends:[],writes:0,commit:undefined};document.addEventListener('crossmath-result-cue',e=>window.result37.cues.push({...e.detail,at:performance.now(),order:++order}));document.addEventListener('crossmath-result-end',e=>window.result37.ends.push({...e.detail,at:performance.now()}));let lastStage,lastWallet;
 const original=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='crossmath.save.v1'){const s=JSON.parse(v);window.result37.writes++;if(s.result&&!JSON.parse(localStorage.getItem(k)||'null')?.result)window.result37.commit=performance.now();}return original.call(this,k,v);};
 const step=()=>{const r=document.getElementById('result'),stage=r.dataset.stage,value=document.getElementById('wallet-value').textContent,at=performance.now();if(stage!==lastStage){window.result37.stages.push({stage,at});lastStage=stage;}if(value!==lastWallet){window.result37.wallet.push({value,at,stage,order:++order});lastWallet=value;}
 window.result37.frames.push({at,stage,wallet:value,chips:document.querySelectorAll('.result-chip').length,aria:document.getElementById('wallet').getAttribute('aria-label')});if(window.result37.frames.length<400)requestAnimationFrame(step);};requestAnimationFrame(step);
 });}
async function finalMove(page,q){await tap(page,`[data-token="${q.last.tokenId}"]`);await tap(page,`#board [data-cell="${q.last.cellId}"]`);}
async function geometry(page){return page.evaluate(()=>{
 const r=id=>{const b=document.getElementById(id).getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height,bottom:b.bottom};};
 const ids=['screen-header','wallet','rank','xp','result','result-body','result-actions','next','result-home','result-main','result-replay'],rect=Object.fromEntries(ids.map(id=>[id,r(id)]));
 const controls=['next','result-home','result-main','result-replay'].filter(id=>!document.getElementById(id).hidden).map(id=>{const e=document.getElementById(id),b=e.getBoundingClientRect();return {id,...r(id),disabled:e.disabled,hit:e.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2))};});
 return {rect,controls,viewport:[innerWidth,innerHeight],rootWidth:document.documentElement.scrollWidth,bodyScroll:document.getElementById('result-body').scrollHeight,bodyHeight:document.getElementById('result-body').clientHeight};
 });}
function validGeometry(g){assert.ok(g.rect.result.y>=g.rect['screen-header'].bottom-1);assert.ok(Math.abs(g.rect.result.bottom-g.viewport[1])<=1,'Dim covers the whole safe play viewport');assert.ok(g.rootWidth<=g.viewport[0]+1);assert.ok(g.controls.length>=2);for(const b of g.controls)assert.ok(b.h>=(['next','result-home'].includes(b.id)?48:44)&&b.w>=44&&b.y>=0&&b.bottom<=g.viewport[1]+1&&(b.disabled||b.hit),JSON.stringify({b,g}));}
async function settled(page){await page.waitForFunction(()=>document.getElementById('result').dataset.stage==='settled'&&!document.getElementById('result').hidden);}
try{
 // Exact old APK UI gives the before image; no new decoder substitutes its executable.
 {
  const ep=await episode(browser,before.url,first.seed,{width:390,height:844,now:first.now});await finalMove(ep.page,first);await ep.page.screenshot({path:out+'/before-533.png'});await ep.context.close();
 }
 for(const[width,height]of[[320,480],[360,640],[390,844],[412,915]])for(const language of ['ru','en'])for(const theme of ['light','dark'])for(const reducedMotion of [false,true])for(const banner of [false,true]){
  const key=`${width}x${height}-${language}-${theme}-${reducedMotion?'reduced':'normal'}-${banner?'banner':'plain'}`,record=key==='390x844-ru-light-normal-plain';
  const withAudio=record&&process.env.PT38_RESULT_CAPTURE==='1';
  const ep=await open(first,{width,height,banner,settings:{language,theme,reducedMotion,...(withAudio?{sound:true,vibration:true}:{})},...(record?{video:out}:{}),...(withAudio?{realPerformance:true}:{})}),p=ep.page;
  if(withAudio)await p.waitForTimeout(250);const stopAudio=withAudio?await capture38(p,`${out}/audio38-normal`):undefined;
  const beforeSave=await save(p);await trace(p);await finalMove(p,first);await p.locator('#result:visible').waitFor();if(banner)await p.waitForFunction(h=>innerHeight===h,height-50);const arrival=await geometry(p);validGeometry(arrival);const committed=await save(p);
  assert.equal(committed.profile.coins,beforeSave.profile.coins+committed.result.coins);assert.equal(await p.locator('#result-details summary').count(),0);
  await settled(p);const end=await geometry(p);validGeometry(end);assert.deepEqual(end.rect['result-actions'],arrival.rect['result-actions'],'Footer stays stationary');assert.equal(await p.locator('#wallet-value').textContent(),String(committed.profile.coins));assert.equal(await p.locator('#xp').getAttribute('aria-valuenow'),String(committed.profile.xp));
  if(stopAudio)await stopAudio();
  const t=await p.evaluate(()=>window.result37);currentCase={kind:'layout',key,arrival,end,receipt:committed.result,trace:t};assert.ok(t.frames.length>2);assert.ok(Math.max(...t.frames.map(f=>f.chips))<=12);assert.ok(t.frames.every(f=>f.chips>=0));
  if(!banner&&!reducedMotion){const firstArrival=t.cues.find(c=>c.key==='coin-arrival');assert.ok(firstArrival,'An actual arrival owns the normal wallet projection');assert.ok(firstArrival.at-t.commit>=600,'Flight starts after admission and cannot arrive before its physical travel');assert.ok(t.wallet.filter(x=>Number(x.value)>beforeSave.profile.coins).every(x=>x.order>firstArrival.order),'Counter changes only after the real arrival callback, independent of a late observer frame');}
  if(reducedMotion)assert.ok(t.frames.every(f=>f.chips===0));
  await p.screenshot({path:out+'/'+key+'.png'});rows.push(currentCase);currentCase=undefined;const video=p.video();await ep.context.close();if(record){await video.saveAs(out+'/normal-win-1x.webm');await video.delete();}
 }
 const receipts=[['rank-league-part-unlock',exceptional],['same-place',sameLeague],['quest-set',fullSet],['daily-trophy',daily],['archived-daily',archived],['instrument',instrument],['campaign-finish',campaignFinish],['repeat-zero',repeat],['help-paid-win',first]];
 for(const[name,q]of receipts){
  const withAudio=process.env.PT38_RESULT_CAPTURE==='1'&&name==='rank-league-part-unlock';
  const ep=await open(q,{...(name==='rank-league-part-unlock'?{video:out}:{}),...(withAudio?{settings:{sound:true,vibration:true},realPerformance:true}:{})}),p=ep.page;
  if(withAudio)await p.waitForTimeout(250);const stopAudio=withAudio?await capture38(p,`${out}/audio38-${name}`):undefined;await trace(p);const prev=await save(p);if(name==='help-paid-win'){await tap(p,'#help');await p.locator('#help-dialog [data-help-kind="reveal"]:enabled').waitFor();await tap(p,'#help-dialog [data-help-kind="reveal"]:enabled');}else await finalMove(p,q);await p.locator('#result:visible').waitFor();
  const reward=(await save(p)).result;
  for(const stage of ['coins','xp','rank','league','award']){if(await p.locator('#result').getAttribute('data-stage')==='settled')break;const expect=name==='rank-league-part-unlock'||stage==='coins';if(stage==='rank'){if(!reward.rankUps)continue;await p.waitForFunction(rank=>document.getElementById('result').dataset.stage==='settled'||document.getElementById('rank-label').textContent.includes(String(rank)),(await save(p)).profile.rank);}else if(expect)await p.waitForFunction(stage=>['settled',stage].includes(document.getElementById('result').dataset.stage),stage);await p.screenshot({path:`${out}/${name}-${stage}.png`});}
  await settled(p);const final=await save(p);const debit=Object.entries(final.helpReceipts).filter(([id,r])=>!prev.helpReceipts[id]&&r.outcome==='applied').reduce((n,[,r])=>n+r.costCoins,0);assert.equal(final.profile.coins,prev.profile.coins-debit+reward.coins);if(name==='help-paid-win')assert.ok(debit>0);assert.equal(await p.locator('#wallet-value').textContent(),String(final.profile.coins));validGeometry(await geometry(p));
  if(name==='rank-league-part-unlock'){assert.ok(reward.rankUps&&reward.fragments&&reward.unlockedModes.length);assert.ok(reward.league.fromPlace>reward.league.toPlace);}
  if(name==='same-place')assert.equal(reward.league.fromPlace,reward.league.toPlace);
  if(name==='quest-set')assert.ok(reward.taskCoins&&reward.setCoins);
  if(name==='daily-trophy'||name==='archived-daily')assert.ok(reward.dailyTrophyMonth&&reward.dailyCoins);
  if(name==='instrument')assert.ok(reward.cardCoins&&reward.fragments);
  if(name==='campaign-finish'){assert.ok(reward.campaignFinished);assert.equal(await p.locator('#next').isHidden(),true);}
  if(name==='repeat-zero'){assert.equal(reward.coins,0);assert.equal(reward.xp,0);assert.equal(await p.locator('#result-no-reward').isVisible(),true);}
  if(stopAudio)await stopAudio();
  await p.screenshot({path:`${out}/${name}-final.png`});const traceData=await p.evaluate(()=>window.result37);assert.equal(traceData.stages.filter(s=>s.stage==='board-win').length,1);assert.equal(new Set(traceData.cues.map(c=>c.key+':'+c.generation)).size,traceData.cues.length,'Once-only cue keys');assert.equal(new Set(traceData.cues.map(c=>c.generation)).size,1,'One presentation generation');assert.ok(traceData.ends.at(-1).at-traceData.commit<=3700,'Exceptional sequence stays bounded');assert.equal(traceData.frames.at(-1).chips,0);await p.waitForTimeout(100);assert.deepEqual(await save(p),final,'Presentation never writes/grants');
  await p.reload();await ready(p);await p.waitForTimeout(100);assert.equal(await p.locator('#result').getAttribute('data-stage'),'settled');assert.equal(await p.locator('.result-chip').count(),0);assert.deepEqual((await save(p)).profile,final.profile);rows.push({kind:'receipt',name,receipt:reward,trace:traceData});const video=p.video();await ep.context.close();if(name==='rank-league-part-unlock'){await video.saveAs(out+'/rank-league-rare-1x.webm');await video.delete();}
 }
 // Real primary/secondary/replay activation at entrance, in flight and during rank/rare.
 for(const action of ['next','result-main','result-replay'])for(const stage of ['entrance','coins','xp','rank','league','award']){
  const q=exceptional,ep=await open(q),p=ep.page;await finalMove(p,q);if(stage==='rank')await p.waitForFunction(()=>document.getElementById('result').dataset.stage==='xp'&&document.getElementById('rank-label').textContent.includes('2'));else await p.waitForFunction(stage=>document.getElementById('result').dataset.stage===stage,stage);const won=await save(p);await tap(p,'#'+action);await p.waitForTimeout(350);const after=await save(p);assert.equal(after.profile.coins,won.profile.coins);assert.equal(await p.locator('.result-chip').count(),0);
  assert.equal(after.meta.screen,action==='result-main'?'home':'play');if(action!=='result-main')assert.notEqual(after.attempt.id,won.attempt.id);await p.waitForTimeout(100);assert.equal(await p.locator('.result-chip').count(),0);rows.push({kind:'interrupt',action,stage});await ep.context.close();
 }
 // Old optional receipts, prior period, quarantine and already-counted replay.
 const completedSession=await sessionFor(exceptional.seed,exceptional.now);await completedSession.command(exceptional.last,0);const completed=structuredClone(completedSession.state);
 const oldWeek=await sessionFor(completed,'2026-11-30T12:00:00Z');await oldWeek.enterLeague();oldWeek.state.meta.screen='play';
 const missing=structuredClone(completed);for(const key of ['fromPoints','toPoints','fromPlace','toPlace','gap','autoJoined','observedPlace'])delete missing.result.league[key];
 const quarantined=structuredClone(completed);quarantined.league.active.planHash=-1;
 await completedSession.restart();await win(completedSession);const counted=structuredClone(completedSession.state);
 for(const[name,input,now]of [['previous-week',oldWeek.state,'2026-11-30T12:00:00Z'],['old-fields',missing,exceptional.now],['quarantine',quarantined,exceptional.now],['already-counted',counted,exceptional.now]]){
  const seed=decodeSave(structuredClone(input));seed.meta.screen='play';const ep=await open({seed,now}),p=ep.page;await settled(p);assert.equal(await p.locator('.result-chip').count(),0);validGeometry(await geometry(p));
  if(name==='previous-week'){assert.notEqual(seed.league.active.id,seed.result.league.weekId);assert.match(await p.locator('#result-league-gain').textContent(),new RegExp('\\+'+seed.result.league.points));assert.equal(await p.locator('.result-league-period').count(),0);}
  if(name==='old-fields'){assert.equal(await p.locator('#result-league-score').count(),0);assert.equal(await p.locator('#result-league-place').textContent(),'');}
  if(name==='quarantine')assert.equal(await p.locator('#league-result').isHidden(),true);
  if(name==='already-counted'){assert.equal(seed.result.league?.points??0,0);if(seed.result.league)assert.doesNotMatch(await p.locator('#league-result').innerText(),/\+\d/);}
  await p.screenshot({path:out+'/'+name+'.png'});assert.deepEqual((await save(p)).profile,seed.profile);rows.push({kind:'settled-league',name});await ep.context.close();
 }
 for(const fault of ['background','back','resize','missing-target']){
  const ep=await open(exceptional),p=ep.page;await finalMove(p,exceptional);await p.waitForFunction(()=>document.getElementById('result').dataset.stage==='coins');const won=await save(p);
  if(fault==='background'){await p.evaluate(()=>window.rc30.background(false));await settled(p);await p.evaluate(()=>window.rc30.background(true));}
  if(fault==='back'){await p.evaluate(()=>window.rc30.back());await p.locator('#pause-dialog[open]').waitFor();await tap(p,'#resume');}
  if(fault==='resize')await p.setViewportSize({width:390,height:780});
  if(fault==='missing-target'){await p.locator('#xp').evaluate(e=>e.hidden=true);await settled(p);await p.locator('#xp').evaluate(e=>e.hidden=false);}
  await settled(p);await p.waitForTimeout(150);assert.equal(await p.locator('.result-chip').count(),0);assert.equal(await p.locator('#wallet-value').textContent(),String(won.profile.coins));assert.deepEqual((await save(p)).profile,won.profile);validGeometry(await geometry(p));rows.push({kind:'lifecycle',fault});await ep.context.close();
 }
 // A failed primary never admits victory; a lost acknowledgement reloads settled.
 for(const fault of ['before','lost-ack','lost-ack-unreadable']){
  const ep=await open(first),p=ep.page;await trace(p);const prev=await save(p);await tap(p,`[data-token="${first.last.tokenId}"]`);
  await p.evaluate(fault=>{const original=window.Capacitor.nativePromise;let once=true,unknown=false;window.Capacitor.nativePromise=async function(plugin,method,options){if(unknown&&plugin==='GameStorage'&&method==='get'&&options.key==='crossmath.save.v1')throw Error('PT37 durable root temporarily unreadable');const winning=plugin==='GameStorage'&&method==='compareAndSet'&&options.puts?.some(p=>p.key==='crossmath.save.v1'&&JSON.parse(p.value).result);if(once&&winning){once=false;if(fault==='before')throw Error('PT37 failed primary');await original.call(this,plugin,method,options);unknown=fault==='lost-ack-unreadable';throw Error('PT37 lost ACK');}return original.call(this,plugin,method,options);};},fault);
  await p.locator(`#board [data-cell="${first.last.cellId}"]`).tap();if(fault==='lost-ack'){await p.locator('#result:visible').waitFor();await settled(p);assert.equal(await p.locator('#save-error').isHidden(),true,'Exact durable read confirms the lost-ACK write');}else{await p.locator('#save-error:visible').waitFor();assert.equal(await p.locator('#result').isHidden(),true);assert.equal(await p.locator('.result-chip').count(),0);}
  if(fault==='before'){assert.deepEqual((await save(p)).profile,prev.profile);await p.locator('#retry').tap();await p.locator('#result:visible').waitFor();await settled(p);}else{await p.reload();await ready(p);assert.equal(await p.locator('#result').getAttribute('data-stage'),'settled');}
  const after=await save(p);assert.equal(after.profile.coins,prev.profile.coins+after.result.coins);await p.reload();await ready(p);assert.deepEqual((await save(p)).profile,after.profile);rows.push({kind:'write-fault',fault,receipt:after.result});await ep.context.close();
 }
 assert.equal(rows.filter(r=>r.kind==='layout').length,64);assert.equal(rows.filter(r=>r.kind==='receipt').length,9);assert.equal(rows.filter(r=>r.kind==='interrupt').length,18);assert.equal(rows.filter(r=>r.kind==='write-fault').length,3);assert.equal(rows.filter(r=>r.kind==='settled-league').length,4);assert.equal(rows.filter(r=>r.kind==='lifecycle').length,4);assert.equal(rows.length,102);assert.deepEqual(errors,[]);passed=true;
}finally{await writeFile(out+'/report.json',JSON.stringify({status:passed?'PASS':'FAIL',rows,errors,...(!passed?{currentCase}:{}),scope:'Actual packaged Chromium trusted touch and real atomic settlement from labelled valid model preconditions; same-signer533 executable baseline; no physical phone claim'},null,2));await browser.close();plain.close();before.close();await modules.close();}
console.log('P1-02 browser PASS · 102 states/receipts/interruptions, arrival counters, rank remainder, sticky footer and no duplicate grant');
