import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {createSave,decodeSave} from '../src/app/model';
import type {Save} from '../src/app/model';
import {GameSession} from '../src/app/session';
import {SAVE_KEY,SaveRepository} from '../src/app/saveRepository';
import {compareAndSet} from '../src/app/atomicStorage';
import type {StorageBatch} from '../src/app/atomicStorage';
import {createAttempt} from '../src/core/engine';
import {campaignRoute} from '../src/content/campaign47';
import {additionalBoards,boards,expansionBoards,getPuzzle,referenceBoards} from '../src/content/catalog';
import {applyRaceProgress,equationWeights,forfeitRace,prepareRace,raceAdmission,raceAfterCompletion,startRace} from '../src/meta/starRace';
import {advanceRaceBoard,initialRaceBoard,raceOrder,raceTarget} from '../src/meta/starRaceClock';
import type {RaceOpponent} from '../src/meta/starRaceClock';
import {product} from '../src/product/releaseProfile';
import {Measurements} from '../src/analytics/events';
import type {ProductEvent} from '../src/analytics/events';

const start=Date.parse('2026-12-02T12:00:00Z');
const answers={...JSON.parse(readFileSync('docs/spec/product/content_v2/author_solutions.json','utf8')),
  ...JSON.parse(readFileSync('docs/spec/product/content_v09/author_solutions.json','utf8'))};
const opponents:[RaceOpponent,RaceOpponent]=[
  {alias:'Ладога',avatar:1,strength:'comparable',factor:1,burst:false,seed:42},
  {alias:'Тальник',avatar:2,strength:'strong',factor:1.3,burst:true,seed:144},
];
function seed():Save {
  const save=createSave('race-fixture',new Date(start).toISOString(),'Asia/Yekaterinburg','race-initial');
  save.profile.solvedIds=campaignRoute(save).slice(0,15);
  save.profile.campaignCursor=15;
  save.attempt=createAttempt(getPuzzle(campaignRoute(save)[15]!),'race-initial');
  return save;
}
function solvedLayout(save:Save):Record<string,string>{
  const puzzle=getPuzzle(save.attempt.puzzleId);
  const placed:Record<string,string>={};
  const taken=new Set<number>();
  for(const cell of puzzle.cells){
    if(cell.given!==undefined)continue;
    const index=puzzle.tray.findIndex((value,i)=>!taken.has(i)&&value===answers[puzzle.puzzleId].answer[cell.id]);
    expect(index).toBeGreaterThanOrEqual(0);
    taken.add(index);placed[cell.id]=`t${index}`;
  }
  return placed;
}
function startFrom(save=seed()):Save {
  expect(startRace(save,start,'board',prepareRace(save))).toBe(true);
  return save;
}

describe('Star Race clock and ranking',()=>{
  it('produces the same work, RNG, scores and exact finish through arbitrary partitions',()=>{
    for(let i=0;i<80;i++){
      const pair:[RaceOpponent,RaceOpponent]=[{...opponents[0],seed:i},{...opponents[1],seed:i+100}];
      const initial=initialRaceBoard(start,pair);
      const whole=advanceRaceBoard(initial,start+400_000,0,10,pair);
      let stepped=initial;
      for(let t=start+3337;t<start+400_000;t+=3337)stepped=advanceRaceBoard(stepped,t,0,10,pair);
      expect(advanceRaceBoard(stepped,start+400_000,0,10,pair)).toEqual(whole);
      expect(whole.scores).toContain(raceTarget);
    }
  });
  it('batches simultaneous events, clamps the winner and freezes earlier finishes',()=>{
    const first=advanceRaceBoard(initialRaceBoard(start,opponents),start+1_800_000,0,10,opponents);
    const before=advanceRaceBoard(initialRaceBoard(start,opponents),first.at-1,0,10,opponents);
    const exact=advanceRaceBoard(before,first.at,200,10,opponents);
    expect(exact.scores[0]).toBe(30);
    expect(exact.scores.filter(score=>score===30)).toHaveLength(2);
    expect(raceOrder(exact)[0]).toBe(0);
    expect(advanceRaceBoard(before,first.at+1,200,10,opponents)).toEqual(first);
    expect(raceOrder({scores:[14,14,14],reached:[2,1,1]})).toEqual([1,2,0]);
    expect(raceOrder({scores:[14,14,14],reached:[1,1,1]})).toEqual([0,1,2]);
  });
  it('changes only future work at a new rate and reconstructs a cold restore',()=>{
    const initial=initialRaceBoard(start,opponents),at=start+25_000;
    const prior=advanceRaceBoard(initial,at,4,10,opponents);
    const restored=JSON.parse(JSON.stringify(prior));
    const slower=advanceRaceBoard(restored,at+30_000,0,8,opponents);
    const faster=advanceRaceBoard(prior,at+30_000,0,16,opponents);
    expect(advanceRaceBoard(restored,at,0,16,opponents)).toEqual(prior);
    expect(advanceRaceBoard(prior,at-10_000,9,16,opponents)).toEqual(prior);
    expect(faster.scores[2]).toBeGreaterThan(slower.scores[2]);
    for(const minutes of [1,5,30]){
      const to=at+minutes*60_000;
      expect(advanceRaceBoard(structuredClone(prior),to,0,10,opponents)).toEqual(advanceRaceBoard(restored,to,0,10,opponents));
    }
  });
});

describe('Star Race scoring and durable entry',()=>{
  it('uses each original blank including the given-only case and sums the confirmed group',()=>{
    const puzzle=getPuzzle('cm-own-01-013');
    expect(equationWeights({...puzzle,cells:puzzle.cells.map(c=>({...c,given:1}))}).every(weight=>weight===0)).toBe(true);
    const save=startFrom();
    const weights=equationWeights(getPuzzle(save.attempt.puzzleId));
    const next=structuredClone(save);next.attempt.placements=solvedLayout(save);
    const gain=applyRaceProgress(save,next,start+400,1,'move');
    expect(gain.stars).toBe(Math.min(30,weights.reduce((sum,w)=>sum+w,0)));
    expect(gain.equations).toHaveLength(weights.filter(Boolean).length);
    expect(next.meta.starRace?.active?.board.scores[0]).toBe(gain.stars);
  });
  it('consumes help and keeps stars through invalidation, Undo, restart and later races',()=>{
    const save=startFrom(),filled=structuredClone(save);
    filled.attempt.placements=solvedLayout(save);
    expect(applyRaceProgress(save,filled,start+100,1,'help').stars).toBe(0);
    const empty=structuredClone(filled);empty.attempt.placements={};empty.attempt.id='replaced';
    expect(applyRaceProgress(filled,empty,start+200,1).stars).toBe(0);
    const reentered=structuredClone(empty);reentered.attempt.placements=filled.attempt.placements;
    expect(applyRaceProgress(empty,reentered,start+300,1,'move').stars).toBe(0);
    expect(forfeitRace(empty,start+400)).toBe(true);
    expect(startRace(empty,start+500,'rematch',prepareRace(empty))).toBe(true);
    const newRace=structuredClone(empty);newRace.attempt.placements=filled.attempt.placements;
    expect(applyRaceProgress(empty,newRace,start+600,1,'move').stars).toBe(0);
    const ordinary=structuredClone(newRace);
    ordinary.result={id:'win:replaced',puzzleId:ordinary.attempt.puzzleId,first:true} as Save['result'];
    raceAfterCompletion(newRace,ordinary);
    expect(ordinary.meta.starRace?.consumed[ordinary.attempt.puzzleId]).toBeUndefined();
  });
  it('consumes already-valid equations at admission, gives no retro credit, rejects replays and daily',()=>{
    const save=seed();
    save.attempt.placements=solvedLayout(save);
    startFrom(save);
    expect(save.meta.starRace?.active?.board.scores[0]).toBe(0);
    const undone=structuredClone(save);undone.attempt.placements={};
    applyRaceProgress(save,undone,start+100,0,'undo');
    const replay=structuredClone(undone);replay.attempt.placements=save.attempt.placements;
    expect(applyRaceProgress(undone,replay,start+200,0,'move').stars).toBe(0);
    for(const mode of ['daily','endless','campaign'] as const){
      const before=structuredClone(undone);before.attempt.mode=mode;
      if (mode==='campaign') before.profile.solvedIds.push(before.attempt.puzzleId);
      const after=structuredClone(before);after.attempt.placements=save.attempt.placements;
      expect(applyRaceProgress(before,after,start+300,20,'move').stars).toBe(0);
      expect(after.meta.starRace?.active?.activeSeconds).toBe(0);
    }
  });
  it('requires eligible content before debit and shows the same match after cancel',()=>{
    const save=seed();
    const initial=prepareRace(save);
    expect(initial).toEqual(prepareRace(structuredClone(save)));
    expect(initial.opponents.map(bot=>bot.strength)).toEqual(['easy','comparable']);
    startFrom(save);
    expect(save.profile.coins).toBe(120);
    expect(startRace(save,start,'board',initial)).toBe(false);
    expect(forfeitRace(save,start+100)).toBe(true);
    expect(save.meta.starRace?.totals.forfeits).toBe(1);
    save.profile.coins=19;
    expect(raceAdmission(save)).toBe('funds');
    save.profile.coins=20;
    save.profile.solvedIds=[...boards,...referenceBoards,...additionalBoards,...expansionBoards].map(p=>p.puzzleId);
    expect(raceAdmission(save)).toBe('exhausted');
    expect(startRace(save,start,'board',prepareRace(save))).toBe(false);
    expect(save.profile.coins).toBe(20);
  });
  it('learns active time and uses bounded prospective adaptation while away time only advances bots',()=>{
    let save=startFrom();
    for(let i=1;i<=3;i++){
      const next=structuredClone(save);
      applyRaceProgress(save,next,start+i*25_000,25);
      const old=save.meta.starRace!.active!.pace,changed=next.meta.starRace!.active!;
      expect(changed.pace).toBeGreaterThanOrEqual(old*.85);
      expect(changed.pace).toBeLessThan(old);
      save=next;
    }
    const paused=structuredClone(save);paused.meta.screen='home';
    const after=structuredClone(paused);
    applyRaceProgress(paused,after,start+85_000,30);
    expect(after.meta.starRace?.active?.activeSeconds).toBe(75);
    expect(after.meta.starRace?.active?.pace).toBe(save.meta.starRace?.active?.pace);
    expect(after.meta.starRace?.history?.all?.seconds).toBe(75);
  });
  it('quarantines malformed Race data and compensates a proven paid entry exactly once',()=>{
    const save=startFrom();
    forfeitRace(save,start+100);
    expect(startRace(save,start+200,'rematch',prepareRace(save))).toBe(true);
    expect(save.profile.coins).toBe(100);
    save.meta.starRace!.active!.board.at=-1;
    const fixed=decodeSave(save);
    expect(fixed.profile.coins).toBe(120);
    expect(fixed.meta.starRace?.last).toMatchObject({reason:'technical',prize:20,net:0});
    expect(decodeSave(JSON.parse(JSON.stringify(fixed))).profile.coins).toBe(120);
    expect(fixed.attempt).toEqual(seed().attempt);
    expect(fixed.meta.starRace?.totals).toMatchObject({forfeits:1,voids:1});
  });
});

describe.runIf(product.candidate)('Star Race write path in the demo build',()=>{
  async function setup(){
    const disk=new Map<string,string>();let lostAck=false,offset=0,count=0;
    const simple={getItem:async(key:string)=>disk.get(key)??null,setItem:async(key:string,value:string)=>{disk.set(key,value);},
      removeItem:async(key:string)=>{disk.delete(key);}};
    const storage={...simple,compareAndSet:async(batch:StorageBatch)=>{
      const yes=await compareAndSet(simple,batch);
      if(yes&&lostAck){lostAck=false;throw Error('fixture lost ACK');}
      return yes;
    }};
    disk.set(SAVE_KEY,JSON.stringify(seed()));
    const repo=new SaveRepository(storage,seed);
    const events:ProductEvent[]=[];
    const session=async()=>new GameSession(await repo.load(),repo,()=>`id-${++count}`,()=>new Date(start+offset).toISOString(),
      new Measurements({send:event=>{events.push(event);}}));
    return {s:await session(),session,at:(ms:number)=>{offset=ms;},loseAck:()=>{lostAck=true;},events};
  }
  it('commits starts atomically and reload binds the confirmed receipt after an ambiguous write',async()=>{
    const {s,session,loseAck,events}=await setup();
    await expect(s.beginStarRace(prepareRace(s.state),'board')).resolves.toBe(true);
    expect(s.state.profile.coins).toBe(120);
    await expect(s.updateStarRace(0,true)).resolves.toBe(true);
    loseAck();
    await expect(s.beginStarRace(prepareRace(s.state),'rematch')).resolves.toBe(true);
    const restored=await session();
    expect(restored.state.profile.coins).toBe(100);
    expect(restored.state.meta.starRace?.entry?.fee).toBe(20);
    expect(await restored.beginStarRace(prepareRace(restored.state),'board')).toBe(false);
    await new Promise(resolve=>setTimeout(resolve,10));
    expect(events.filter(event=>event.name==='race_started')).toHaveLength(2);
    expect(events.filter(event=>event.name==='race_finished')).toHaveLength(1);
  });
  it('records a real equation once and leaves ordinary campaign, advertising and parked attempts intact',async()=>{
    const {s,session,at}=await setup();
    const actions=Object.entries(solvedLayout(s.state));
    const match=prepareRace(s.state);
    expect(await s.beginStarRace(match,'board')).toBe(true);
    for(const [cell,tokenId] of actions){
      const command={type:'PlaceFromTray',cellId:Number(cell),tokenId} as const;
      await s.command(command,2,{commandId:'eq-'+cell,expectedRevision:s.state.attempt.boardRevision});
      await s.command(command,2,{commandId:'eq-'+cell,expectedRevision:s.state.attempt.boardRevision});
    }
    expect(s.state.result?.first).toBe(true);
    expect(s.state.meta.starRace?.active?.board.scores[0]).toBeGreaterThan(0);
    expect(await s.beginInterstitial(s.state.result!.id,()=>true)).toBe(false);
    expect(s.state.result?.interstitialRequested).toBeUndefined();
    const result=s.state.result;
    await s.navigate('home');
    at(30*60_000);
    const restored=await session();
    await restored.restore();
    expect(restored.state.meta.starRace?.active).toBeUndefined();
    const terminal=restored.state.meta.starRace?.last;
    expect(terminal?.reason).toBe('finish');
    expect(terminal!.end-start).toBeLessThan(30*60_000);
    expect(restored.state.result).toEqual(result);
    const coins=restored.state.profile.coins;
    expect(await restored.updateStarRace()).toBe(false);
    expect((await session()).state.profile.coins).toBe(coins);
  });
});
