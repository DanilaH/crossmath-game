import type {RaceResult,RaceSource} from '../meta/starRace';
import type {RaceStrength} from '../meta/starRaceClock';
import type { Save, HelpReceipt } from '../app/model';
import type { Attempt, BoardAction } from '../core/types';
import { getPuzzle } from '../content/catalog';
import type { RewardKind } from '../platform/adState';
import type {ReviewStatus} from '../platform/androidReview';
import { versionCode } from '../../android-project.json';
import { version } from '../../package.json';

export type EntrySource='first-action'|'campaign'|'free'|'daily'|'quest'|'next'|'replay'|'resume'|'navigation'|'help'|'ad'|'system';
type Summary={reason:'completed'|'left'|'parked'|'restarted';activeSeconds:number;coverage:'complete'|'unavailable';mistakes:number|null;undo:number|null;explain:number|null;reveal:number|null};
type AdFormat='rewarded'|'interstitial'|'banner';
export interface EventParams {
 first_playable_open:Record<string,never>;
 conscious_play_day:Record<string,never>;
 review_request:Record<string,never>; review_flow:{phase:'prepare'|'launch';status:ReviewStatus};
 race_offered:{surface:RaceSource};
 race_started:{surface:RaceSource;first:boolean;fee:number;policy:string;mode:'campaign'|'free';tier:RaceResult['tier'];pace:number;botA:RaceStrength;botB:RaceStrength};
 race_stars:{mode:'campaign'|'free';tier:RaceResult['tier'];stars:number};
 race_finished:{reason:RaceResult['reason'];place:number|null;score:number;botAScore:number;botBScore:number;wallSeconds:number;activeSeconds:number;mode:'campaign'|'free';tier:RaceResult['tier'];fee:number;prize:number;net:number;initialPace:number;finalPace:number};
 race_restored:{active:boolean};
 race_anomaly:{reason:'clock-rollback'|'clock-forward'|'forced-ad-skipped'|'technical'};
 daily_streak_extended:{count:number;best:number};
 reminder_choice:{choice:'enabled'|'declined'}; reminder_permission_status:{granted:boolean}; reminder_open:Record<string,never>;
 puzzle_started_by_player:{entry:'new'|'preissued'};
 puzzle_resumed_by_player:Record<string,never>;
 puzzle_first_action:{activeSeconds:number;latencyMs:number|null};
 puzzle_completed:{first:boolean;activeSeconds:number;assisted:boolean;coins:number;xp:number};
 puzzle_summary:Summary;
 puzzle_left:{destination:string}; puzzle_parked:{destination:string}; puzzle_restarted:Record<string,never>;
 help_requested:{kind:'explain'|'reveal';quoteCoins:number;quoteCredits:number;balanceCoins:number;balanceCredits:number;available:boolean};
 help_outcome:{kind:'explain'|'reveal';outcome:HelpReceipt['outcome']|'error';stage:'quote'|'commit'|'attempt';coinsDebited:number;creditsDebited:number};
 reward_settled:{kind:RewardKind;target:'profile'|'attempt'|'result';coins:number;credits:number;lives:number};
 daily_offered:{surface:'home'|'calendar';day:string}; daily_started:{day:string}; daily_completed:{day:string};
 quest_set_issued:{issue:number}; quest_set_replaced:{slot:number}; quest_set_completed:Record<string,never>;
 league_joined:Record<string,never>; league_points_applied:{points:number}; rank_up:{from:number;to:number};
 workshop_part_earned:{count:number}; instrument_earned:{count:number;coins:number}; achievement_earned:{achievement:string};
 result_action:{action:'next'|'home'|'replay'|'detail'}; album_opened:Record<string,never>;
 ad_intent:{format:AdFormat}; ad_eligibility:{format:AdFormat;eligible:boolean;reason:string};
 ad_load_result:{format:AdFormat;outcome:'loaded'|'failed'|'timeout'};
 ad_admitted:{format:AdFormat}; ad_shown:{format:AdFormat}; ad_impression:{format:AdFormat};
 ad_terminal:{format:AdFormat;outcome:'shown'|'failed'|'unavailable'|'cancelled'|'unknown';evidence:'sdk-dismissed'|'sdk-failed-before-shown'|'sdk-failed-after-shown'|'legacy'|'none'};
 ad_reward_callback:{outcome:'earned'|'failed'|'cancelled';evidence:'sdk'|'durable-receipt'};
 ad_reward_settled:EventParams['reward_settled'];
 ad_return_to_input:{format:AdFormat;latencyMs:number|null};
}
export type EventName=keyof EventParams;
export type ProductEvent<N extends EventName=EventName>={schemaVersion:1;eventId:string;cohortKey:string;attemptKey:string|null;clientVersion:string;versionCode:number;contentVersion:string;balanceVersion:string;channel:'demo'|'test'|'production';mode:Exclude<Attempt['mode'],'endless'>|null;difficulty:ReturnType<typeof getPuzzle>['difficulty']|null;puzzleId:string|null;profileDay:string;entrySource:EntrySource;name:N;params:Readonly<EventParams[N]>};
export interface EventSink { send(event:Readonly<ProductEvent>):void|Promise<void> }
export type MeasurementCause=
 |{type:'system'}|{type:'command';action:BoardAction['type'];wrong:boolean;operation:string}
 |{type:'help';operation:string;receipt:HelpReceipt}
 |{type:'entry';source:EntrySource;replacing?:boolean;resumed?:boolean}
 |{type:'navigate';screen:string;resultAction:'home'|'next'}|{type:'restart'}|{type:'join-league'}|{type:'reward';id:string;coins:number;credits:number;lives:number};

const fields:{[K in EventName]:readonly (keyof EventParams[K])[]}={
 first_playable_open:[],conscious_play_day:[],review_request:[],review_flow:['phase','status'],puzzle_started_by_player:['entry'],puzzle_resumed_by_player:[],puzzle_first_action:['activeSeconds','latencyMs'],puzzle_completed:['first','activeSeconds','assisted','coins','xp'],
 race_offered:['surface'],race_started:['surface','first','fee','policy','mode','tier','pace','botA','botB'],
 race_stars:['mode','tier','stars'],race_finished:['reason','place','score','botAScore','botBScore','wallSeconds','activeSeconds','mode','tier','fee','prize','net','initialPace','finalPace'],
 race_restored:['active'],race_anomaly:['reason'],
 daily_streak_extended:['count','best'],reminder_choice:['choice'],reminder_permission_status:['granted'],reminder_open:[],
 puzzle_summary:['reason','activeSeconds','coverage','mistakes','undo','explain','reveal'],puzzle_left:['destination'],puzzle_parked:['destination'],puzzle_restarted:[],
 help_requested:['kind','quoteCoins','quoteCredits','balanceCoins','balanceCredits','available'],help_outcome:['kind','outcome','stage','coinsDebited','creditsDebited'],reward_settled:['kind','target','coins','credits','lives'],
 daily_offered:['surface','day'],daily_started:['day'],daily_completed:['day'],quest_set_issued:['issue'],quest_set_replaced:['slot'],quest_set_completed:[],league_joined:[],league_points_applied:['points'],rank_up:['from','to'],workshop_part_earned:['count'],instrument_earned:['count','coins'],achievement_earned:['achievement'],result_action:['action'],album_opened:[],
 ad_intent:['format'],ad_eligibility:['format','eligible','reason'],ad_load_result:['format','outcome'],ad_admitted:['format'],ad_shown:['format'],ad_impression:['format'],ad_terminal:['format','outcome','evidence'],ad_reward_callback:['outcome','evidence'],ad_reward_settled:['kind','target','coins','credits','lives'],ad_return_to_input:['format','latencyMs'],
};
for(const keys of Object.values(fields))Object.freeze(keys);
export const eventFields=Object.freeze(fields);
const sourceSet=new Set<EntrySource>(['first-action','campaign','free','daily','quest','next','replay','resume','navigation','help','ad','system']);
type AttemptContext=Pick<Attempt,'id'|'puzzleId'|'mode'>;
interface Counts {complete:boolean;mistakes:number;undo:number;explain:number;reveal:number;started:boolean;first:boolean;source:EntrySource;presentedAt:number|null}
const pristine=(a:Attempt)=>a.boardRevision===0&&a.elapsedPlaying===0&&a.commandIds.length===0&&a.history.length===0&&Object.keys(a.placements).length===0&&a.hintsUsed===0&&!a.assisted;
const hash=async(value:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('crossmath.measure.v1:'+value)))).map(x=>x.toString(16).padStart(2,'0')).join('');

/** App-owned, bounded observation. Default builds have no sink. Never holds economic authority. */
export class Measurements {
 private readonly attempts=new Map<string,Counts>();
 private readonly seen=new Set<string>();
 private inFlight=0;
 private deliveryEpoch=0;
 private suspended=false;
 private opened=false;
 private readonly visits=new Map<string,number>();
 private readonly returnKeys=new Set<string>();
 private pendingReturn:{key:string;format:AdFormat;at:number}|undefined;
 constructor(private readonly sink?:EventSink,private readonly channel:'demo'|'test'|'production'='test'){}
 get enabled():boolean{return this.sink!==undefined&&!this.suspended;}
 /** Retire in-flight hashes without reviving them on an immediate reattach. */
 suspendDelivery():void {
  if(this.suspended)return;
  this.suspended=true;++this.deliveryEpoch;
  // The app may continue playing while the observer is retired: never report
  // complete attempt counters or a return-to-input latency across that gap.
  for(const count of this.attempts.values()){count.complete=false;count.presentedAt=null;}
  this.pendingReturn=undefined;
 }
 resumeDelivery():void { this.suspended=false; }
 private counts(a:Attempt):Counts {
  let c=this.attempts.get(a.id);if(!c){c={complete:pristine(a),mistakes:0,undo:0,explain:0,reveal:0,started:false,first:false,source:'system',presentedAt:null};this.attempts.set(a.id,c);if(this.attempts.size>32)this.attempts.delete(this.attempts.keys().next().value!);}return c;
 }
 emit<N extends EventName>(save:Save,name:N,key:string,params:EventParams[N],source:EntrySource='system',attempt:AttemptContext|null=save.attempt):void {
  if(!this.sink||this.suspended||attempt?.mode==='endless'||this.inFlight>=32)return;
  try{
   if(['album_opened','quest_set_issued','quest_set_replaced','quest_set_completed','league_joined'].includes(name))attempt=null;
   if(!sourceSet.has(source)||!Object.hasOwn(fields,name))return;
   if(source==='system'&&attempt)source=this.attempts.get(attempt.id)?.source??source;
   const allowed=fields[name] as readonly string[],input=params as Record<string,unknown>;
   if(Object.keys(input).some(k=>!allowed.includes(k))||allowed.some(k=>!Object.hasOwn(input,k)))return;
   if(name.startsWith('ad_')&&'format' in input&&!['banner','interstitial','rewarded'].includes(String(input.format)))return;
   if(name==='ad_eligibility'&&!['eligible','disposed','fullscreen-in-flight','provider-unavailable','unsupported-placement','pending-receipt','ineligible-target','no-result','gate-or-result-protected','unknown'].includes(String(input.reason)))return;
   const payload:Record<string,string|number|boolean|null>={};
   for(const k of allowed){const v=input[k];if(v!==null&&typeof v!=='boolean'&&!(typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e12)&&!(typeof v==='string'&&v.length<=96))return;payload[k]=v as string|number|boolean|null;}
   const identity=JSON.stringify([save.profile.id,name,key]);if(this.seen.has(identity))return;
   this.seen.add(identity);if(this.seen.size>512)this.seen.delete(this.seen.values().next().value!);
   // Capture bounded primitive fields before returning to the caller. Never retain a Save in a queue.
   const context={schemaVersion:1 as const,clientVersion:version,versionCode,contentVersion:save.contentVersion,balanceVersion:save.balanceVersion,channel:this.channel,mode:attempt?.mode??null,difficulty:attempt?getPuzzle(attempt.puzzleId).difficulty:null,puzzleId:attempt?.puzzleId??null,profileDay:save.meta.effectiveDay,entrySource:source,name,params:Object.freeze(payload)};
   const profile=save.profile.id,attemptId=attempt?.id,epoch=this.deliveryEpoch;++this.inFlight;
   void Promise.all([hash(identity),hash('cohort:'+profile),attemptId?hash(JSON.stringify(['attempt',profile,attemptId])):Promise.resolve(null)]).then(async([eventId,cohortKey,attemptKey])=>{
    if(this.suspended||epoch!==this.deliveryEpoch)return;
    await this.sink!.send(Object.freeze({...context,eventId:eventId!,cohortKey:cohortKey!,attemptKey:attemptKey!}) as unknown as ProductEvent);
   }).catch(()=>undefined).finally(()=>{--this.inFlight;});
  }catch{/* optional measurement must not change a commit/UI result */}
 }
 raceOffer(save:Save,surface:RaceSource,opportunity?:string):void {
  const generation=save.meta.starRace?.started??0;
  this.emit(save,'race_offered',opportunity??`${surface}:${generation}:${save.meta.effectiveDay}`,{surface},'system',null);
 }
 private raceCommitted(before:Save,after:Save):void {
  const state=after.meta.starRace,prior=before.meta.starRace;
  const entry=state?.entry,active=state?.active;
  if(entry&&active&&entry.id!==prior?.entry?.id)this.emit(after,'race_started',entry.id,{
    surface:entry.source,first:entry.first,fee:entry.fee,policy:entry.policy,mode:entry.mode,tier:entry.tier,pace:active.initialPace,
    botA:active.opponents[0].strength,botB:active.opponents[1].strength,
  },'system',null);
  const result=state?.last;
  if(result&&result.id!==prior?.last?.id)this.raceSettlement(after,result);
 }
 raceSettlement(after:Save,result:RaceResult):void {
  this.emit(after,'race_finished',result.id,{reason:result.reason,place:result.place,score:result.scores[0],
    botAScore:result.scores[1],botBScore:result.scores[2],wallSeconds:(result.end-result.start)/1000,
    activeSeconds:result.activeSeconds,mode:result.mode,tier:result.tier,fee:result.fee,prize:result.prize,net:result.net,
    initialPace:result.initialPace,finalPace:result.finalPace},'system',null);
  for(const [group,stars] of Object.entries(result.gains)){
    const [mode,tier]=group.split(':') as [RaceResult['mode'],RaceResult['tier']];
    this.emit(after,'race_stars',`${result.id}:${group}`,{mode,tier,stars},'system',null);
  }
 }
 playable(save:Save):void {
  if(!this.sink||save.meta.screen!=='play'||save.attempt.mode==='endless'||save.attempt.status!=='playing'||save.attempt.userPaused)return;
  const c=this.counts(save.attempt);if(c.presentedAt===null)c.presentedAt=performance.now();
  if(!this.opened){this.opened=true;this.emit(save,'first_playable_open','first-playable',{});}
 }
 dailyOffered(save:Save,surface:'home'|'calendar',day=save.meta.effectiveDay):void{if(!this.sink)return;const current=save.meta.activeSlot==='daily:'+day?save.attempt:save.meta.inactive['daily:'+day]?.attempt;if(save.meta.completedDates.includes(day)||current&&current.status!=='playing')return;this.emit(save,'daily_offered',day+':'+surface,{surface,day},'daily',null);}
 helpError(save:Save,kind:'explain'|'reveal',operation:string):void{this.emit(save,'help_outcome',operation+':attempt:error',{kind,outcome:'error',stage:'attempt',coinsDebited:0,creditsDebited:0},'help');}
 helpRequested(save:Save,kind:'explain'|'reveal',operation:string,quoteCoins:number,quoteCredits:number,available:boolean):void{
  this.emit(save,'help_requested',operation+':'+kind,{kind,quoteCoins,quoteCredits,balanceCoins:save.profile.coins,balanceCredits:save.profile.hintCredits,available},'help');
 }
 resultAction(save:Save,action:EventParams['result_action']['action']):void {
  if(!this.sink||!save.result)return;
  this.emit(save,'result_action',`${save.result.id}:${action}`,{action},'navigation');
 }
 private start(save:Save,source:EntrySource,entry:'new'|'preissued',resumed=false):void {
  const a=save.attempt;if(a.status!=='playing')return;
  const c=this.counts(a);const visit=(this.visits.get(a.id)??0)+1;this.visits.set(a.id,visit);if(this.visits.size>32)this.visits.delete(this.visits.keys().next().value!);
  if(resumed)this.emit(save,'puzzle_resumed_by_player',`${a.id}:${save.meta.effectiveDay}:${save.revision}:${visit}`,{},source);
  else if(!c.started)this.emit(save,'puzzle_started_by_player',a.id,{entry},source);
  c.started=true;c.source=source;if(a.mode==='daily')this.emit(save,'daily_started',a.id,{day:a.dayKey!},source);
  this.emit(save,'conscious_play_day',save.meta.effectiveDay,{},source);
 }
 private summary(save:Save,a:Attempt,reason:Summary['reason'],key:string):void {
  const c=this.counts(a);this.emit(save,'puzzle_summary',key,{reason,activeSeconds:a.elapsedPlaying,coverage:c.complete?'complete':'unavailable',mistakes:c.complete?c.mistakes:null,undo:c.complete?c.undo:null,explain:c.complete?c.explain:null,reveal:c.complete?c.reveal:null},c.source,a);
 }
 /** Called only AFTER repository confirmation. Cause belongs to that precise operation, never shared UI intent. */
 committed(before:Save,after:Save,cause:MeasurementCause,elapsed:number):void {
  if(!this.sink)return;
  try{
   this.raceCommitted(before,after);
   const a=after.attempt,b=before.attempt;
   if(cause.type==='command'||cause.type==='help'&&cause.receipt.outcome==='applied'){
    const c=this.counts(b);if(!c.started)this.start({...after,attempt:b},'first-action','preissued',!pristine(b));
    this.emit(after,'conscious_play_day',after.meta.effectiveDay,{},c.source);
    if(!c.first){c.first=true;if(c.complete)this.emit(after,'puzzle_first_action',b.id,{activeSeconds:a.elapsedPlaying,latencyMs:c.presentedAt===null?null:Math.round(Math.max(0,performance.now()-c.presentedAt))},c.source);}
    if(cause.type==='command'){if(cause.wrong)c.mistakes++;if(cause.action==='Undo')c.undo++;}
    else c[cause.receipt.kind]++;
   }
   if(cause.type==='help')this.emit(after,'help_outcome',cause.operation+':commit',{kind:cause.receipt.kind,outcome:cause.receipt.outcome,stage:'commit',coinsDebited:cause.receipt.costCoins,creditsDebited:cause.receipt.costCredits},'help');
   if(cause.type==='restart'){
    this.summary(before,b,'restarted',`${b.id}:restart:${a.id}`);this.emit(before,'puzzle_restarted',`${b.id}:${a.id}`,{},'replay');if(before.result)this.resultAction(before,'replay');this.start(after,'replay','new');
   }
   if(cause.type==='entry'){
    if(b.status==='playing'&&(a.id!==b.id||before.meta.screen==='play'&&after.meta.screen!=='play')){
     const previous=after.meta.inactive[before.meta.activeSlot]?.attempt??{...b,elapsedPlaying:b.elapsedPlaying+Math.max(0,elapsed)};
     const parked=previous.id===b.id&&a.id!==b.id&&after.meta.inactive[before.meta.activeSlot]?.attempt.id===b.id;
     this.emit(before,parked?'puzzle_parked':'puzzle_left',`${b.id}:${a.id}:${after.revision}`,{destination:after.meta.activeSlot},cause.source,b);
     this.summary(before,previous,cause.replacing?'restarted':parked?'parked':'left',`${b.id}:leave:${after.revision}`);
     if(cause.replacing)this.emit(before,'puzzle_restarted',`${b.id}:${a.id}`,{},cause.source,b);
    }
    this.start(after,cause.source,'new',cause.resumed??(a.id===b.id||a.boardRevision>0||a.elapsedPlaying>0));
   }
   if(cause.type==='navigate'){
    if(before.meta.screen==='play'&&after.meta.screen!=='play'&&b.status==='playing'){
     const leaveKey=JSON.stringify([b.id,after.meta.effectiveDay,after.revision,b.boardRevision,b.commandIds.at(-1),cause.screen]);
     this.emit(after,'puzzle_left',leaveKey,{destination:cause.screen},'navigation');this.summary(after,a,'left',leaveKey);
    }
    if(after.meta.screen==='play'&&before.meta.screen!=='play')this.start(after,'resume','preissued',!pristine(a));
    if(cause.screen==='album'&&before.meta.screen!=='album')this.emit(after,'album_opened',`${after.meta.effectiveDay}:${after.revision}`,{},'navigation');
    if(before.result&&before.meta.screen==='play'&&after.meta.screen!=='play')this.resultAction(before,cause.resultAction);
   }
   const r=after.result;
   if(r&&r.id!==before.result?.id){
    this.emit(after,'puzzle_completed',r.id,{first:r.first,activeSeconds:r.elapsedPlaying,assisted:a.assisted,coins:r.coins,xp:r.xp});
    this.summary(after,a,'completed',r.id);
    if(a.mode==='daily'&&a.dayKey)this.emit(after,'daily_completed',r.id,{day:a.dayKey});
    if(r.dailyStreakCount&&after.meta.dailyStreak)this.emit(after,'daily_streak_extended',r.id,{count:r.dailyStreakCount,best:after.meta.dailyStreak.best},'daily');
    if(r.league?.points)this.emit(after,'league_points_applied',r.id,{points:r.league.points});
    if(r.rankUps)this.emit(after,'rank_up',r.id,{from:before.profile.rank,to:after.profile.rank});
    if(r.fragments)this.emit(after,'workshop_part_earned',r.id,{count:r.fragments});
    const cards=after.profile.paidCardIds.filter(id=>!before.profile.paidCardIds.includes(id));
    if(cards.length)this.emit(after,'instrument_earned',r.id,{count:cards.length,coins:r.cardCoins});
    for(const achievement of r.badges??[])this.emit(after,'achievement_earned',`${r.id}:${achievement}`,{achievement});
   }
   const q=after.meta.quests,old=before.meta.quests;
   if(q){const key=`${q.dayKey}:${q.issueIndex}`;
    if(!old||old.dayKey!==q.dayKey||old.issueIndex!==q.issueIndex)this.emit(after,'quest_set_issued',key,{issue:q.issueIndex});
    else for(let i=old.replacements.length;i<q.replacements.length;i++)this.emit(after,'quest_set_replaced',`${key}:${i}:${JSON.stringify(q.replacements[i])}`,{slot:q.replacements[i]!.slot});
   }
   for(const key of after.meta.setReceipts)if(!before.meta.setReceipts.includes(key))this.emit(after,'quest_set_completed',key,{});
   if(after.league?.active&&after.league.active.id!==before.league?.active?.id&&cause.type==='join-league')this.emit(after,'league_joined',after.league.active.id,{});
   if(cause.type==='reward'){
    const {id,coins,credits,lives}=cause,entry=after.ads.requests[id];
    if(entry?.settlement==='earned'&&before.ads.requests[id]?.settlement!=='earned'&&(coins>0||credits>0||lives>0)){
     const request=entry.request,target=request.kind==='win-bonus'?'result':request.kind==='continue'?'attempt':'profile';
     const targetAttempt=request.kind==='continue'?[a,...Object.values(after.meta.inactive).map(slot=>slot.attempt)].find(t=>t.id===request.target?.attemptId)??null:request.kind==='win-bonus'?[{attempt:a,result:after.result},...Object.values(after.meta.inactive)].find(slot=>slot.result?.id===request.win?.resultId)?.attempt??null:null;
     const params={kind:request.kind,target,coins,credits,lives} as const;
     this.emit(after,'reward_settled',id,params,'ad',targetAttempt);this.emit(after,'ad_reward_settled',id,params,'ad',targetAttempt);
    }
   }
  }catch{/* malformed/unavailable measurements never affect state */}
 }
 ad<N extends Extract<EventName,`ad_${string}`>>(save:Save,name:N,key:string,params:EventParams[N]):void{
  const unknown=name==='ad_load_result'||name==='ad_reward_callback'||('format' in params&&params.format==='banner');
  this.emit(save,name,key,params,'ad',unknown?null:save.attempt);
 }
 terminalForInput(key:string,format:AdFormat):void {if(!this.sink||this.returnKeys.has(key))return;this.returnKeys.add(key);if(this.returnKeys.size>32)this.returnKeys.delete(this.returnKeys.values().next().value!);this.pendingReturn={key,format,at:performance.now()};}
 input(save:Save,available:boolean):void {
  if(!this.sink||!available||!this.pendingReturn)return;const p=this.pendingReturn;this.pendingReturn=undefined;
  this.ad(save,'ad_return_to_input',p.key,{format:p.format,latencyMs:Math.round(Math.max(0,performance.now()-p.at))});
 }
}
export const disabledMeasurements=new Measurements();
