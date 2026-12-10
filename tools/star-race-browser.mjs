import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {episode,ready,save,serve,tap} from './qa/rc30-harness.mjs';

const out='.test-output/star-race';
await mkdir(out,{recursive:true});
const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const {getPuzzle}=await model.ssrLoadModule('/src/content/catalog.ts');
const {buildCampaignPlan,campaignRoute}=await model.ssrLoadModule('/src/content/campaign47.ts');
const {createAttempt,applyCommand}=await model.ssrLoadModule('/src/core/engine.ts');
const {applyRaceProgress,prepareRace,raceFrame,startRace}=await model.ssrLoadModule('/src/meta/starRace.ts');
const {prepareExplanation}=await model.ssrLoadModule('/src/help/logic.ts');
const host=await serve(process.env.RACE_WEB),browser=await chromium.launch();
const now='2026-12-02T12:00:00Z';
const errors=[],geometry=[],cases=[];
function seed(id,{unlocked=true,puzzleId='cm-own-01-013',language='ru',theme='dark',screen='play',coins=120}={}){
  const s=createSave('race-qa-'+id,now,'UTC','race-board');
  s.profile.solvedIds=campaignRoute(s).slice(35,unlocked?50:49);
  s.profile.campaignCursor=campaignRoute(s).indexOf(puzzleId);
  s.profile.coins=coins;
  s.attempt=createAttempt(getPuzzle(puzzleId),'race-board');
  s.meta.screen=screen;
  Object.assign(s.settings,{language,theme,sound:false,vibration:false,timerVisible:true});
  return s;
}
const open=async(s,options)=>{
  const opened=await episode(browser,host.url,s,{width:390,height:844,now,protocol:4,
    config:{commerce:true,offline:true,analytics:'test'},...options});
  opened.page.on('pageerror',e=>errors.push(e.message));
  return opened;
};
const dimensions=page=>page.evaluate(()=>{
  const rect=el=>el.getBoundingClientRect();
  const box=id=>rect(document.getElementById(id));
  const hit=id=>{const el=document.getElementById(id),r=rect(el);return r.height>=44
    && r.top>=0&&r.bottom<=innerHeight+1&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));};
  const chip=document.getElementById('race-strip'),bounds=chip.getBoundingClientRect();
  const clipped=[...chip.querySelectorAll('.race-strip-copy > :not(.race-meter)')].some(label=>{
    const range=document.createRange();range.selectNodeContents(label);
    const text=range.getBoundingClientRect();
    return !chip.hidden&&(text.x<bounds.x||text.right>bounds.right);
  });
  const position=(node)=>{const {x,y,width,height}=rect(node);return [x,y,width,height];};
  const board=position(document.getElementById('board'));
  return {clipped,pitch:parseFloat(document.getElementById('board').style.getPropertyValue('--step')),viewport:[innerWidth,innerHeight],
    gap:box('race-shelf').top-box('screen-header').bottom,reach:[hit('play-goals'),hit('race-strip'),hit('help')],
    row:[...document.querySelectorAll('#play-screen .tools button')].filter(node=>!node.hidden).map(node=>node.id),
    positions:{
      goals:position(document.getElementById('play-goals')),
      board,
      tray:position(document.getElementById('traybox')),
      tools:[...document.querySelectorAll('#play-screen .tools button')].map(position),
    },
    board};
});
async function boardHorizontalFit(page){
  const bounds=await page.evaluate(()=>{
    const board=document.querySelector('#board'),viewport=board.closest('.board-scroll');
    const {left,right}=viewport.getBoundingClientRect();
    const parts=[...board.querySelectorAll('.cell,.op,.race-equation')].map(part=>part.getBoundingClientRect());
    const frame=board.getBoundingClientRect();
    return {overflow:viewport.scrollWidth-viewport.clientWidth,offset:viewport.scrollLeft,
      leftGap:Math.min(...parts.map(part=>part.left))-left,rightGap:right-Math.max(...parts.map(part=>part.right)),
      x:frame.left,width:frame.width};
  });
  assert.equal(bounds.offset,0,JSON.stringify(bounds));
  assert.ok(bounds.overflow<=1&&bounds.leftGap>=-1&&bounds.rightGap>=-1,JSON.stringify(bounds));
  return [bounds.x,bounds.width];
}
async function correct(page){
  const s=await save(page),puzzle=getPuzzle(s.attempt.puzzleId);
  const proof=prepareExplanation(puzzle,s.attempt);
  assert.equal(proof.outcome,'ready');
  const {cellId,value}=proof.plan.assignments[0];
  const token=s.attempt.trayOrder.find(id=>!Object.values(s.attempt.placements).includes(id)&&puzzle.tray[Number(id.slice(1))]===value);
  await tap(page,`[data-token="${token}"]`);
  await tap(page,`#board [data-cell="${cellId}"]`);
}
async function match(page,selector='#race-strip'){
  await tap(page,selector);
  await tap(page,'#race-match');
  await page.locator('#race-start:enabled').waitFor();
  return page.locator('.race-match .race-contestant').allTextContents();
}
try {
  const campaignGoals=[];
  for(const level of [6,12,16]){
    const s=createSave('goals-field-'+level,now,'UTC','goals-board-'+level);
    s.campaignPlan=buildCampaignPlan(s);
    const route=campaignRoute(s);
    s.profile.campaignCursor=level-1;
    s.profile.solvedIds=route.slice(0,level-1);
    s.attempt=createAttempt(getPuzzle(route[level-1]),'goals-board-'+level);
    const {page,context}=await open(s,{width:320,height:480,banner:true,config:{commerce:true}});
    try{
      await page.waitForFunction(()=>innerHeight===430);
      assert.equal(await page.locator('#level').innerText(),`Поле ${level}`);
      const frame=await dimensions(page);
      assert.equal(await page.locator('#race-shelf > #play-goals').count(),1);
      assert.ok(frame.reach[0],JSON.stringify(frame));
      assert.equal(frame.reach[1],level===16);
      assert.ok(frame.positions.goals[1]+frame.positions.goals[3]<=frame.board[1],JSON.stringify(frame));
      await tap(page,'#play-goals');
      assert.equal(await page.locator('#goals-dialog[open] [data-quest]').count(),3);
      await tap(page,'#goals-close');
      campaignGoals.push({level,...frame});
    }finally{await context.close();}
  }
  for(const frame of campaignGoals.slice(1))assert.deepEqual(frame.positions.goals,campaignGoals[0].positions.goals);
  cases.push('fields 6, 12 and 16: same top Goals target at 320×430 with banner');

  for(const [width,height] of [[320,480],[360,640],[390,844]]){
    for(const [language,theme] of ['ru','en'].flatMap(language=>['light','dark'].map(theme=>[language,theme]))){
      const flags={puzzleId:'cm-own-02-220',language,theme};
      const size={width,height:height+50,banner:true,config:{commerce:true}};
      const locked=await open(seed('locked-'+width+language,{...flags,unlocked:false}),size);
      let before;
      try{
        await locked.page.waitForFunction(height=>innerHeight===height,height);
        assert.equal(await locked.page.locator('#race-strip').isVisible(),false);
        before=await dimensions(locked.page);
      }finally{await locked.context.close();}
      const {page,context}=await open(seed('open-'+width+language,flags),size);
      try{
        await page.waitForFunction(height=>innerHeight===height,height);
        const after=await dimensions(page);
        assert.ok(after.pitch>=19,JSON.stringify(after));
        assert.ok(after.gap>=4,JSON.stringify(after));
        assert.ok(after.reach.every(Boolean),JSON.stringify(after));
        assert.equal(after.clipped,false,JSON.stringify(after));
        assert.deepEqual(after.positions,before.positions,'Unlocking Race must not shift Goals, board, tray or tools');
        assert.deepEqual(after.row,['undo','sort','return','help']);
        assert.equal(await page.locator('#race-shelf .race-runner').count(),0);
        await tap(page,'#play-goals');
        await page.locator('#goals-dialog[open]').waitFor();
        await tap(page,'#goals-close');
        await tap(page,'#race-strip');
        await page.locator('#race-dialog[open]').waitFor();
        assert.deepEqual((await dimensions(page)).positions.goals,after.positions.goals);
        if(width===390||width===320)await page.screenshot({path:`${out}/entry-${width}-${language}.png`});
        await tap(page,'#race-close');
        await page.waitForFunction(height=>innerHeight===height,height);
        assert.deepEqual((await dimensions(page)).positions,after.positions);
        geometry.push({width,height,language,theme,before,after});
      }finally{await context.close();}
    }
  }

  {
    const {page,context}=await open(seed('flow',{screen:'home'}));
    try{
      await page.locator('#home-race-open').waitFor();
      assert.equal(await page.locator('#home-league-open').isVisible(),true);
      const before=await save(page);
      const first=await match(page,'#home-race-open');
      assert.equal(first.length,3);
      await tap(page,'#race-close');
      const cancelled=await save(page);
      assert.equal(cancelled.profile.coins,before.profile.coins);
      assert.deepEqual(cancelled.attempt,before.attempt);
      assert.equal(cancelled.meta.starRace?.started??0,0);
      assert.deepEqual(await match(page,'#home-race-open'),first);
      await tap(page,'#race-start');
      await page.locator('#race-strip[data-status=live]').waitFor();
      const started=await save(page);
      assert.equal(started.meta.starRace.entry.fee,0);
      assert.equal(started.profile.coins,before.profile.coins);
      assert.deepEqual(started.attempt.placements,before.attempt.placements);
      for(let i=0;i<8;i++){
        if((await save(page)).attempt.status==='won')break;
        await correct(page);
      }
      const scoring=await save(page);
      assert.ok(scoring.meta.starRace.active.board.scores[0]>0);
      await page.locator('#result[data-stage=settled]').waitFor();
      await tap(page,'#next');
      await page.locator('#race-strip[data-status=live]').waitFor();
      await tap(page,'#race-strip');
      assert.equal(await page.locator('.race-runner').count(),3);
      await tap(page,'#race-forfeit');
      await tap(page,'#race-keep');
      await tap(page,'#race-close');
      assert.ok((await save(page)).meta.starRace.active);
      await page.evaluate(()=>window.rc30.background(false));
      await page.clock.setFixedTime(new Date(Date.parse(now)+300_000));
      await page.reload();await ready(page);
      const ended=await save(page);
      assert.equal(ended.meta.starRace.last.reason,'finish');
      assert.equal(ended.meta.starRace.active,undefined);
      assert.equal(ended.meta.starRace.totals.places.reduce((a,b)=>a+b,0),1);
      assert.ok(ended.meta.starRace.last.end-Date.parse(now)<300_000);
      const finish=page.locator('#race-finish-dialog[open]');
      await finish.waitFor();
      assert.equal(await finish.locator('.race-finish-place').count(),3);
      await tap(page,'#race-finish-continue');
      await page.waitForFunction(()=>window.rc30.analytics.some(e=>e.name==='race_finished'));
      const outcomes=await page.evaluate(()=>window.rc30.analytics.filter(e=>e.name==='race_finished'));
      assert.equal(outcomes.length,1);
      await page.reload();await ready(page);
      assert.equal(await finish.count(),0);
      assert.equal((await save(page)).profile.coins,ended.profile.coins);
      await tap(page,'#race-strip');
      await tap(page,'#race-rematch');
      await tap(page,'#race-match');
      await tap(page,'#race-start');
      const paid=await save(page);
      assert.equal(paid.profile.coins,ended.profile.coins-20);
      assert.equal(paid.meta.starRace.entry.fee,20);
      await tap(page,'#race-strip');
      await tap(page,'#race-forfeit');
      await tap(page,'#race-abandon');
      const forfeited=await save(page);
      assert.equal(forfeited.meta.starRace.last.reason,'forfeit');
      assert.equal(forfeited.meta.starRace.totals.forfeits,1);
      assert.equal(forfeited.profile.coins,paid.profile.coins);
      await tap(page,'#home');
      await tap(page,'#tab-profile');
      assert.ok(await page.locator('.race-stats').isVisible());
      cases.push('home, cancel, stable roster, first free, real solving, details, cold catch-up, paid rematch, explicit forfeit, all-place stats');
    }finally{await context.close();}
  }
  {
    const dense=seed('compact-race-width',{puzzleId:'cm-own-02-220'});
    const {page,context}=await open(dense,{width:320,height:480,banner:true,config:{commerce:true}});
    try{
      await page.waitForFunction(()=>innerHeight===430);
      const before=await boardHorizontalFit(page);
      await match(page);
      await tap(page,'#race-start');
      await page.locator('#race-strip[data-status=live]').waitFor();
      await page.locator('.race-equation').first().waitFor();
      await page.waitForFunction(()=>innerHeight===430);
      assert.deepEqual(await boardHorizontalFit(page),before);
      cases.push('Dense board at 320×430 with banner: all columns and stars fit, no horizontal shift on Race start');
    }finally{await context.close();}
  }
  {
    const at=Date.parse(now);
    let staged,leadAt,passAt;
    for(let i=0;i<40&&!staged;i++){
      let candidate=seed('motion-'+i,{puzzleId:'cm-own-02-220'});
      assert.equal(startRace(candidate,at,'board',prepareRace(candidate)),true);
      const puzzle=getPuzzle(candidate.attempt.puzzleId);
      for(let turn=0;turn<12;turn++){
        const a=candidate.attempt;
        const proof=prepareExplanation(puzzle,a);
        const {cellId,value}=proof.plan.assignments[0];
        const tokenId=a.trayOrder.find(id=>!Object.values(a.placements).includes(id)&&puzzle.tray[Number(id.slice(1))]===value);
        const next=structuredClone(candidate);
        next.attempt=applyCommand(puzzle,a,{type:'PlaceFromTray',tokenId,cellId,commandId:'preload-'+turn,expectedRevision:a.boardRevision}).state;
        applyRaceProgress(candidate,next,at,0,'move');
        candidate=next;
      }
      assert.equal(candidate.meta.starRace.active.board.scores[0],21);
      const maxAt=time=>Math.max(...raceFrame(candidate,time).scores.slice(1));
      for(let ms=70_000;ms<200_000;ms+=100){
        if(!leadAt&&maxAt(at+ms)===21&&maxAt(at+ms+3500)===21)leadAt=at+ms;
        if(leadAt&&maxAt(at+ms)===24&&maxAt(at+ms+6500)===24){passAt=at+ms;break;}
      }
      if(leadAt&&passAt)staged=candidate;
      else leadAt=passAt=undefined;
    }
    assert.ok(staged,'Found a deterministic prior solving trace and bot timing');
    const options={now:new Date(leadAt).toISOString(),banner:true,config:{commerce:true}};
    if(process.env.RACE_CAPTURE==='1')options.video=out;
    const {page,context}=await open(staged,options);
    const video=page.video();
    try{
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.waitForFunction(()=>innerHeight===794);
      const before=await dimensions(page);
      assert.ok(await page.locator('.race-equation').count()>0);
      const horizontal=await boardHorizontalFit(page);
      await correct(page);
      await correct(page);
      await page.locator('#race-notice[data-kind=lead]:visible').waitFor();
      assert.equal((await save(page)).meta.starRace.active.board.scores[0],23);
      await page.waitForTimeout(360);
      await page.clock.setFixedTime(new Date(passAt));
      await page.locator('#race-notice[data-kind=drop]:visible').waitFor();
      await page.waitForTimeout(430);
      await correct(page);
      await page.locator('#race-notice[data-kind=lead]:visible').waitFor();
      assert.match(await page.locator('#race-notice').innerText(),/Снова/);
      assert.deepEqual((await dimensions(page)).board,before.board);
      for(let step=0;step<4;step++)await correct(page);
      await page.locator('#race-notice[data-kind=win]:visible').waitFor();
      const after=await save(page);
      assert.equal(after.attempt.status,'playing','A race finishes while the ordinary board continues');
      assert.equal(after.meta.starRace.last.prize,50);
      assert.equal(after.meta.starRace.last.scores[0],30);
      assert.equal(after.profile.coins,170);
      await page.waitForFunction(()=>document.getElementById('wallet-value').textContent==='170');
      await page.locator('#race-finish-dialog[open]').waitFor();
      assert.equal(await page.locator('.race-equation').count(),0);
      assert.deepEqual(await boardHorizontalFit(page),horizontal);
      await page.screenshot({path:`${out}/terminal-feel.png`});
      await tap(page,'#race-finish-continue');
      cases.push('real taps and flights, lead, overtake, regained lead, mid-board 30-star finish and 50-coin payout');
    }finally{await context.close();}
    if(video)await video.saveAs(`${out}/race-flow.webm`);
  }

  for(const language of ['ru','en']){
    const {page,context}=await open(seed(`wide-tile-${language}`,{screen:'modes',language}),{width:320,height:480,banner:true});
    try{
      const race=page.locator('#modes-race-open'),free=page.locator('#free-open');
      const [raceBox,freeBox]=await Promise.all([race.boundingBox(),free.boundingBox()]);
      assert.ok(raceBox&&freeBox);
      assert.deepEqual([raceBox.x,raceBox.width],[freeBox.x,freeBox.width]);
      await race.scrollIntoViewIfNeeded();
      await tap(page,'#modes-race-open');
      const button=page.locator('#race-close');
      const [close,dialog]=await Promise.all([button.boundingBox(),page.locator('#race-dialog').boundingBox()]);
      assert.ok(close&&dialog&&Math.abs(close.x+close.width/2-dialog.x-dialog.width/2)<1);
      assert.equal(await button.textContent(),language==='ru'?'Закрыть':'Close');
    }finally{await context.close();}
  }
  cases.push('Full-width Modes tile and centred Close in Russian and English');

  const firstSlots=new Set();
  for(const id of ['finder-a','finder-b']){
    const s=seed(id);
    s.settings.reducedMotion=false;
    const {page,context}=await open(s);
    try{
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.locator('#race-strip[data-entry-aura]').waitFor();
      await tap(page,'#race-strip');
      await page.evaluate(()=>{
        window.matchSnapshots=[];
        new MutationObserver(()=>{
          const slots=[...document.querySelectorAll('.race-match > *')];
          if(slots.length!==3)return;
          window.matchSnapshots.push({
            found:slots.slice(1).map(x=>x.dataset.matchFound==='true'),
            boxes:[...slots.map(x=>x.querySelector('.league-avatar')),document.getElementById('race-close'),document.getElementById('race-start')]
              .map(x=>{const {x:a,y,width,height}=x.getBoundingClientRect();return [a,y,width,height];}),
            enabled:!document.getElementById('race-start').disabled
          });
        }).observe(document.getElementById('race-dialog-content'),{childList:true,subtree:true,attributes:true,attributeFilter:['disabled','style','data-match-found']});
      });
      await tap(page,'#race-match');
      await page.locator('#race-start:enabled').waitFor();
      const snapshots=await page.evaluate(()=>window.matchSnapshots);
      assert.deepEqual(snapshots[0].found,[false,false]);
      assert.deepEqual(snapshots.at(-1).found,[true,true]);
      assert.ok(snapshots.at(-1).enabled);
      firstSlots.add(snapshots.find(x=>x.found[0]!==x.found[1]).found.indexOf(true));
      for(const shot of snapshots)assert.deepEqual(shot.boxes,snapshots[0].boxes);
      await tap(page,'#race-close');
      assert.equal(await page.locator('#race-strip[data-entry-aura]').count(),0);
    }finally{await context.close();}
  }
  assert.equal(firstSlots.size,2);
  cases.push('Entry aura once, both reveal orders, fixed portrait and Close coordinates, immediate start');

  assert.deepEqual(errors,[]);
  await writeFile(`${out}/browser.json`,JSON.stringify({status:'PASS',geometry,campaignGoals,cases},
    null,2)+'\n');
  console.log(`Star Race browser PASS · ${geometry.length} paired layouts · ${cases.join('; ')}`);
}finally{await browser.close();await model.close();host.close();}
