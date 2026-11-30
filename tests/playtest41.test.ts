import {describe,it,expect} from 'vitest';
import {createSave} from '../src/app/model';
import {resultProjection,resultPlan} from '../src/ui/resultPlan';
function pair(){const before=createSave('qa41','2026-11-30T12:00:00Z','UTC','attempt41'),after=structuredClone(before);after.attempt.status='won';after.result={id:'receipt41',attemptId:'attempt41',puzzleId:before.attempt.puzzleId,first:true,coins:10,xp:10,rankUps:0,fragments:0,cardCoins:0,elapsedPlaying:0};after.profile.coins+=10;after.profile.xp+=10;return {before,after};}
describe('P2 #41 captured receipt projection boundaries',()=>{
 it('retains concrete goal progress and actual newly paid flags from the same issued set',()=>{
  const {before,after}=pair();const set={dayKey:'2026-11-30',configVersion:before.balanceVersion,issueIndex:2,slots:[{goalId:'win2',target:2,progress:1,paid:false},{goalId:'eq4',target:4,progress:0,paid:false}],witness:[],replacements:[]};before.meta.quests=structuredClone(set);after.meta.quests=structuredClone(set);after.meta.quests.slots[0]!.progress=2;after.meta.quests.slots[0]!.paid=true;after.meta.quests.slots[1]!.progress=3;
  const snapshots=JSON.stringify([before,after]);const p=resultProjection(before,after,[])!;
  expect(p.goalDetails).toEqual([{id:'win2',from:1,to:2,target:2,paid:true},{id:'eq4',from:0,to:3,target:4,paid:false}]);expect(Object.isFrozen(p.goalDetails[0])).toBe(true);expect(resultPlan(p).stages.at(-1)?.name).toBe('award');expect(JSON.stringify([before,after])).toBe(snapshots);
 });
 it.each(['day','issue','replacement'] as const)('does not invent changed progress across %s boundaries',kind=>{
  const {before,after}=pair();const set={dayKey:'2026-11-30',configVersion:before.balanceVersion,issueIndex:2,slots:[{goalId:'win2',target:2,progress:0,paid:false}],witness:[],replacements:[]};before.meta.quests=structuredClone(set);after.meta.quests=structuredClone(set);after.meta.quests.slots[0]!.progress=1;
  if(kind==='day')after.meta.quests.dayKey='2026-12-01';if(kind==='issue')after.meta.quests.issueIndex++;if(kind==='replacement')after.meta.quests.slots[0]!.goalId='free';expect(resultProjection(before,after,[])!.goalDetails).toEqual([]);
 });
 it('captures the complete authoritative profile and immutable receipt separately from visible interpolation',()=>{
  const {before,after}=pair(),p=resultProjection(before,after,[])!;expect(p.profileKey).toBe(JSON.stringify(after.profile));after.profile.hintCredits++;after.result!.coins++;expect(p.profileKey).not.toBe(JSON.stringify(after.profile));expect(p.receipt.coins).toBe(10);
 });
});
