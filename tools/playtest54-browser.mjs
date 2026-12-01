import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,save,serve,tap} from './qa/rc30-harness.mjs';
import {capture38} from './qa/capture38.mjs';
import {p4VisualEvidence} from './qa/p4-visual-audit.mjs';

const out=process.env.PT54_OUTPUT??'.test-output/playtest54';
await mkdir(out,{recursive:true});
const visual=await p4VisualEvidence();
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false,watch:null}});
const {createSave,rankThreshold}=await vite.ssrLoadModule('/src/app/model.ts');
const fixture=JSON.parse(await readFile('docs/acceptance/playtest41/baseline-inputs.json','utf8'));
const rich=fixture.cases.find(c=>c.name==='rank-league-rare');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {GameSession}=await vite.ssrLoadModule('/src/app/session.ts');
const {SaveRepository}=await vite.ssrLoadModule('/src/app/saveRepository.ts');
const answers={...JSON.parse(await readFile('docs/spec/product/content_v2/author_solutions.json','utf8')),
  ...JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json','utf8'))};
const fixtures=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8')).fixtures;
const entries=new Map(),ordinaryNow='2026-12-01T12:00:00Z';
const repo=new SaveRepository({getItem:async k=>entries.get(k)??null,setItem:async(k,v)=>{entries.set(k,v);},
  removeItem:async k=>{entries.delete(k);}},()=>createSave('qa54-ordinary',ordinaryNow,'UTC','start'));
let serial=0;
const session=new GameSession(await repo.load(),repo,()=>`qa54-${++serial}`,()=>ordinaryNow);
await session.restore();
await session.command({type:'PlaceFromTray',tokenId:'t0',cellId:2});
assert.equal(await session.next(),true);
function remaining(s){
  const board=getPuzzle(s.attempt.puzzleId),used=new Set(Object.values(s.attempt.placements));
  return board.cells.filter(c=>c.given===undefined&&!s.attempt.placements[c.id]).map(c=>{
    const index=board.tray.findIndex((v,i)=>v===answers[board.puzzleId].answer[c.id]&&!used.has('t'+i));
    assert.ok(index>=0);
    const tokenId='t'+index;used.add(tokenId);
    return {type:'PlaceFromTray',tokenId,cellId:c.id};
  });
}
const ordinaryMoves=remaining(session.state);
for(const move of ordinaryMoves.slice(0,-1))await session.command(move);
const ordinary={seed:structuredClone(session.state),last:ordinaryMoves.at(-1),now:ordinaryNow};
const eligible={seed:fixtures['before-8'],last:remaining(fixtures['before-8']).at(-1),now:'2026-11-23T12:00:00Z'};
const nextSeed=structuredClone(fixtures['after-8']);
nextSeed.meta.screen='play';
nextSeed.meta.discovery={version:1,seen:['free','daily','goals','league','workshop']};
const nextRepo=new SaveRepository({getItem:async k=>entries.get('next:'+k)??null,
  setItem:async(k,v)=>{entries.set('next:'+k,v);},removeItem:async k=>{entries.delete('next:'+k);}},()=>nextSeed);
const nextSession=new GameSession(await nextRepo.load(),nextRepo,()=>`qa54-next-${++serial}`,()=>eligible.now);
await nextSession.restore();
assert.equal(await nextSession.next(),true);
const nextMoves=remaining(nextSession.state);
for(const move of nextMoves.slice(0,-1))await nextSession.command(move);
const eligibleOrdinary={seed:structuredClone(nextSession.state),last:nextMoves.at(-1),now:eligible.now};
const inputs={ordinary,rich,eligible,eligibleOrdinary};
const browser=await chromium.launch(),host=await serve(visual.candidate.web),errors=[],rows=[];
const savedChoices={ageRestricted:false,consent:false};
const geometry=page=>page.evaluate(()=>{
  const rect=id=>document.getElementById(id).getBoundingClientRect();
  const card=document.querySelector('.result-card').getBoundingClientRect();
  const body=document.getElementById('result-body');
  const actions={};
  for(const id of ['next','win-rv-bonus','result-main','result-replay','result-goals','result-daily-open','result-league-open','result-awards-open']){
    const el=document.getElementById(id);
    if(!el?.checkVisibility({checkVisibilityCSS:true})||el.closest('[inert]'))continue;
    const r=rect(id);
    actions[id]={height:r.height,x:r.x,y:r.y,right:r.right,bottom:r.bottom,enabled:!el.disabled,
      hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
  }
  return {height:card.height,width:card.width,top:card.top,bottom:card.bottom,
    hud:rect('screen-header').bottom,hero:document.querySelector('.result-hero').getBoundingClientRect().height,
    rewards:rect('result-rewards').height,viewport:innerHeight,scroll:body.scrollTop,clipped:body.scrollHeight-body.clientHeight,actions};
});
async function open({width=390,height=844,language='ru',theme='light',kind='first',reduced=false,privacy=savedChoices,offline=false}={}){
  const input=inputs[kind],now=input?.now??ordinaryNow;
  const seed=input?structuredClone(input.seed):createSave('qa54',now,'UTC','first');
  if(kind==='rank')seed.profile.xp=rankThreshold(seed.profile.rank)-1;
  Object.assign(seed.settings,{language,theme,reducedMotion:reduced,sound:true,vibration:true});
  const ep=await episode(browser,host.url,seed,{width,height,banner:true,protocol:4,now,realPerformance:true,
    config:{commerce:true,privacy,offline}});
  ep.page.on('pageerror',e=>errors.push(e.message));
  await ep.page.emulateMedia({reducedMotion:reduced?'reduce':'no-preference'});
  if(privacy.consent!==undefined&&!offline)await ep.page.waitForFunction(height=>innerHeight===height,height-50);
  await ep.page.evaluate(()=>document.fonts.ready);
  const last=input?.last??{tokenId:'t0',cellId:2};
  return {...ep,last};
}
async function move({page,last}){
  await tap(page,`[data-token="${last.tokenId}"]`);
  await tap(page,`#board [data-cell="${last.cellId}"]`);
}
const settled=page=>page.waitForFunction(()=>document.getElementById('result').dataset.stage==='settled'&&!document.getElementById('result').hidden);
const trace=page=>page.evaluate(()=>{
  const data=window.trace54={frames:[],ends:[],cues:[],feedback:[]};
  document.addEventListener('crossmath-result-end',e=>data.ends.push({...e.detail,at:performance.now()}));
  document.addEventListener('crossmath-result-cue',e=>data.cues.push({...e.detail,at:performance.now()}));
  window.addEventListener('crossmath-feedback',e=>data.feedback.push({...e.detail,at:performance.now()}));
  const by=id=>document.getElementById(id);
  const frame=()=>{
    const result=by('result'),stage=result.dataset.stage,at=performance.now();
    if(!result.hidden){
      const xp=by('xp'),header=by('screen-header'),next=by('next'),rect=next.getBoundingClientRect();
      const flights=[...by('result-flights').children].filter(el=>Number(el.style.opacity)>.15);
      data.frames.push({at,stage,coins:number(by('wallet-value').textContent),rank:number(by('rank-label').textContent),xp:number(by('xp-value').textContent),
        xpBar:parseFloat(xp.style.getPropertyValue('--xp')),sparkCount:header.querySelectorAll('.rank-spark').length,
        gold:flights.filter(el=>!el.classList.contains('result-xp-particle')).length,
        teal:flights.filter(el=>el.classList.contains('result-xp-particle')).length,
        dim:Number(getComputedStyle(by('result-dim')).opacity),surface:Number(getComputedStyle(by('result-surface')).opacity),
        next:{hit:next.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2)),enabled:!next.disabled,y:rect.y,h:rect.height},
        award:by('result-rare').checkVisibility({checkVisibilityCSS:true})?by('result-awards-open').textContent:'',
        place:by('result-league-place')?.textContent,focus:document.activeElement?.id});
    }
    if(data.frames.length<280)requestAnimationFrame(frame);
  };
  const number=s=>Number(s.match(/\d+/)?.[0]);
  requestAnimationFrame(frame);
});
function assertNoOverflow(g,width,max){
  assert.equal(g.width,Math.min(358,width-32));
  assert.ok(g.height<=max&&g.top>=g.hud&&g.bottom<=g.viewport,JSON.stringify({reason:'Card fits the usable viewport',g,max}));
  assert.equal(g.scroll,0);
  assert.ok(g.actions.next.hit&&g.actions.next.enabled&&g.actions.next.height>=48);
  for(const [id,action] of Object.entries(g.actions)){
    assert.ok(action.height>=44,`Target height ${id}: ${action.height}`);
    if(id!=='result-awards-open')assert.ok(action.hit,`Raw hit ${id}`);
  }
}
async function checkLayout(page,width,max){
  const g=await geometry(page);assertNoOverflow(g,width,max);
  assert.ok(g.hero>=44&&g.hero<=56&&g.rewards>=44&&g.rewards<=52,JSON.stringify(g));
  assert.equal(await page.locator('#result :is(#result-rank,#reward-breakdown,[data-ad-privacy])').count(),0);
  const cases=[{id:'hero',kind:'text',selector:'#result-title',minContrast:4.5},{id:'subtitle',kind:'text',selector:'#result-subtitle',minContrast:4.5},
    {id:'next-copy',kind:'text',selector:'#next',minContrast:4.5},
    {id:'card-to-hud',kind:'separation',a:'.result-card',b:'#screen-header',minGap:5},
    {id:'reward-columns',kind:'separation',a:'#result-coins-tile',b:'#result-xp-tile',minGap:4},
    {id:'footer',kind:'separation',a:'#result-body',b:'#result-actions',minGap:0}];
  if(g.actions['win-rv-bonus'])cases.push({id:'video',kind:'text',selector:'#win-rv-bonus'});
  if(g.actions['result-league-open']?.hit)cases.push({id:'league',kind:'text',selector:'#result-league-open'});
  const auditRows=await visual.audit(page,cases);
  visual.requireCandidate(auditRows);
  return {g,audit:auditRows};
}

try{
  for(const [width,height,language,theme] of [[390,844,'ru','light'],[360,640,'en','dark'],[320,480,'ru','dark']]){
    const name=`${width}x${height}-${language}-${theme}`;
    for(const version of ['before','after']){
      host.use((version==='before'?visual.baseline:visual.candidate).web);
      const ep=await open({width,height,language,theme});
      await move(ep);await settled(ep.page);
      const layout=version==='after'?await checkLayout(ep.page,width,width===390?350:380):{g:await geometry(ep.page)};
      if(version==='after'&&width===390&&!layout.g.actions['win-rv-bonus'])assert.ok(layout.g.height>=230&&layout.g.height<=300,JSON.stringify(layout.g));
      await ep.page.screenshot({path:`${out}/${version}-${name}.png`});
      rows.push({version,name,receipt:(await save(ep.page)).result,...layout});
      await ep.context.close();
    }
  }
  const compact='320x480-ru-dark';
  const compactCase=({g})=>({id:'compact-ordinary-card',kind:'viewport',status:g.clipped<=1&&g.actions.next.hit?'pass':'fail',
    contract:{viewport:compact,bannerCssPx:50,maxVerticalOverflow:1,nextMustBeHit:true},details:{clipped:g.clipped,nextHit:g.actions.next.hit}});
  const before=compactCase(rows.find(r=>r.name===compact&&r.version==='before'));
  const after=compactCase(rows.find(r=>r.name===compact&&r.version==='after'));
  visual.knownFixes([before],[after],[after.id]);
  await writeFile(`${out}/visual-known-fixes.json`,JSON.stringify({provenance:visual.provenance,errors,before,after},null,2)+'\n');
  host.use(visual.candidate.web);
  for(const kind of ['ordinary','rich']){
    const ep=await open({kind});
    await trace(ep.page);
    const recording=process.env.PT54_CAPTURE?await capture38(ep.page,`${out}/${kind}`):undefined;
    const before=await save(ep.page);
    await move(ep);
    const committed=await save(ep.page);
    await settled(ep.page);
    await ep.page.waitForTimeout(120);
    const timing=await recording?.();
    const t=await ep.page.evaluate(()=>window.trace54);
    const g=await checkLayout(ep.page,390,350);
    const r=committed.result;
    assert.ok(r.coins>0&&r.xp>0);
    assert.equal(Boolean(r.rankUps),kind==='rich');
    const active=t.frames.filter(f=>f.stage!=='settled'&&f.stage!=='board-win'),entrance=active.filter(f=>f.stage==='entrance');
    assert.equal(t.ends.length,1);
    assert.equal(t.ends[0].reason,'complete');
    assert.ok(t.ends[0].at-active[0].at<=(kind==='rich'?3200:2100));
    assert.ok(entrance.length>=3&&entrance[0].dim<.55&&entrance[0].surface<.55);
    assert.ok(entrance.every(f=>f.next.hit&&f.next.enabled&&f.next.y===entrance[0].next.y));
    assert.equal(await ep.page.locator('#result-title').evaluate(e=>getComputedStyle(e).outlineStyle),'none');
    const firstGold=active.find(f=>f.gold>0),firstTeal=active.find(f=>f.teal>0);
    assert.ok(firstGold&&firstTeal,'Both currencies actually fly');
    assert.equal(firstGold.coins,before.profile.coins);
    assert.equal(firstTeal.xp,before.profile.xp);
    assert.ok(active.every((f,i)=>!i||f.coins>=active[i-1].coins),'Wallet grows monotonically');
    assert.equal(t.frames.at(-1).coins,committed.profile.coins);
    assert.equal(t.frames.at(-1).xp,committed.profile.xp);
    assert.ok(!active.some(f=>f.award&&f.stage!=='award'));
    assert.equal(new Set(t.cues.map(c=>c.key)).size,t.cues.length);
    if(r.rankUps){
      const firstFull=active.find(f=>f.xpBar>=99.999&&f.rank===before.profile.rank);
      const pop=active.find(f=>f.sparkCount===8);
      assert.ok(firstFull&&pop&&pop.rank===committed.profile.rank,'Actual threshold and visible HUD rank celebration');
      const crossing=active.filter(f=>f.at>=firstFull.at&&f.at<=pop.at);
      const frameGap=Math.max(17,...crossing.slice(1).map((f,i)=>f.at-crossing[i].at));
      const observedHold=pop.at-firstFull.at;
      assert.ok(observedHold>=100-frameGap-2&&observedHold<=100+2*frameGap+2,
        JSON.stringify({observedHold,frameGap}));
      assert.ok(active.some(f=>f.rank===pop.rank&&f.xpBar===0));
      const rank=t.cues.find(c=>c.key==='rank-up');
      const sample=t.feedback.find(c=>c.key==='rank'&&c.channel==='gameplay'&&c.scheduled);
      assert.ok(Math.abs(rank.at-pop.at)<=42);
      assert.ok(sample,'Rank cue reaches the actual audio scheduler');
      assert.ok(r.league,'The rich receipt retains real League points/place');
      await ep.page.screenshot({path:`${out}/after-rank-league-rare.png`});
    }
    assert.deepEqual((await save(ep.page)).profile,committed.profile);
    assert.deepEqual((await save(ep.page)).ads,committed.ads);
    await writeFile(`${out}/${kind}-trace.json`,JSON.stringify({trace:t,timing,receipt:r,layout:g},null,2));
    await ep.context.close();
  }

  {
    const ep=await open({kind:'eligibleOrdinary'});
    await move(ep);await settled(ep.page);
    const {g}=await checkLayout(ep.page,390,350);
    const r=(await save(ep.page)).result;
    assert.ok(g.actions['win-rv-bonus']?.hit&&g.actions['result-league-open']?.hit&&g.actions['result-goals']?.hit);
    assert.ok(!g.actions['result-awards-open']&&!r.rankUps);
    await ep.page.screenshot({path:`${out}/after-390x844-video.png`});
    rows.push({version:'after',name:'390x844-eligible-ordinary',g,receipt:r});
    await ep.context.close();
  }

  for(const kind of ['early-next','background','resize','reduced','cold','privacy','no-fill','video']){
    const ep=await open({width:320,height:480,reduced:kind==='reduced',
      kind:['privacy','no-fill','video'].includes(kind)?'eligible':'first',privacy:kind==='privacy'?{}:savedChoices});
    const p=ep.page;await trace(p);await move(ep);
    if(kind==='early-next'){
      await p.waitForFunction(()=>document.getElementById('result').dataset.stage==='entrance');
      const g=await geometry(p),n=g.actions.next;
      assert.ok(n.hit&&n.enabled);
      const receipt=(await save(p)).result;
      await p.touchscreen.tap((n.x+n.right)/2,n.y+n.height/2);
      await p.waitForFunction(id=>JSON.parse(localStorage.getItem('crossmath.save.v1')).attempt.id!==id,receipt.attemptId);
      assert.equal((await p.evaluate(()=>window.trace54.ends))[0].reason,'interrupted');
    }else if(kind==='background'||kind==='resize'){
      await p.waitForFunction(()=>document.getElementById('result').dataset.stage==='coins');
      if(kind==='background')await p.evaluate(()=>window.rc30.background(false));
      else await p.setViewportSize({width:320,height:415});
      await settled(p);
      const t=await p.evaluate(()=>window.trace54);
      assert.equal(t.ends[0].reason,kind==='resize'?'layout-changed':'interrupted');
      await p.waitForTimeout(600);
      assert.equal((await p.evaluate(()=>window.trace54.cues.length)),t.cues.length);
    }else if(kind==='cold'){
      await settled(p);const r=(await save(p)).result;
      await p.reload();await settled(p);
      assert.equal((await save(p)).result.id,r.id);
      assert.equal(await p.locator('#result-flights i').count(),0);
    }else{
      await settled(p);
      if(kind==='reduced')assert.equal(await p.locator('#result-flights i').count(),0);
      if(kind==='privacy')assert.equal(await p.locator('#win-rv-bonus').isHidden(),true);
      if(kind==='no-fill'){
        await p.evaluate(()=>window.rc30.nativeEvent('availabilityChanged',{protocolVersion:4,
          rewarded:false,interstitial:true,banner:true,rewardKinds:['hint','continue','win-bonus','store-hint','store-coin']}));
        const btn=p.locator('#win-rv-bonus');
        assert.equal(await btn.isVisible(),true);
        assert.equal(await btn.isEnabled(),false);
        assert.match(await btn.innerText(),/недоступно/);
      }
      if(kind==='video'){
        const btn=p.locator('#win-rv-bonus'),{g}=await checkLayout(p,320,380);
        await p.screenshot({path:`${out}/after-320x480-video.png`});
        rows.push({version:'after',name:'320x480-eligible',g});
        assert.ok(g.actions['win-rv-bonus']?.hit&&g.actions.next.hit);
        const oldDiscovery=(await save(p)).meta.discovery?.seen??[];
        assert.ok(!oldDiscovery.includes('workshop'));
        await p.keyboard.press('Tab');
        assert.notEqual(await p.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none');
        assert.ok(!await p.locator('#result-title').evaluate(e=>e.matches(':focus')&&getComputedStyle(e).outlineStyle!=='none'));
        assert.ok(await btn.isEnabled());
        {
          const before=await save(p);await tap(p,'#win-rv-bonus');
          await p.waitForFunction(()=>window.rc30.live?.options.kind==='win-bonus');
          await p.evaluate(()=>window.rc30.finish('earned'));
          await p.waitForFunction(n=>JSON.parse(localStorage.getItem('crossmath.save.v1')).profile.coins>n,before.profile.coins);
          const after=await save(p);
          assert.equal(after.profile.coins-before.profile.coins,before.result.baseCoins*2);
          assert.equal(after.result.id,before.result.id);
        }
      }
    }
    await ep.context.close();
  }
  assert.deepEqual(errors,[]);
  await writeFile(`${out}/geometry.json`,JSON.stringify(rows,null,2)+'\n');
  console.log(JSON.stringify(rows.map(({version,name,g})=>({version,name,height:g.height,viewport:g.viewport,video:g.actions['win-rv-bonus']})),null,2));
}finally{await browser.close();await host.close();await vite.close();}
