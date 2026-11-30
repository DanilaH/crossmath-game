import assert from 'node:assert/strict';
import {createServer} from 'vite';import {chromium} from '@playwright/test';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {serve,episode,tap,save,ready} from './qa/rc30-harness.mjs';
const out='.test-output/playtest41';await mkdir(out,{recursive:true});
const stamp=JSON.parse(await readFile('dist/native-build.json','utf8'));assert.equal(stamp.releaseCandidate,true);assert.equal(stamp.contentLab,false);
const modules=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave,decodeSave}=await modules.ssrLoadModule('/src/app/model.ts'),{getPuzzle,boards,config}=await modules.ssrLoadModule('/src/content/catalog.ts');
const {GameSession}=await modules.ssrLoadModule('/src/app/session.ts'),{SaveRepository}=await modules.ssrLoadModule('/src/app/saveRepository.ts');
const baseline=JSON.parse(await readFile('docs/acceptance/playtest41/baseline-inputs.json','utf8'));
const answers={...JSON.parse(await readFile('docs/spec/product/content_v2/author_solutions.json','utf8')),...JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json','utf8'))};
const rank=baseline.cases.find(c=>c.name==='rank-league-rare'),trophy=baseline.cases.find(c=>c.name==='monthly-trophy');
// A normal second win: first badge already paid; no manufactured reward receipt.
const normalNow='2026-11-30T12:00:00Z',normalSeed=createSave('qa41-normal',normalNow,'UTC','qa41-normal-attempt'),normalData=new Map();
const normalRepo=new SaveRepository({getItem:async k=>normalData.get(k)??null,setItem:async(k,v)=>{normalData.set(k,v);},removeItem:async k=>{normalData.delete(k);}},()=>normalSeed);
let sequence=0;const normal=new GameSession(await normalRepo.load(),normalRepo,()=>`qa41-normal-${++sequence}`,()=>normalNow);await normal.restore();await normal.command({type:'PlaceFromTray',tokenId:'t0',cellId:2});assert.equal(await normal.next(),true);
const normalBoard=getPuzzle(normal.state.attempt.puzzleId),normalUsed=new Set(Object.values(normal.state.attempt.placements)),normalMoves=normalBoard.cells.filter(c=>c.given===undefined&&!normal.state.attempt.placements[c.id]).map(c=>{const i=normalBoard.tray.findIndex((v,i)=>v===answers[normalBoard.puzzleId].answer[c.id]&&!normalUsed.has('t'+i));assert.ok(i>=0);normalUsed.add('t'+i);return {type:'PlaceFromTray',tokenId:'t'+i,cellId:c.id};});
for(const action of normalMoves.slice(0,-1))await normal.command(action);
const ordinary={name:'ordinary',seed:structuredClone(normal.state),last:normalMoves.at(-1),now:normalNow};
const combined=structuredClone(trophy);combined.name='combined-goal-part-trophy-badge';const s=combined.seed;
s.profile.solvedIds=boards.filter(b=>b.puzzleId!==s.attempt.puzzleId).slice(0,32).map(b=>b.puzzleId);s.profile.fragments=8;s.profile.paidCardIds=config.cards.slice(0,2).map(c=>c.id);
s.meta.setReceipts=['2026-11-20','2026-11-21'];delete s.career.achievements.set3;
const set=s.meta.quests;set.slots[0].progress=1;set.slots[0].paid=false;for(const slot of set.slots.slice(1)){slot.progress=slot.target;slot.paid=true;}
s.meta.slotReceipts=s.meta.slotReceipts.filter(k=>!k.startsWith(set.dayKey+':'));s.meta.slotReceipts.push(set.dayKey+':1',set.dayKey+':2');s.meta.contributedIds=s.meta.contributedIds.filter(id=>id!==s.attempt.puzzleId);decodeSave(s);
await writeFile(out+'/inputs.json',JSON.stringify({scope:'Labelled valid model preconditions; receipts are granted only by actual GameSession/browser transactions',cases:[ordinary,rank,trophy,combined]},null,2));
const host=await serve(),browser=await chromium.launch(),rows=[],errors=[],completed=[];
async function open(q,reduced=false){const seed=structuredClone(q.seed);Object.assign(seed.settings,{sound:false,vibration:false,reducedMotion:reduced});const ep=await episode(browser,host.url,seed,{width:390,height:844,now:q.now,realPerformance:true,protocol:4,...(!reduced&&[rank.name,ordinary.name,combined.name].includes(q.name)?{video:out}:{} )});await ep.page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});ep.page.on('pageerror',e=>errors.push(e.message));await ep.page.evaluate(()=>document.fonts.ready);return ep;}
async function move(p,q){await tap(p,`[data-token="${q.last.tokenId}"]`);await tap(p,`#board [data-cell="${q.last.cellId}"]`);}
async function trace(p){await p.evaluate(()=>{
 const t=window.trace41={frames:[],cues:[],ends:[],refreshes:[],identities:[],actions:[]},seen=new Set();
 document.addEventListener('crossmath-result-cue',e=>t.cues.push({...e.detail,at:performance.now()}));document.addEventListener('crossmath-result-end',e=>t.ends.push(e.detail));
 const visible=e=>!!e&&!e.hidden&&e.checkVisibility({checkOpacity:true,checkVisibilityCSS:true});
 const frame=()=>{const root=document.getElementById('result'),stage=root.dataset.stage;
  if(visible(root)){
   const ids=['result-league-score','result-rank','instrument-reward','daily-trophy-result','quest-progress-result','workshop-award'];
   if(stage!=='settled'&&stage!=='board-win'&&!seen.has(stage)){
    seen.add(stage);const refs=ids.map(id=>document.getElementById(id)),texts=refs.map(e=>e?.textContent),before=stage;
    window.rc30.nativeEvent('availabilityChanged',{protocolVersion:4,rewarded:true,interstitial:true,banner:false});window.rc30.nativeEvent('availabilityChanged',{protocolVersion:4,rewarded:false,interstitial:false,banner:false});
    t.identities.push({stage,stable:refs.every((e,i)=>e===document.getElementById(ids[i])&&e?.textContent===texts[i]),sameStage:root.dataset.stage===before});t.refreshes.push(stage);
   }
   const rank=document.getElementById('result-rank'),rare=[...document.getElementById('result-rare').children].filter(e=>e.id!=='result-rank'&&e.textContent.trim()&&visible(e)).map(e=>e.id);
   const opacity=id=>Number(getComputedStyle(document.getElementById(id)).opacity);
   const next=document.getElementById('next').getBoundingClientRect();
   t.frames.push({stage,at:performance.now(),dim:opacity('result-dim'),surface:opacity('result-surface'),footer:[next.y,next.height],score:document.getElementById('result-league-score')?.textContent,place:document.getElementById('result-league-place')?.textContent,rankVisible:visible(rank),rank:rank.textContent,hudRank:document.getElementById('rank-label').textContent,rare,wallet:document.getElementById('wallet-value').textContent,hiddenInteractive:[...root.querySelectorAll('.result-unrevealed')].filter(e=>!e.inert||e.getAttribute('aria-hidden')!=='true').map(e=>e.id)});
   if(stage==='entrance'&&!t.actions.length)for(const id of ['next','result-main','result-replay']){const e=document.getElementById(id);if(e.hidden)continue;const r=e.getBoundingClientRect();t.actions.push({id,enabled:!e.disabled,h:r.height,y:r.y,bottom:r.bottom,hit:e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))});}
  }if(t.frames.length<500)requestAnimationFrame(frame);
 };requestAnimationFrame(frame);
});}
try{
 for(const q of [ordinary,rank,trophy,combined]){
  const ep=await open(q),p=ep.page;await trace(p);const before=await save(p);await move(p,q);const committed=await save(p),r=committed.result;assert.ok(r);
  for(const stage of ['entrance','xp','league','award']){
   if(stage==='league'&&!r.league?.points||stage==='award'&&q===ordinary)continue;
   await p.waitForFunction(stage=>[stage,'settled'].includes(document.getElementById('result').dataset.stage),stage);await p.waitForTimeout(80);await p.screenshot({path:`${out}/${q.name}-${stage}.png`});
  }
  await p.waitForFunction(()=>document.getElementById('result').dataset.stage==='settled');await p.waitForTimeout(80);const t=await p.evaluate(()=>window.trace41),final=await save(p);
  assert.deepEqual(final.profile,committed.profile);assert.deepEqual(final.ads,committed.ads);assert.deepEqual(final.helpReceipts,committed.helpReceipts);assert.deepEqual(final.attempt,committed.attempt);assert.equal(await p.locator('.result-unrevealed').count(),0);
  const active=t.frames.filter(f=>!['settled','board-win'].includes(f.stage));assert.ok(active.length>10);assert.ok(t.identities.every(r=>r.stable&&r.sameStage),'Availability renders retain presenter-owned nodes/text/stage');
  for(const f of active){assert.deepEqual(f.hiddenInteractive,[]);if(['entrance','coins','xp','league'].includes(f.stage))assert.deepEqual(f.rare,[],'No early rare reveal');if(r.rankUps&&Number(f.hudRank.replace(/\D/g,''))<=before.profile.rank)assert.equal(f.rankVisible,false,'Future rank is not revealed before actual visual crossing');}
  if(r.league?.fromPoints!==undefined){const values=t.frames.filter(f=>f.score!==undefined).map(f=>Number(f.score));assert.ok(values.every((v,i)=>!i||v>=values[i-1]),'League never after→before→after');for(const f of active.filter(f=>['entrance','coins','xp'].includes(f.stage)))assert.equal(Number(f.score),r.league.fromPoints);assert.equal(values.at(-1),r.league.toPoints);}
  const entrance=active.filter(f=>f.stage==='entrance');
  assert.ok(entrance.length>=3&&entrance[0].dim<.45&&entrance[0].surface<.45,'First sampled entrance frame must fade in from near zero');
  for(const id of ['dim','surface']){
   assert.ok(entrance.some(f=>f[id]>.9),'Entrance reaches final opacity');
   assert.ok(entrance.every((f,i)=>!i||f[id]>=entrance[i-1][id]-.01),'Entrance opacity does not flash or reverse');
  }
  assert.ok(entrance.every(f=>Math.abs(f.footer[0]-entrance[0].footer[0])<=1&&f.footer[1]===entrance[0].footer[1]),'The footer hit geometry stays fixed');
  const elapsed=t.frames.find(f=>f.stage==='settled').at-entrance[0].at;
  assert.ok(elapsed<=(q===ordinary?2200:3300),'Receipt settles within the motion budget');
  assert.ok(t.actions.length>=2&&t.actions.every(a=>a.enabled&&a.hit&&a.h>=48&&a.y>=0&&a.bottom<=844));assert.equal(new Set(t.cues.map(c=>c.key+':'+c.generation)).size,t.cues.length);assert.equal(new Set(t.cues.map(c=>c.generation)).size,1);assert.equal(t.ends.length,1);
  if(q===combined){assert.ok(r.fragments&&r.dailyTrophyMonth&&r.badges.length&&r.taskCoins&&r.setCoins);const text=await p.locator('#quest-progress-result').innerText();assert.match(text,/1 → 2 \/ 2/);assert.match(text,/Оплачено целей: 1/);assert.equal(await p.locator('#daily-trophy-result').isVisible(),true);}
  const data={name:q.name,receipt:r,trace:t,coinsBefore:before.profile.coins,coinsAfter:final.profile.coins};rows.push({kind:'staged',...data});completed.push({q,state:final});
  const video=p.video();await ep.context.close();if(video){await video.saveAs(`${out}/${q.name}-after-1x.webm`);await video.delete();}
 }
 // Reduced/cold are settled immediately. No replay, hidden interaction or stale stage masks.
 for(const q of [ordinary,rank,combined]){
  const ep=await open(q,true),p=ep.page;await move(p,q);await p.locator('#result:visible').waitFor();assert.equal(await p.locator('#result').getAttribute('data-stage'),'settled');assert.equal(await p.locator('.result-unrevealed').count(),0);const state=await save(p);await p.reload();await ready(p);assert.equal(await p.locator('#result').getAttribute('data-stage'),'settled');assert.equal(await p.locator('.result-chip').count(),0);assert.deepEqual((await save(p)).profile,state.profile);rows.push({kind:'reduced-cold',name:q.name});await ep.context.close();
 }
 // Skip, return to a saved result and inspect every final row; no replay/cached-hidden award.
 for(const stage of ['entrance','coins','xp','league','award']){
  const ep=await open(rank),p=ep.page;await move(p,rank);await p.waitForFunction(stage=>document.getElementById('result').dataset.stage===stage,stage);const committed=await save(p);await p.evaluate(()=>window.rc30.back());await p.locator('#pause-dialog[open]').waitFor();await tap(p,'#resume');await p.locator('#result:visible').waitFor();assert.equal(await p.locator('#result').getAttribute('data-stage'),'settled');assert.equal(await p.locator('.result-unrevealed').count(),0);assert.equal(await p.locator('#instrument-reward').isVisible(),true);assert.equal(await p.locator('#result-rank').isVisible(),true);assert.deepEqual((await save(p)).profile,committed.profile);rows.push({kind:'back-return',stage});await ep.context.close();
 }
 const base=completed.find(c=>c.q===rank).state;
 for(const variant of ['old-origin','worse-place','already-counted','previous-week','quarantined']){
  const seed=structuredClone(base);if(variant==='old-origin')for(const k of ['fromPoints','toPoints','fromPlace','toPlace'])delete seed.result.league[k];if(variant==='worse-place'){seed.result.league.fromPlace=1;seed.result.league.toPlace=3;}if(variant==='already-counted')seed.result.league={weekId:seed.result.league.weekId,points:0};if(variant==='quarantined')seed.league.active.planHash=-1;
  const now=variant==='previous-week'?'2026-11-30T12:00:00Z':rank.now;const ep=await open({seed,now,name:variant}),p=ep.page;assert.equal(await p.locator('#result').getAttribute('data-stage'),'settled');assert.equal(await p.locator('.result-chip').count(),0);assert.equal(await p.locator('.result-league-place.is-rise').count(),variant==='worse-place'||variant==='old-origin'||variant==='already-counted'||variant==='quarantined'?0:1);
  if(variant==='worse-place'){assert.equal((await save(p)).result.league,undefined,'Existing codec quarantines worse-place receipts; no fake promotion');assert.equal(await p.locator('#league-result').isHidden(),true);}if(variant==='old-origin')assert.equal(await p.locator('#result-league-score').count(),0);if(variant==='quarantined')assert.equal(await p.locator('#league-result').isHidden(),true);rows.push({kind:'static-receipt-boundary',variant,scope:'Controlled legacy/receipt boundary; not a claim that current new-win algorithm generates worse place'});await ep.context.close();
 }
 assert.deepEqual(errors,[]);assert.equal(rows.length,17);await writeFile(out+'/report.json',JSON.stringify({status:'PASS',version:JSON.parse(await readFile('package.json','utf8')).version,stamp,cases:rows,scope:'Actual packaged browser UI/GameSession settlement with labelled model preconditions and scripted availability, not physical Android/SDK. Full old102 PT37 and21 PT38 retained separately.'},null,2));console.log('PT41 PASS · 17 staged/refresh/reduced/cold/skip/legacy cases; actual visibility, monotonic scores, paid goal progress, node ownership');
}finally{await browser.close();host.close();await modules.close();}
