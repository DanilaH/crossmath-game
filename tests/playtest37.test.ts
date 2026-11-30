import {describe,it,expect} from 'vitest';
import {createSave,rankThreshold} from '../src/app/model';
import type {Completion} from '../src/app/model';
import {resultProjection,resultPlan,xpProjection} from '../src/ui/resultPlan';
import {valueAfterVisualArrival} from '@danilah/mini-games-kit/core';

function pair(extra:Partial<Completion>={}){
 const before=createSave('p37','2026-11-28T12:00:00Z','UTC','attempt');
 const after=structuredClone(before);after.attempt.status='won';after.profile.coins+=10;after.profile.xp=15;
 after.result={id:'r37',attemptId:'attempt',puzzleId:before.attempt.puzzleId,first:true,coins:10,xp:15,rankUps:0,fragments:0,cardCoins:0,elapsedPlaying:1,...extra};
 return {before,after};
}
describe('P1-02 committed result projection',()=>{
 it('conserves every included bonus through bounded visual arrivals without mutating saves',()=>{
  const {before,after}=pair({coins:150,baseCoins:10,dailyCoins:20,taskCoins:30,setCoins:40,rankCoins:20,cardCoins:30});after.profile.coins=before.profile.coins+150;
  const snapshots=[JSON.stringify(before),JSON.stringify(after)],p=resultProjection(before,after,[])!,plan=resultPlan(p).coins!;
  expect(plan.visualTokenCount).toBeGreaterThanOrEqual(4);expect(plan.visualTokenCount).toBeLessThanOrEqual(10);
  let last=0;for(let n=0;n<plan.visualTokenCount;n++){const next=valueAfterVisualArrival(plan,n);expect(next).toBeGreaterThanOrEqual(last);last=next;}
  expect(p.coinOrigin!+last).toBe(after.profile.coins);expect(last).toBe(after.result!.coins);
  expect([JSON.stringify(before),JSON.stringify(after)]).toEqual(snapshots);
 });
 it('uses the real help debit before projecting an atomic help plus win',()=>{
  const {before,after}=pair();after.helpReceipts.help={outcome:'applied',kind:'reveal',costCoins:60,costCredits:0};after.profile.coins=before.profile.coins-60+10;
  const p=resultProjection(before,after,[])!;expect(p.coinOrigin).toBe(before.profile.coins-60);expect(p.coinOrigin!+p.receipt.coins).toBe(after.profile.coins);
  before.helpReceipts.help={...after.helpReceipts.help};expect(resultProjection(before,after,[])!.coinOrigin).toBeUndefined();
 });
 it('snaps an unexplained wallet change instead of inventing its origin',()=>{
  const {before,after}=pair();after.profile.coins++;const p=resultProjection(before,after,[])!;
  expect(p.coinOrigin).toBeUndefined();expect(resultPlan(p).coins).toBeUndefined();
 });
 it('fills the old threshold, swaps rank and retains the XP remainder',()=>{
  const {before,after}=pair({rankUps:1});before.profile.xp=99;after.profile.rank=2;after.profile.xp=14;
  const p=resultProjection(before,after,[])!;expect(p.xpSegments).toEqual([{rank:1,from:99,to:100},{rank:2,from:0,to:14}]);
  expect(xpProjection(p,.4)).toEqual({rank:1,xp:100});expect(xpProjection(p,.5)).toEqual({rank:2,xp:0});expect(xpProjection(p,1)).toEqual({rank:2,xp:14});
 });
 it('supports sequential multiple boundaries within the exceptional time budget',()=>{
  const {before,after}=pair({rankUps:3,fragments:1,league:{weekId:'p:2026-11-23:league-lab-3',points:1,fromPoints:2,toPoints:3,fromPlace:7,toPlace:5}});
  before.profile.xp=90;after.profile.rank=4;after.profile.xp=17;after.result!.xp=10+rankThreshold(2)+rankThreshold(3)+17;
  const p=resultProjection(before,after,[])!,plan=resultPlan(p);
  expect(p.xpSegments.map(s=>s.rank)).toEqual([1,2,3,4]);expect(xpProjection(p,.5).rank).toBe(3);expect(xpProjection(p,1)).toEqual({rank:4,xp:17});
  expect(plan.duration).toBeLessThanOrEqual(3200);expect(plan.stages.find(s=>s.name==='xp')!.end-plan.stages.find(s=>s.name==='xp')!.start).toBe(1100);
 });
 it('skips empty reward and unjoined League stages on a replay',()=>{
  const {before,after}=pair({first:false,coins:0,xp:0});after.profile={...before.profile};const p=resultProjection(before,after,[])!,plan=resultPlan(p);
  expect(plan.stages.map(s=>s.name)).toEqual(['board-win','entrance']);expect(plan.duration).toBe(500);
 });
 it('excludes quarantined League data and refuses a previously admitted receipt',()=>{
  const {before,after}=pair({league:{weekId:'p:2026-11-23:league-lab-3',points:1}});after.leagueQuarantine={version:1,raw:{}};
  expect(resultProjection(before,after,[])!.league).toBe(false);before.result=structuredClone(after.result);expect(resultProjection(before,after,[])).toBeUndefined();
 });
});
