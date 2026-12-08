import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,save,serve,tap} from './qa/rc30-harness.mjs';
import {p4VisualEvidence} from './qa/p4-visual-audit.mjs';

const out=process.env.PT55_OUTPUT??'.test-output/playtest55';
const visual=await p4VisualEvidence();
const {audit,inspectInitialActions:initial}=visual;
const actionAudit=[];
await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false,watch:null}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
const {GameSession}=await vite.ssrLoadModule('/src/app/session.ts');
const {SaveRepository}=await vite.ssrLoadModule('/src/app/saveRepository.ts');
const {joinLeague}=await vite.ssrLoadModule('/src/meta/league.ts');
const {cases}=JSON.parse(await readFile('docs/acceptance/playtest41/baseline-inputs.json','utf8'));
const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
const rich=cases.find(c=>c.name==='rank-league-rare');
const answers={...JSON.parse(await readFile('docs/spec/product/content_v2/author_solutions.json','utf8')),
  ...JSON.parse(await readFile('docs/spec/product/content_v09/author_solutions.json','utf8'))};
const eligible=fixtures['before-8'];
const p=getPuzzle(eligible.attempt.puzzleId),used=new Set(Object.values(eligible.attempt.placements));
const blanks=p.cells.filter(c=>c.given===undefined&&!eligible.attempt.placements[c.id]);
assert.equal(blanks.length,1);
const tokenIndex=p.tray.findIndex((n,i)=>!used.has('t'+i)&&n===answers[p.puzzleId].answer[blanks[0].id]);
assert.ok(tokenIndex>=0);
const bonus={seed:eligible,now:'2026-11-23T12:00:00Z',last:{tokenId:'t'+tokenIndex,cellId:blanks[0].id}};

const entries=new Map();let n=0;
const repo=new SaveRepository({getItem:async k=>entries.get(k)??null,setItem:async(k,v)=>{entries.set(k,v);},
  removeItem:async k=>{entries.delete(k);}},()=>structuredClone(rich.seed));
const manual=new GameSession(await repo.load(),repo,()=>`pt55-${++n}`,()=>rich.now);
await manual.command(rich.last);
// The comparison launches the historical APK too. Use a Free board from the
// common legacy pool so a new candidate-only board cannot invalidate its save.
assert.equal(await manual.openFree('easy',false),'opened');
const withFree=structuredClone(manual.state);
const freshNow='2026-12-01T12:00:00Z',fresh=createSave('pt55-fresh',freshNow,'UTC','first');
fresh.league=joinLeague(undefined,fresh.profile.id,'UTC',freshNow);
fresh.meta.screen='league';

const browser=await chromium.launch(),host=await serve(visual.candidate.web),results=[],errors=[];
async function open(q,{w=390,h=844,language='ru',theme='light',motion=false,video,baseline=false}={}){
  const seed=structuredClone(q.seed);
  Object.assign(seed.settings,{language,theme,reducedMotion:!motion});
  // Hold the comparison at the same web height even on old scenes without a native banner.
  const ep=await episode(browser,host.url,seed,{width:w,height:baseline?h-50:h,banner:!baseline,protocol:4,now:q.now,realPerformance:true,
    config:{commerce:true},...(video?{video:out}:{})});
  ep.page.on('pageerror',e=>errors.push(e.message));
  await ep.page.emulateMedia({reducedMotion:motion?'no-preference':'reduce'});
  await ep.page.waitForFunction(bottom=>innerHeight===bottom,h-50);
  await ep.page.evaluate(()=>document.fonts.ready);
  return {...ep,w,h};
}
const screen=(page,where)=>page.waitForFunction(where=>JSON.parse(localStorage.getItem('crossmath.save.v1')).meta.screen===where,where);
const visualStage=(page,phase)=>page.waitForFunction(phase=>document.getElementById('result').dataset.stage===phase&&!document.getElementById('result').hidden,phase);
async function move(page,last){
  await tap(page,`[data-token="${last.tokenId}"]`);
  await tap(page,`#board [data-cell="${last.cellId}"]`);
}
async function rawTarget(page,selector,min=44){
  const [proof]=await initial(page,[selector],{minimumCssSize:min});
  // The kit tests axis-aligned corners. A rounded control uses points inside
  // the painted curve if the kit's three-pixel corner probe lands outside it.
  assert.ok(proof&&(proof.passed||proof.reason==='occluded-or-not-interactive'),JSON.stringify(proof));
  const hit=await page.locator(selector).evaluate((button,min)=>{
    const r=button.getBoundingClientRect();
    const x=r.x+r.width/2,y=r.y+r.height/2,style=getComputedStyle(button);
    const radius=Math.max(...['borderTopLeftRadius','borderTopRightRadius','borderBottomLeftRadius','borderBottomRightRadius']
      .map(key=>parseFloat(style[key])||0));
    const inset=Math.min(r.width/3,r.height/3,Math.max(3,Math.min(radius,r.height/2)/2));
    const points=[[x,y],[r.left+inset,r.top+inset],[r.right-inset,r.top+inset],[r.left+inset,r.bottom-inset],[r.right-inset,r.bottom-inset]];
    if(button.disabled||r.width<min||r.height<min||r.left<0||r.right>innerWidth+1||r.top<0||r.bottom>innerHeight+1||
      !points.every(([x,y])=>button.contains(document.elementFromPoint(x,y))))throw Error('Target not hit: '+button.id);
    return {x,y,width:r.width,height:r.height,points};
  },min);
  actionAudit.push({selector,viewport:page.viewportSize(),kit:proof,roundedHit:hit});
  return hit;
}
async function rawTap(page,selector,min=44){
  const hit=await rawTarget(page,selector,min);
  await page.touchscreen.tap(hit.x,hit.y);
}
const purchaseCalls=p=>p.evaluate(()=>window.rc30.journal().calls.filter(a=>['rewarded','interstitial'].includes(a.format)));
function sameResult(before,after,{rollover=false}={}){
  assert.equal(after.meta.activeSlot,before.meta.activeSlot);
  for(const key of ['attempt','result','profile','ads','helpReceipts','settings','career'])
    assert.deepEqual(after[key],before[key],`Durable ${key}`);
  assert.deepEqual(after.meta.inactive,before.meta.inactive);
  if(!rollover)assert.deepEqual(after.league,before.league);
}

try{
  {
    host.use(visual.baseline.web);
    const ep=await open(rich,{baseline:true});
    await move(ep.page,rich.last);await visualStage(ep.page,'settled');
    await ep.page.screenshot({path:out+'/before-result.png'});
    await ep.context.close();
    const legacyLeague=structuredClone(rich.seed);legacyLeague.meta.screen='league';
    const leagueEp=await open({seed:legacyLeague,now:rich.now},{w:320,h:480,language:'en',theme:'dark',baseline:true});
    await leagueEp.page.locator('#league-table').waitFor();
    await leagueEp.page.screenshot({path:out+'/before-active-week-320x480.png'});
    await leagueEp.context.close();
  }
  host.use(visual.candidate.web);
  for(const [w,h,back] of [[320,480,'header'],[390,844,'cold-system'],[390,844,'keyboard']]){
    const ep=await open(rich,{w,h,motion:back==='header',video:back==='header'}),p=ep.page;
    await p.evaluate(()=>{window.pt55Cues=[];document.addEventListener('crossmath-result-cue',e=>window.pt55Cues.push(e.detail.key));});
    await move(p,rich.last);
    const before=await save(p);
    if(back==='header'){
      await p.waitForFunction(()=>document.getElementById('result').dataset.stage==='entrance');
      await p.waitForFunction(()=>Number(getComputedStyle(document.getElementById('result-body')).opacity)>.2);
      await rawTarget(p,'#next',48);
    }else await visualStage(p,'settled');
    const row=p.locator('#result-league-open');
    assert.equal(await row.locator('button,a').count(),0);
    assert.match(await row.getAttribute('aria-label'),/Открыть Лигу.*место.*оч/);
    if(back==='cold-system')await p.screenshot({path:out+'/after-result.png'});
    const calls=await purchaseCalls(p);
    await rawTap(p,'#result-league-open');
    await screen(p,'league');
    const at=await save(p);
    assert.deepEqual(at.meta.leagueResultReturn,{kind:'result',slot:before.meta.activeSlot,attemptId:before.attempt.id,resultId:before.result.id});
    sameResult(before,at);
    if(back==='header')await p.waitForTimeout(680);
    if(back==='cold-system'){
      await p.reload();await screen(p,'league');
      assert.deepEqual((await save(p)).meta.leagueResultReturn,at.meta.leagueResultReturn);
      await p.evaluate(()=>window.rc30.back());
    }else if(back==='keyboard')await p.keyboard.press('Escape');
    else await rawTap(p,'#home',40);
    await screen(p,'play');await visualStage(p,'settled');
    await p.waitForFunction(()=>['result-league-open','result-title'].includes(document.activeElement.id));
    assert.equal(await p.locator('#result-flights i').count(),0);
    assert.equal((await save(p)).meta.leagueResultReturn,undefined);
    assert.deepEqual(await purchaseCalls(p),calls);
    sameResult(before,await save(p));
    const hit=await rawTarget(p,'#result-league-open');
    if(back==='header'){
      await p.waitForTimeout(900);
      assert.ok(!(await p.evaluate(()=>window.pt55Cues)).some(k=>k==='coin-arrival'||k==='xp-fill'||k==='rank-up'));
      await p.screenshot({path:out+'/after-result-back-320.png'});
    }
    if(back==='cold-system')await p.screenshot({path:out+'/after-result-back.png'});
    await rawTap(p,'#result-league-open');await screen(p,'league');
    await rawTap(p,'#tab-profile');await screen(p,'profile');
    assert.equal((await save(p)).meta.leagueResultReturn,undefined);
    const leagueButton=p.locator('#league-open'),hub=p.locator('#hub');
    const initialBox=await leagueButton.boundingBox(),hubBox=await hub.boundingBox();
    if(initialBox.y+initialBox.height>hubBox.y+hubBox.height-1){
      const client=await ep.context.newCDPSession(p),x=Math.round(hubBox.x+hubBox.width/2),y=Math.round(hubBox.y+hubBox.height*.82),end=Math.round(hubBox.y+hubBox.height*.25);
      await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
      for(let i=1;i<=8;i++){await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(end-y)*i/8}]});await p.waitForTimeout(24);}
      await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await p.waitForTimeout(300);await client.detach();
      assert.ok(await hub.evaluate(n=>n.scrollTop)>0,'Profile must scroll by actual touch');
      await p.screenshot({path:out+'/profile-league-after-swipe.png'});
    }
    await rawTap(p,'#league-open');await screen(p,'league');
    await rawTap(p,'#home',40);await screen(p,'profile');
    if(back==='cold-system'){
      await rawTap(p,'#tab-home');await screen(p,'home');
      await rawTap(p,'#home-league-open');await screen(p,'league');
      assert.equal((await save(p)).meta.leagueOrigin,'home');
      assert.equal((await save(p)).meta.leagueResultReturn,undefined);
      await rawTap(p,'#home',40);await screen(p,'home');
    }
    results.push({route:back,viewport:[w,h],target:hit,attemptId:before.attempt.id,resultId:before.result.id});
    const video=p.video();await ep.context.close();
    if(video){await video.saveAs(out+'/result-league-return.webm');await video.delete();}
  }

  if(process.env.PT55_P3_APK_WEB){
    host.use(process.env.PT55_P3_APK_WEB);
    const ep=await open(rich);
    await move(ep.page,rich.last);await visualStage(ep.page,'settled');
    const before=await save(ep.page);
    assert.equal(before.league.active.rosterVersion,undefined);
    host.use(visual.candidate.web);
    await ep.page.reload();await visualStage(ep.page,'settled');
    const upgraded=await save(ep.page);
    sameResult(before,upgraded);
    await rawTap(ep.page,'#result-league-open');await screen(ep.page,'league');
    await rawTap(ep.page,'#home',40);await visualStage(ep.page,'settled');
    sameResult(before,await save(ep.page));
    results.push({route:'P3 APK web upgrade',planHash:before.league.active.planHash,resultId:before.result.id});
    await ep.context.close();
  }

  for(const outcome of ['earned','cancelled','pending']){
    const ep=await open(bonus),p=ep.page;
    await move(p,bonus.last);await visualStage(p,'settled');
    const initialState=await save(p);
    await rawTap(p,'#win-rv-bonus');
    await p.waitForFunction(()=>window.rc30.live?.options.kind==='win-bonus');
    const requestId=await p.evaluate(()=>window.rc30.live.options.id);
    if(outcome==='pending'){
      await p.evaluate(()=>window.rc30.finish(null));
      await p.waitForFunction(id=>JSON.parse(localStorage.getItem('crossmath.save.v1')).ads.requests[id]&&!window.rc30.live,requestId);
    }else{
      await p.evaluate(outcome=>window.rc30.finish(outcome),outcome);
      await p.waitForFunction(({id,outcome})=>JSON.parse(localStorage.getItem('crossmath.save.v1')).ads.requests[id]?.settlement===outcome,{id:requestId,outcome});
    }
    await p.waitForFunction(()=>!document.getElementById('result-league-open').disabled);
    const before=await save(p),calls=await purchaseCalls(p);
    if(outcome==='earned')assert.equal(before.profile.coins-initialState.profile.coins,initialState.result.baseCoins*2);
    else assert.equal(before.profile.coins,initialState.profile.coins);
    if(outcome==='pending')assert.equal(before.ads.requests[requestId].settlement,undefined);
    await rawTap(p,'#result-league-open');await screen(p,'league');
    await rawTap(p,'#home',40);await screen(p,'play');await visualStage(p,'settled');
    sameResult(before,await save(p));assert.deepEqual(await purchaseCalls(p),calls);
    await ep.context.close();
  }

  const sizes=[[320,480,'ru','dark'],[360,640,'en','light'],[390,844,'ru','light'],[412,915,'en','dark']];
  for(const [w,h,language,theme] of sizes){
    for(const version of ['before','after']){
      host.use((version==='before'?visual.baseline:visual.candidate).web);
      const seed=structuredClone(withFree);seed.meta.screen='profile';
      const ep=await open({seed,now:rich.now},{w,h,language,theme,baseline:version==='before'}),p=ep.page;
      await p.locator('#profile-rank').waitFor();
      let profileAudit=[],modesAudit=[];
      const portraits=await p.locator('#hub .league-avatar.is-self:visible').count();
      const suffix=`${w}x${h}-${language}-${theme}`;
      const [portraitFix]=await audit(p,[{id:`one-portrait-${suffix}`,kind:'separation',
        a:'#hub .league-avatar.is-self',b:'#profile-rank'}]);
      await p.screenshot({path:`${out}/${version}-profile-${suffix}.png`});
      if(version==='after'){
        assert.equal(portraits,1);
        profileAudit=await audit(p,[
          {id:'portrait and rank',kind:'separation',a:'.profile-hero > .league-avatar',b:'#profile-rank'},
          {id:'rank and League',kind:'separation',a:'.profile-hero',b:'#league-open',minGap:2},
        ]);
        await rawTap(p,'#profile-rank');
        await p.locator('#card-dialog[open]').waitFor();
        await rawTap(p,'#close-card',40);
        await p.locator('#card-dialog').waitFor({state:'hidden'});
        await p.waitForFunction(()=>document.activeElement.id==='profile-rank');
      }
      await tap(p,'#tab-modes');await screen(p,'modes');
      const widths=await p.locator('#free-open').evaluate(button=>({entry:button.getBoundingClientRect().width,
        group:button.parentElement.getBoundingClientRect().width,resume:document.getElementById('free-resume').getBoundingClientRect().width}));
      await p.screenshot({path:`${out}/${version}-modes-${suffix}.png`});
      if(version==='after'){
        assert.ok(Math.abs(widths.entry-widths.group)<1&&Math.abs(widths.resume-widths.group)<1);
        if(w>=390)modesAudit=await audit(p,[
          {id:'free rows',kind:'separation',a:'#free-open',b:'#free-resume',minGap:2},
          {id:'resume difficulty',kind:'text',selector:'#free-resume .quick-status',minContrast:4.5},
        ]);
        if(w>=390){
          await rawTap(p,'#free-open');
          await p.locator('#game-choice[open]').waitFor();
          assert.equal(await p.locator('#game-choice button[data-difficulty]').count(),4);
          await p.keyboard.press('Escape');
          await p.locator('#game-choice').waitFor({state:'hidden'});
          await tap(p,'#tab-home');await screen(p,'home');await tap(p,'#new-game');await screen(p,'modes');
          assert.equal(await p.locator('#game-choice').isHidden(),true);
          const chooser=await p.locator('#free-open').evaluate(button=>({
            button:button.getBoundingClientRect().width,resume:document.getElementById('free-resume').getBoundingClientRect().width,
            parent:button.parentElement.getBoundingClientRect().width}));
          assert.ok(Math.abs(chooser.button-chooser.parent)<1&&Math.abs(chooser.resume-chooser.parent)<1);
          await p.screenshot({path:`${out}/after-chooser-${suffix}.png`});
          await rawTap(p,'#free-resume');
          await screen(p,'play');
          assert.equal((await save(p)).attempt.id,seed.attempt.id);
        }
      }
      if(version==='after')visual.requireCandidate([...profileAudit,...modesAudit]);
      const widthFix={id:`full-width-free-${suffix}`,kind:'width',
        status:Math.abs(widths.entry-widths.group)<1&&Math.abs(widths.resume-widths.group)<1?'pass':'fail',
        contract:{viewport:suffix,entry:'#free-open',resume:'#free-resume',relativeTo:'parent content width',tolerance:1},details:widths};
      results.push({version,w,h,language,theme,portraits,widths,profileAudit,modesAudit,knownFixes:[portraitFix,widthFix]});
      await ep.context.close();
    }
  }
  const fixes=version=>results.filter(row=>row.version===version).flatMap(row=>row.knownFixes??[]);
  visual.knownFixes(fixes('before'),fixes('after'),fixes('after').map(row=>row.id));
  host.use(visual.candidate.web);
  const ep=await open({seed:fresh,now:freshNow},{w:320,h:480,language:'en',theme:'dark'}),pFresh=ep.page;
  await pFresh.locator('#league-table').waitFor();
  const cdp=await ep.context.newCDPSession(pFresh);
  await cdp.send('DOM.enable');await cdp.send('CSS.enable');
  const {root}=await cdp.send('DOM.getDocument');
  const platformFonts={};
  for(const lang of ['ja','zh-Hans']){
    const {nodeIds}=await cdp.send('DOM.querySelectorAll',{nodeId:root.nodeId,selector:`.league-name[lang="${lang}"]`});
    assert.ok(nodeIds.length>0,lang);
    platformFonts[lang]=await Promise.all(nodeIds.map(nodeId=>cdp.send('CSS.getPlatformFontsForNode',{nodeId})));
    assert.ok(platformFonts[lang].every(row=>row.fonts.some(f=>/CJK|NotoSansJP|NotoSansSC/i.test(f.familyName+f.postScriptName)&&f.glyphCount>0)));
  }
  await cdp.detach();
  const table=await pFresh.locator('#league-table').evaluate(el=>Array.from(el.children,row=>{
    const labels=[...row.children],points=labels[3].getBoundingClientRect();
    return {name:labels[2].textContent,lang:labels[2].lang,points:Number(labels[3].textContent),x:points.x,w:points.width};
  }));
  assert.equal(new Set(table.slice(1).map(row=>row.name)).size,9);
  for(const lang of ['ru','en','ja','zh-Hans'])assert.ok(table.some(row=>row.lang===lang));
  assert.equal(new Set(table.map(row=>row.x+'-'+row.w)).size,1);
  const cases55=[{id:'place and alias',kind:'separation',a:'.league-row:nth-child(2) .league-place',b:'.league-row:nth-child(2) .league-name'},
    {id:'alias and points',kind:'separation',a:'.league-row:nth-child(2) .league-name',b:'.league-row:nth-child(2) .league-points'}];
  const visualAudit=await audit(pFresh,cases55);
  visual.requireCandidate(visualAudit);
  await pFresh.screenshot({path:out+'/after-fresh-week-320x480.png'});
  await ep.context.close();
  const allRows=await open({seed:fresh,now:freshNow},{w:412,h:915,language:'en',theme:'dark'});
  await allRows.page.locator('#league-table').waitFor();
  for(const lang of ['ru','en','ja','zh-Hans']){
    const first=allRows.page.locator(`.league-name[lang="${lang}"]`).first();
    assert.ok((await first.boundingBox()).y<865);
  }
  await allRows.page.screenshot({path:out+'/after-fresh-week-412x915.png'});
  await allRows.context.close();
  assert.deepEqual(errors,[]);
  await writeFile(out+'/report.json',JSON.stringify({provenance:visual.provenance,errors,results,table,platformFonts,visualAudit,actionAudit},null,2)+'\n');
  console.log('PT55 browser PASS · receipt return, League aliases, single portrait and full-width Free');
}finally{await browser.close();await host.close();await vite.close();}
