import {describe,it,expect,vi,afterEach} from 'vitest';
import {readFileSync} from 'node:fs';
import {Measurements,eventFields} from '../src/analytics/events';
import type {ProductEvent,EventSink} from '../src/analytics/events';
import {GameSession} from '../src/app/session';
import {createSave,decodeSave,rankThreshold} from '../src/app/model';
import type {Save} from '../src/app/model';
import {SaveRepository} from '../src/app/saveRepository';
import {getPuzzle,config,boards,campaignPuzzle,campaignSequence} from '../src/content/catalog';
import {createAttempt} from '../src/core/engine';
import {goals} from '../src/meta/missions';
import {leagueEnabled} from '../src/meta/league';
import {AdsController} from '../src/platform/ads';
import {createAndroidAdsProvider} from '../src/platform/androidAds';
import type {NativeAds} from '../src/platform/androidAds';
const now='2026-11-30T12:00:00Z';
const tick=()=>new Promise<void>(r=>setTimeout(r,5));
const clients:Measurements[]=[];
function measurement(sink?:EventSink){const m=new Measurements(sink);clients.push(m);return m;}
async function drained(){await tick();await vi.waitFor(()=>expect(clients.every(m=>(m as unknown as {inFlight:number}).inFlight===0)).toBe(true),{timeout:3000,interval:5});}
async function fixture(seed=createSave('qa42-profile',now,'UTC','qa42-first'),sink?:EventSink){
 const rows:ProductEvent[]=[],m=measurement(sink??{send:e=>{rows.push(e);}}),data=new Map<string,string>();let serial=0,time=now;
 const repo=new SaveRepository({getItem:async k=>data.get(k)??null,setItem:async(k,v)=>{data.set(k,v);},removeItem:async k=>{data.delete(k);}},()=>seed);
 const s=new GameSession(await repo.load(),repo,()=>`qa42-op-${++serial}`,()=>time,m);
 return {s,m,rows,repo,data,date:(t:string)=>{time=t;},events:(name:string)=>rows.filter(e=>e.name===name)};
}
const first={type:'PlaceFromTray',tokenId:'t0',cellId:2} as const;
const answers={...JSON.parse(readFileSync('docs/spec/product/content_v2/author_solutions.json','utf8')),...JSON.parse(readFileSync('docs/spec/product/content_v09/author_solutions.json','utf8'))};
async function solve(s:GameSession){const p=getPuzzle(s.state.attempt.puzzleId);for(const c of p.cells.filter(c=>c.given===undefined)){
 const a=s.state.attempt;if(p.tray[Number(a.placements[c.id]?.slice(1))]===answers[p.puzzleId].answer[c.id])continue;
 const used=new Set(Object.values(a.placements)),i=p.tray.findIndex((v,i)=>v===answers[p.puzzleId].answer[c.id]&&!used.has('t'+i));expect(i).toBeGreaterThanOrEqual(0);await s.command({type:'PlaceFromTray',tokenId:'t'+i,cellId:c.id},1);
}}
afterEach(()=>{vi.restoreAllMocks();clients.length=0;});
describe('P2 #42 app-owned schema; synthetic QA, no external transport',()=>{
 it('fresh first frame is separate from preissued FTUE; one accepted first action and completion receipt',async()=>{
  const f=await fixture();await f.s.restore();f.m.playable(f.s.state);f.m.playable(f.s.state);await drained();
  expect(f.rows.map(e=>e.name)).toEqual(['first_playable_open']);const before=structuredClone(f.s.state);
  await f.s.command(first,2);await drained();
  for(const name of ['puzzle_started_by_player','puzzle_first_action','puzzle_completed','puzzle_summary'])expect(f.events(name)).toHaveLength(1);
  expect(f.events('puzzle_started_by_player')[0]!.params).toEqual({entry:'preissued'});
  const receipt=f.s.state.result!;expect(f.events('puzzle_completed')[0]!.params).toEqual({first:true,activeSeconds:2,assisted:false,coins:receipt.coins,xp:receipt.xp});
  expect(f.events('puzzle_summary')[0]!.params).toEqual({reason:'completed',activeSeconds:2,coverage:'complete',mistakes:0,undo:0,explain:0,reveal:0});
  const same:ProductEvent[]=[],m=measurement({send:e=>{same.push(e);}});m.committed(before,f.s.state,{type:'command',action:first.type,wrong:false,operation:'op'},2);await drained();
  expect(same.find(e=>e.name==='puzzle_completed')?.eventId).toBe(f.events('puzzle_completed')[0]!.eventId);
  await f.s.navigate('home');await f.s.openCampaign();await drained();expect(f.events('puzzle_completed')).toHaveLength(1);
  for(const e of f.rows){expect(e.schemaVersion).toBe(1);expect(e.channel).toBe('test');expect(e.eventId).toMatch(/^[a-f0-9]{64}$/);expect(e.attemptKey).toMatch(/^[a-f0-9]{64}$/);expect(JSON.stringify(e)).not.toContain('qa42-profile');expect(JSON.stringify(e)).not.toContain('qa42-first');expect(Object.keys(e.params).sort()).toEqual([...eventFields[e.name]].sort());}
 });
 it('failed and pending writes cannot emit a committed milestone; successful retry retains receipt key',async()=>{
  const f=await fixture();const commit=f.repo.commit.bind(f.repo);let release!:()=>void;vi.spyOn(f.repo,'commit').mockImplementationOnce(async(a,b)=>{await new Promise<void>(r=>{release=r;});return commit(a,b);});
  const work=f.s.command(first);await tick();expect(f.rows).toHaveLength(0);expect(f.s.writing).toBe(true);release();await work;await drained();expect(f.events('puzzle_completed')).toHaveLength(1);
  const g=await fixture();vi.spyOn(g.repo,'commit').mockRejectedValueOnce(Error('disk error must never enter telemetry'));await expect(g.s.command(first)).rejects.toThrow();await drained();expect(g.rows).toEqual([]);expect(g.s.state.result).toBeNull();await g.s.command(first);await drained();expect(g.events('puzzle_completed')).toHaveLength(1);
 });
 it('replay is its own attempt and repeat completion pays the actual zero reward; render/reload is not a completion',async()=>{
  const f=await fixture();await solve(f.s);await f.s.restart();await solve(f.s);await drained();const wins=f.events('puzzle_completed');expect(wins).toHaveLength(2);expect(wins[1]!.params).toMatchObject({first:false,coins:0,xp:0});expect(wins[0]!.attemptKey).not.toBe(wins[1]!.attemptKey);expect(f.events('puzzle_restarted')).toHaveLength(1);expect(f.events('result_action').map(e=>(e.params as any).action)).toEqual(['replay']);
  const restored=await f.repo.load(),fresh=measurement({send:e=>{f.rows.push(e);}});fresh.playable(restored);fresh.committed(restored,restored,{type:'system'},0);await drained();expect(f.events('puzzle_completed')).toHaveLength(2);
 });
 it('accepted entry/leave/resume/restart are deliberate; background checkpoint/settings never manufacture abandonment',async()=>{
  const f=await fixture();await solve(f.s);await f.s.next();await f.s.checkpoint(3);await f.s.update({sound:false},false);await drained();expect(f.events('puzzle_left')).toHaveLength(0);expect(f.events('puzzle_resumed_by_player')).toHaveLength(0);
  await f.s.navigate('home',2);await f.s.openCampaign();await f.s.restart();await f.s.navigate('album');await f.s.navigate('album');await drained();
  expect(f.events('puzzle_left')).toHaveLength(2);expect(f.events('puzzle_resumed_by_player')).toHaveLength(1);expect(f.events('puzzle_restarted')).toHaveLength(1);expect(f.events('album_opened')).toHaveLength(1);
  expect(f.events('puzzle_summary').find(e=>(e.params as any).reason==='left')!.params).toMatchObject({activeSeconds:5,coverage:'complete'});
 });
 it('attempt summaries measure accepted mistakes/undo/help; restored partial history is unavailable',async()=>{
  const f=await fixture();await solve(f.s);await f.s.next();const p=getPuzzle(f.s.state.attempt.puzzleId),cell=p.cells.find(c=>c.given===undefined)!;
  // An actual wrong placement then Undo on the actual board, not lifetime statistics.
  const i=p.tray.findIndex(v=>v!==answers[p.puzzleId].answer[cell.id]);await f.s.command({type:'PlaceFromTray',tokenId:'t'+i,cellId:cell.id},2);await f.s.command({type:'Undo'},1);
  const plan=f.s.prepareHelp('reveal');expect(plan).not.toBeNull();await f.s.help('reveal','help42',f.s.state.attempt.boardRevision,plan,1);await f.s.navigate('home',1);await drained();
  const summary=f.events('puzzle_summary').at(-1)!.params as any;expect(summary).toMatchObject({coverage:'complete',undo:1,reveal:1,explain:0,activeSeconds:5});
  expect(f.events('help_outcome')[0]!.params).toMatchObject({outcome:'applied',stage:'commit',coinsDebited:60,creditsDebited:0});
  const rows:ProductEvent[]=[],m=measurement({send:e=>{rows.push(e);}}),s=new GameSession(await f.repo.load(),f.repo,()=>crypto.randomUUID(),()=>now,m);await s.openCampaign();await s.navigate('home');await drained();expect(rows.find(e=>e.name==='puzzle_summary')!.params).toMatchObject({coverage:'unavailable',mistakes:null,undo:null,explain:null,reveal:null});
 });
 it('help no-step/insufficient/stale/busy/error outcomes have no fabricated debit',async()=>{
  const f=await fixture();await f.s.help('explain','no-step',0,null);const plan=f.s.prepareHelp('reveal')!;await f.s.help('reveal','stale',999,plan);
  f.s.state.profile.coins=0;await f.s.help('reveal','poor',0,plan);
  vi.spyOn(f.repo,'commit').mockRejectedValueOnce(Error('secret SDK-ish detail'));await expect(f.s.help('reveal','error',0,null)).rejects.toThrow();await drained();
  expect(f.events('help_outcome').map(e=>(e.params as any).outcome).sort()).toEqual(['error','insufficient_resource','no_step','stale_snapshot']);for(const e of f.events('help_outcome'))expect(e.params).toMatchObject({coinsDebited:0,creditsDebited:0});expect(JSON.stringify(f.rows)).not.toContain('secret');expect(f.events('puzzle_started_by_player')).toHaveLength(0);
 });
 it('late earned after cancellation and duplicate delivery produces exactly one observed applied delta',async()=>{
  const f=await fixture(),request=(await f.s.beginReward('hint'))!;await f.s.acceptReward({...request,outcome:'cancelled'},()=>true);await f.s.acceptReward({...request,outcome:'earned'},()=>true);await f.s.acceptReward({...request,outcome:'earned'},()=>true);await drained();
  for(const name of ['reward_settled','ad_reward_settled']){expect(f.events(name)).toHaveLength(1);expect(f.events(name)[0]!.params).toEqual({kind:'hint',target:'profile',coins:0,credits:1,lives:0});}
  expect(f.s.state.profile.hintCredits).toBe(1);expect(f.events('puzzle_started_by_player')).toHaveLength(0);
 });
 it('Daily, real quest-set receipt, part/rank/badge and league points use actual completion receipts',async()=>{
  const baseline=JSON.parse(readFileSync('docs/acceptance/playtest41/baseline-inputs.json','utf8'));const q=baseline.cases.find((x:any)=>x.name==='monthly-trophy'),f=await fixture(decodeSave(q.seed));f.date(q.now);
  await f.s.navigate('home');await f.s.openDaily(f.s.state.attempt.dayKey!);await f.s.command(q.last);await drained();
  expect(f.events('daily_started')).toHaveLength(1);expect(f.events('daily_completed')).toHaveLength(1);expect(f.events('puzzle_completed')).toHaveLength(1);const r=f.s.state.result!;expect((f.events('puzzle_completed')[0]!.params as any).coins).toBe(r.coins);
  expect(f.events('league_points_applied')).toHaveLength(r.league?.points?1:0);expect(f.events('workshop_part_earned')).toHaveLength(r.fragments?1:0);expect(f.events('achievement_earned')).toHaveLength(r.badges?.length??0);
  // Actual refresh after a future logical day issues a new set, without a player-start event.
  f.date('2026-12-02T12:00:00Z');await f.s.refreshDay();await drained();expect(f.events('quest_set_issued')).toHaveLength(1);expect(f.events('daily_started')).toHaveLength(1);
 });
 it('enabled observer and disabled observer produce byte-identical game state/storage for the same accepted operations',async()=>{
  const enabled=await fixture(),off=await fixture(),disabled=new GameSession(await off.repo.load(),off.repo,(()=>{let i=0;return ()=>`qa42-op-${++i}`;})(),()=>now,measurement());
  const operations=[(s:GameSession)=>s.command(first,2),(s:GameSession)=>s.next(),(s:GameSession)=>s.checkpoint(3),(s:GameSession)=>s.navigate('home',1),(s:GameSession)=>s.openCampaign(),(s:GameSession)=>s.restart(),(s:GameSession)=>s.update({sound:false,vibration:false},false)];
  for(const op of operations){await op(enabled.s);await op(disabled);expect(enabled.s.state).toEqual(disabled.state);expect([...enabled.data]).toEqual([...off.data]);}
  await drained();expect(enabled.rows.length).toBeGreaterThan(0);
 });
 it('parked-mode entry keeps a real parked attempt and does not count a failed replacement prompt',async()=>{
  const f=await fixture();for(let i=0;i<3;i++){await solve(f.s);await drained();await f.s.next();}
  const old=f.s.state.attempt.id;expect(await f.s.openFreeTrack('relax')).toBe('opened');await drained();expect(f.s.state.meta.inactive.campaign!.attempt.id).toBe(old);expect(f.events('puzzle_parked')).toHaveLength(1);
  const puzzle=getPuzzle(f.s.state.attempt.puzzleId),cell=puzzle.cells.find(c=>c.given===undefined)!;
  await f.s.command({type:'PlaceFromTray',tokenId:'t0',cellId:cell.id});
  const current=f.s.state.attempt.id;expect(await f.s.openFreeTrack('relax',false,0,true)).toBe('confirm_replace');await drained();expect(f.events('puzzle_restarted')).toHaveLength(0);expect(f.s.state.attempt.id).toBe(current);
 });
 it('actual rich receipt emits full-set, instrument, rank and badges only after its confirming write',async()=>{
  const baseline=JSON.parse(readFileSync('docs/acceptance/playtest41/baseline-inputs.json','utf8')),q=baseline.cases.find((x:any)=>x.name==='monthly-trophy'),seed=structuredClone(q.seed) as Save;
  seed.profile.solvedIds=[...new Set([...Object.values(seed.meta.inactive).filter(slot=>slot.attempt.status==='won').map(slot=>slot.attempt.puzzleId),...boards.filter(p=>p.puzzleId!==seed.attempt.puzzleId).map(p=>p.puzzleId)])].slice(0,config.collection.fragmentWinThresholds[7]!-1);seed.profile.fragments=7;seed.profile.paidCardIds=config.cards.slice(0,1).map(card=>card.id);seed.profile.xp=rankThreshold(seed.profile.rank)-1;
  const set=seed.meta.quests!;set.slots[0]!.progress=1;set.slots[0]!.paid=false;for(const slot of set.slots.slice(1)){slot.progress=slot.target;slot.paid=true;}
  seed.meta.slotReceipts=seed.meta.slotReceipts.filter(k=>!k.startsWith(set.dayKey+':'));seed.meta.slotReceipts.push(set.dayKey+':1',set.dayKey+':2');seed.meta.contributedIds=seed.meta.contributedIds.filter(id=>id!==seed.attempt.puzzleId);
  const f=await fixture(decodeSave(seed));f.date(q.now);await f.s.command(q.last);await drained();expect(f.s.state.result!.cardCoins).toBe(config.collection.cardRewardCoins);expect(f.events('instrument_earned')).toHaveLength(1);expect(f.events('rank_up')).toHaveLength(1);expect(f.events('quest_set_completed')).toHaveLength(1);expect(f.events('workshop_part_earned')[0]!.params).toEqual({count:1});
 });
 it.runIf(leagueEnabled)('only accepted League join, never ordinary refresh, emits joined once',async()=>{
  const f=await fixture();expect(await f.s.enterLeague()).toBe(true);await f.s.refreshDay();await f.s.navigate('league');await f.s.enterLeague();await drained();expect(f.events('league_joined')).toHaveLength(1);expect(f.events('puzzle_started_by_player')).toHaveLength(0);
 });
 it('late continuation settles the actual parked Daily attempt; expired target never emits a payout',async()=>{
  const baseline=JSON.parse(readFileSync('docs/acceptance/playtest41/baseline-inputs.json','utf8')),q=baseline.cases.find((x:any)=>x.name==='monthly-trophy'),seed=structuredClone(q.seed) as Save;seed.attempt.status='out-of-lives';seed.attempt.lives=0;
  const f=await fixture(decodeSave(seed));f.date(q.now);const request=(await f.s.beginReward('continue'))!;expect(request).not.toBeNull();await f.s.navigate('home');await f.s.openCampaign();await f.s.acceptReward({...request,outcome:'earned'},()=>true);await f.s.acceptReward({...request,outcome:'earned'},()=>true);await drained();expect(f.events('reward_settled')).toHaveLength(1);expect(f.events('reward_settled')[0]!.params).toEqual({kind:'continue',target:'attempt',coins:0,credits:0,lives:1});
  const g=await fixture(decodeSave(seed));g.date(q.now);const expired=(await g.s.beginReward('continue'))!;await g.s.restart();await g.s.acceptReward({...expired,outcome:'earned'},()=>true);await drained();expect(g.s.state.ads.requests[expired.id]!.settlement).toBe('expired');expect(g.events('reward_settled')).toHaveLength(0);
 });
 it('busy/failed help attempt does not consume the later committed outcome of the same operation',async()=>{
  const f=await fixture(),plan=f.s.prepareHelp('reveal')!;await f.s.update({},true);await f.s.help('reveal','retry-operation',0,plan);await f.s.update({},false);vi.spyOn(f.repo,'commit').mockRejectedValueOnce(Error('failed write'));await expect(f.s.help('reveal','retry-operation',0,plan)).rejects.toThrow();await f.s.help('reveal','retry-operation',0,plan);await drained();expect(f.events('help_outcome').map(e=>(e.params as any).outcome).sort()).toEqual(['applied','busy','error']);expect(f.s.state.profile.coins).toBe(config.initialCoins-60+(f.s.state.result?.coins??0));
 });
 it('actual legacy quest reachability replacement is measured without changing its paid/partial siblings',async()=>{
  const baseline=JSON.parse(readFileSync('docs/acceptance/playtest41/baseline-inputs.json','utf8')),q=baseline.cases.find((x:any)=>x.name==='monthly-trophy'),seed=structuredClone(q.seed) as Save,set=seed.meta.quests!;
  set.slots=['win1','endless','eq6'].map(goalId=>({goalId,target:goals.get(goalId)!.goal,progress:0,paid:false}));set.replacements=[];set.witness=[];seed.meta.slotReceipts=seed.meta.slotReceipts.filter(k=>!k.startsWith(set.dayKey+':'));
  const f=await fixture(decodeSave(seed));f.date(q.now);await f.s.refreshDay();await drained();expect(f.s.state.meta.quests!.replacements.length).toBeGreaterThan(0);expect(f.events('quest_set_replaced')).toHaveLength(f.s.state.meta.quests!.replacements.length);expect(f.events('quest_set_issued')).toHaveLength(0);
 });
 it('counts a real contradictory equation once, independently of lifetime mistakes and Undo totals',async()=>{
  const seed=createSave('qa42-old-career',now,'UTC','qa42-new-field12'),p=campaignPuzzle(11,seed.contentVersion);seed.profile.campaignCursor=11;seed.profile.solvedIds=campaignSequence(seed.contentVersion).slice(0,11);seed.profile.fragments=config.collection.fragmentWinThresholds.filter(n=>n<=11).length;seed.profile.paidCardIds=config.cards.slice(0,Math.floor(seed.profile.fragments/4)).map(c=>c.id);seed.attempt=createAttempt(p,'qa42-new-field12');seed.career.modes.campaign.mistakes=999;seed.career.modes.campaign.undos=888;
  const f=await fixture(decodeSave(seed));let plan:{tokenId:string;cellId:number}[]|undefined;
  for(const eq of p.equations){const blank=eq.cells.filter(id=>p.cells.find(c=>c.id===id)!.given===undefined);if(!blank.length)continue;const used=new Set<string>(),moves=[];for(const cellId of blank.slice(0,-1)){const i=p.tray.findIndex((v,i)=>v===answers[p.puzzleId].answer[cellId]&&!used.has('t'+i));if(i<0)break;used.add('t'+i);moves.push({tokenId:'t'+i,cellId});}const last=blank.at(-1)!,wrong=p.tray.findIndex((v,i)=>v!==answers[p.puzzleId].answer[last]&&!used.has('t'+i));if(moves.length===blank.length-1&&wrong>=0){plan=[...moves,{tokenId:'t'+wrong,cellId:last}];break;}}
  expect(plan).toBeDefined();for(const move of plan!.slice(0,-1))await f.s.command({type:'PlaceFromTray',...move},1);const wrong=await f.s.command({type:'PlaceFromTray',...plan!.at(-1)!},2);expect(wrong.cue).toBe('wrong');await f.s.command({type:'Undo'},1);await f.s.navigate('home',1);await drained();expect(f.events('puzzle_summary').at(-1)!.params).toMatchObject({coverage:'complete',mistakes:1,undo:1,activeSeconds:plan!.length+3});expect(f.s.state.career.modes.campaign.mistakes).toBe(1000);expect(f.s.state.career.modes.campaign.undos).toBe(889);
 });
 it.each(['unknown','declined','minor'] as const)('delivered default is no-op for %s, including all gameplay/ad inputs; no identifiers/network computed',async privacy=>{
  const digest=vi.spyOn(crypto.subtle,'digest'),network=vi.spyOn(globalThis,'fetch').mockRejectedValue(Error('network forbidden'));
  const f=await fixture(),m=measurement();const s=new GameSession(await f.repo.load(),f.repo,()=>`off-${privacy}`,()=>now,m);m.playable(s.state);await s.command(first);m.ad(s.state,'ad_impression','x',{format:'banner'});m.input(s.state,true);await drained();expect(digest).not.toHaveBeenCalled();expect(network).not.toHaveBeenCalled();expect(m.enabled).toBe(false);expect(s.state.profile.coins).toBe(f.s.state.profile.coins+s.state.result!.coins);
 });
 it.each(['throw','rejected','hung','slow'] as const)('%s sink cannot gate save, action, time or completion; outstanding work is bounded',async kind=>{
  const sent:ProductEvent[]=[],sink:EventSink={send:e=>{sent.push(e);if(kind==='throw')throw Error('offline');if(kind==='rejected')return Promise.reject(Error('offline'));if(kind==='hung')return new Promise(()=>{});return new Promise(r=>setTimeout(r,80));}},f=await fixture(undefined,sink);
  for(let i=0;i<100;i++)f.m.ad(f.s.state,'ad_intent','key'+i,{format:'rewarded'});
  await f.s.command(first,4);expect(f.s.state.attempt.status).toBe('won');expect(f.s.writing).toBe(false);expect(f.s.state.attempt.elapsedPlaying).toBe(4);await vi.waitFor(()=>expect(sent.length).toBeGreaterThan(0));if(kind!=='hung')await drained();expect(sent.length).toBeLessThanOrEqual(32);
 });
 it('allowlist drops payload injection, missing keys, nonfinite and oversized values',async()=>{
  const f=await fixture();f.m.emit(f.s.state,'album_opened','bad',{profileId:'raw'} as any);f.m.emit(f.s.state,'puzzle_completed','bad2',{first:true} as any);f.m.emit(f.s.state,'ad_return_to_input','bad3',{format:'rewarded',latencyMs:Infinity});f.m.emit(f.s.state,'achievement_earned','bad4',{achievement:'x'.repeat(97)});await drained();expect(f.rows).toEqual([]);
 });
 it('return-to-input waits for aggregate UI availability and retains first measured terminal time',async()=>{
  const f=await fixture();vi.spyOn(performance,'now').mockReturnValue(100);f.m.terminalForInput('show','rewarded');f.m.input(f.s.state,false);await drained();expect(f.events('ad_return_to_input')).toHaveLength(0);vi.mocked(performance.now).mockReturnValue(145);f.m.terminalForInput('show','rewarded');f.m.input(f.s.state,true);f.m.input(f.s.state,true);await drained();expect(f.events('ad_return_to_input')[0]!.params).toEqual({format:'rewarded',latencyMs:45});expect(f.events('ad_return_to_input')).toHaveLength(1);
 });
});

class ScriptedNative {
 listeners=new Map<string,Set<(v:any)=>void>>();admitted=true;live:any;resolve!:(r:any)=>void;
 async availability(){return {rewarded:true,interstitial:true,banner:true,protocolVersion:4};}
 async pendingRewards(){return {receipts:[]};}async acknowledge(){}async setBanner(){}
 async addListener(n:string,cb:(v:any)=>void){const set=this.listeners.get(n)??new Set();set.add(cb);this.listeners.set(n,set);return {remove:async()=>{set.delete(cb);}};}
 emit(n:string,v:any){for(const cb of this.listeners.get(n)??[])cb(v);}
 async showRewarded(r:any){this.live=r;if(this.admitted)this.emit('fullscreenOpened',{presentationId:r.presentationId});return new Promise<any>(yes=>{this.resolve=yes;});}
 async showInterstitial(r:any){return this.showRewarded(r);}async cancelUnopened(){return {state:'closed'};}async reconcileReward(){return {state:'unknown'};}
 diagnostic(phase:string,outcome='none',operation=this.live.presentationId){this.emit('adDiagnostic',{format:'rewarded',phase,operation,outcome,extra:'must not escape'});}
 close(evidence:string){this.emit('fullscreenClosed',{presentationId:this.live.presentationId,result:evidence==='sdk-failed-before-shown'?'failed':'shown',evidence});}
}
describe('P2 #42 real adapter/controller classification with scripted native callbacks, not live SDK',()=>{
 it.each(['sdk-failed-before-shown','sdk-dismissed','sdk-failed-after-shown'] as const)('%s admission is not shown or impression; independent callbacks and settlements',async evidence=>{
  const f=await fixture(),native=new ScriptedNative(),controller=new AdsController(f.s,createAndroidAdsProvider(native as unknown as NativeAds),()=>{},()=>{});controller.start();await drained();const show=controller.reward('hint',0);await drained();expect(f.events('ad_admitted')).toHaveLength(1);expect(f.events('ad_shown')).toHaveLength(0);expect(f.events('ad_impression')).toHaveLength(0);
  if(evidence!=='sdk-failed-before-shown'){native.diagnostic('shown');native.diagnostic('shown');native.diagnostic('impression');native.diagnostic('reward_callback','earned');native.emit('rewardSettled',{id:native.live.id,profileId:native.live.profileId,outcome:'earned'});}
  native.close(evidence);await show;await drained();expect(f.events('ad_terminal')).toHaveLength(1);expect(f.events('ad_terminal')[0]!.params).toMatchObject({outcome:evidence==='sdk-failed-before-shown'?'failed':'shown',evidence});expect(f.events('ad_shown')).toHaveLength(evidence==='sdk-failed-before-shown'?0:1);expect(f.events('ad_impression')).toHaveLength(evidence==='sdk-failed-before-shown'?0:1);expect(f.events('reward_settled')).toHaveLength(evidence==='sdk-failed-before-shown'?0:1);expect(JSON.stringify(f.rows)).not.toContain('must not escape');controller.dispose();
 });
 it('load-result is callback only; banner visible intent is never an impression; unavailable provider does not fabricate load',async()=>{
  const f=await fixture(),native=new ScriptedNative(),controller=new AdsController(f.s,createAndroidAdsProvider(native as unknown as NativeAds),()=>{},()=>{});controller.start();await drained();controller.updateBanner(true);native.emit('adDiagnostic',{format:'banner',phase:'load_result',operation:'b1',outcome:'failed'});await drained();expect(f.events('ad_load_result')).toHaveLength(1);expect(f.events('ad_impression')).toHaveLength(0);
  native.availability=async()=>({rewarded:false,interstitial:false,banner:false,protocolVersion:4});controller.refresh();await drained();await controller.reward('hint',0);await drained();expect(f.events('ad_eligibility').at(-1)!.params).toMatchObject({eligible:false,reason:'provider-unavailable'});expect(f.events('ad_load_result')).toHaveLength(1);expect(f.s.state.ads.requests).toEqual({});controller.dispose();
 });
 it('unknown native admission is censored, keeps the blocker and never pretends a return to input',async()=>{
  const f=await fixture(),native=new ScriptedNative();native.admitted=false;let blocked=false;const c=new AdsController(f.s,createAndroidAdsProvider(native as unknown as NativeAds),v=>{blocked=v;},()=>{});c.start();await drained();const work=c.reward('hint',0);await vi.waitFor(()=>expect(f.events('ad_terminal').some(e=>(e.params as any).outcome==='unknown')).toBe(true),{timeout:3000});expect(blocked).toBe(true);expect(f.events('ad_return_to_input')).toHaveLength(0);native.close('sdk-failed-before-shown');await work;await drained();expect(blocked).toBe(false);expect(f.events('ad_terminal').map(e=>(e.params as any).outcome).sort()).toEqual(['failed','unknown']);c.dispose();
 });
 it('default controller does not even subscribe to optional diagnostics',async()=>{
  const f=await fixture(),s=new GameSession(await f.repo.load(),f.repo,()=>crypto.randomUUID()),native=new ScriptedNative(),controller=new AdsController(s,createAndroidAdsProvider(native as unknown as NativeAds),()=>{},()=>{});controller.start();await drained();expect(native.listeners.has('adDiagnostic')).toBe(false);controller.dispose();
 });
});
