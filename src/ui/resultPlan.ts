import {createValueTransferPlan} from '@danilah/mini-games-kit/core';
import {rankThreshold} from '../app/model';
import type {Completion,Save} from '../app/model';
import {activeTrackGoal,relaxGoalTarget} from '../meta/trackGoals';
import type {HudProfile} from './hudVisual';
import type {GoalProgress} from './playFeedback';

export type ResultCue='board-win'|'coin-arrival'|'xp-fill'|'rank-up'|'league-rise'|'award';
export type ResultStage='board-win'|'entrance'|'coins'|'xp'|'league'|'award';
export interface XpSegment {rank:number;from:number;to:number}
export interface ResultProjection {
  readonly id:string;
  readonly attemptId:string;
  readonly receipt:Readonly<Completion>;
  readonly before:HudProfile;
  readonly after:HudProfile;
  readonly coinOrigin:number|undefined;
  readonly racePrize:number;
  readonly xpSegments:readonly XpSegment[];
  readonly quests:readonly GoalProgress[];
  readonly goalDetails:readonly Readonly<{id:string;from:number;to:number;target:number;paid:boolean}>[];
  readonly profileKey:string;
  readonly trackChanged:boolean;
  readonly league:boolean;
  readonly rare:boolean;
}

const profile=(s:Save):HudProfile=>Object.freeze({coins:s.profile.coins,rank:s.profile.rank,xp:s.profile.xp});
function freezeSnapshot<T>(value:T):Readonly<T> {
  if(value&&typeof value==='object'){for(const child of Object.values(value))freezeSnapshot(child);Object.freeze(value);}
  return value;
}

/** No grant or save operation: retain the immutable inputs to a confirmed settlement. */
export function resultProjection(before:Save,after:Save,quests:readonly GoalProgress[]):ResultProjection|undefined {
  const r=after.result;
  if(!r||r.id===before.result?.id||r.attemptId!==after.attempt.id||after.attempt.status!=='won')return;
  const debit=Object.entries(after.helpReceipts).reduce((sum,[id,receipt])=>sum+(!before.helpReceipts[id]&&receipt.outcome==='applied'?receipt.costCoins:0),0);
  const origin=before.profile.coins-debit;
  const race=after.meta.starRace?.last;
  const racePrize=race?.id!==before.meta.starRace?.last?.id&&race?.attemptId===r.attemptId&&race.reason==='finish'?race.prize:0;
  const coinOrigin=origin>=0&&after.profile.coins-origin===r.coins+racePrize?origin:undefined;
  const segments:XpSegment[]=[];
  let gain=after.profile.xp-before.profile.xp;
  // The threshold curve is bounded; sum its changing prefix, then its constant tail.
  let rank=before.profile.rank;
  while(rank<after.profile.rank&&rankThreshold(rank)!==rankThreshold(rank+1)){gain+=rankThreshold(rank);rank++;}
  if(rank<after.profile.rank)gain+=(after.profile.rank-rank)*rankThreshold(rank);
  if(r.xp>0&&after.profile.rank>=before.profile.rank&&gain===r.xp){
    for(let at=before.profile.rank;at<after.profile.rank&&segments.length<32;at++)segments.push({rank:at,from:at===before.profile.rank?before.profile.xp:0,to:rankThreshold(at)});
    segments.push({rank:after.profile.rank,from:after.profile.rank===before.profile.rank?before.profile.xp:0,to:after.profile.xp});
  }
  const oldGoal=before.attempt.mode==='free'&&before.attempt.freeTrack?activeTrackGoal(before,before.attempt.freeTrack):null;
  const trackChanged=!!oldGoal&&(oldGoal.id==='relax-easy-v1'
    ?(r.relaxGoalProgress??0)>oldGoal.progress&&oldGoal.progress<relaxGoalTarget
    :r.trackGoal?.id===oldGoal.id&&r.trackGoal.progress>oldGoal.progress);
  const league=!!r.league&&!after.leagueQuarantine&&!after.leagueReceiptQuarantine?.[r.id]&&!after.leagueReceiptQuarantine?.[`${after.meta.activeSlot}:${r.id}`];
  const a=before.meta.quests,b=after.meta.quests;
  const goalDetails=a&&b&&a.dayKey===b.dayKey&&a.issueIndex===b.issueIndex?b.slots.flatMap((slot,i)=>{
    const old=a.slots[i];return old?.goalId===slot.goalId&&old.target===slot.target&&slot.progress>old.progress
      ?[Object.freeze({id:slot.goalId,from:old.progress,to:slot.progress,target:slot.target,paid:!old.paid&&slot.paid})]:[];
  }):[];
  const rare=!!(r.fragments||r.badges?.length||r.dailyTrophyMonth||r.unlockedModes?.length||quests.length||goalDetails.length||trackChanged);
  return Object.freeze({id:r.id,attemptId:r.attemptId,receipt:freezeSnapshot(structuredClone(r)),profileKey:JSON.stringify(after.profile),before:profile(before),after:profile(after),coinOrigin,racePrize,xpSegments:Object.freeze(segments.map(s=>Object.freeze(s))),quests:Object.freeze(quests.map(q=>Object.freeze({...q}))),goalDetails:Object.freeze(goalDetails),trackChanged,league,rare});
}

export function xpProjection(projection:ResultProjection,ratio:number,continuous=false):Pick<HudProfile,'rank'|'xp'> {
  const segments=projection.xpSegments;
  if(ratio>=1||!segments.length)return {rank:projection.after.rank,xp:projection.after.xp};
  const position=Math.max(0,ratio)*segments.length,index=Math.min(segments.length-1,Math.floor(position)),part=segments[index]!;
  // Retain a visible full prior bar before swapping ranks; the final remainder is exact.
  const local=position-index,fill=index<segments.length-1?Math.min(1,local/.72):local;
  const xp=Math.min(part.to,part.from+(part.to-part.from)*fill);
  return {rank:part.rank,xp:continuous?xp:Math.floor(xp)};
}

export function resultPlan(p:ResultProjection,awards=Number(p.rare),boardMs=150) {
  const stages:{name:ResultStage;start:number;end:number}[]=[];
  let cursor=0;
  const add=(name:ResultStage,duration:number,start=cursor)=>{
    stages.push({name,start,end:start+duration});
    cursor=Math.max(cursor,start+duration);
  };
  const transfer=(amount:number,tokens:number,duration:number,flight:number)=>createValueTransferPlan(amount,{
    minDurationMs:duration,maxDurationMs:duration,maxVisualTokens:tokens,maxAudioEvents:1,
    flightBaseMs:flight,maxFlightDurationMs:flight,flightPerVisualTokenMs:0,
  });
  add('board-win',boardMs);
  add('entrance',230);
  const coins=p.receipt.coins>0&&p.coinOrigin!==undefined?transfer(p.receipt.coins,8,540,265):undefined;
  if(coins)add('coins',coins.durationMs);
  const xp=p.xpSegments.length?transfer(p.receipt.xp,4,420,210):undefined;
  if(xp)add('xp',p.after.rank>p.before.rank?1280:540,(coins?720:410)+boardMs-150);
  if(p.league&&(p.receipt.league?.points??0)>0)add('league',300);
  if(awards)add('award',Math.min(awards+1,4)*200);
  return {stages,coins,xp,duration:cursor};
}
