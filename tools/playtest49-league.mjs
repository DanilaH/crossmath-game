import assert from 'node:assert/strict';
import {createServer} from 'vite';

const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false}});
try{
 const {createSave,settleCompletion,decodeSave}=await vite.ssrLoadModule('/src/app/model.ts');
 const {campaignSequence,getPuzzle}=await vite.ssrLoadModule('/src/content/catalog.ts');
 const {createAttempt,applyHelpLayout}=await vite.ssrLoadModule('/src/core/engine.ts');
 const {prepareExplanation}=await vite.ssrLoadModule('/src/help/logic.ts');
 const {materializeHelp}=await vite.ssrLoadModule('/src/help/reveal.ts');
 const sunday='2026-11-29T12:00:00Z',monday='2026-11-30T12:00:00Z';
 function won(save,id,attemptId,target){
  const p=getPuzzle(id);
  save.attempt=createAttempt(p,attemptId);save.result=null;
  while(save.attempt.status==='playing'){
   const response=prepareExplanation(p,save.attempt);
   assert.equal(response.outcome,'ready');
   save.attempt=applyHelpLayout(p,save.attempt,materializeHelp(p,save.attempt,response.plan),String(save.attempt.boardRevision));
  }
  return settleCompletion(save,target);
 }
 const seed=createSave('pt49-rollover',sunday,'UTC','ftue'),route=campaignSequence(seed.contentVersion);
 seed.profile.solvedIds=route.slice(0,5);seed.profile.campaignCursor=5;
 const first=won(seed,route[5],'league-six',sunday);
 assert.equal(first.result.league.autoJoined,true);
 assert.equal(Object.keys(first.league.active.contributions).length,1);
 assert.deepEqual(settleCompletion(first,sunday),first);
 const next=won(structuredClone(first),route[6],'new-week',monday);
 decodeSave(next);
 assert.equal(next.league.history.length,1);
 assert.equal(next.league.history[0].id,first.league.active.id);
 assert.notEqual(next.league.active.id,first.league.active.id);
 assert.deepEqual(Object.keys(next.league.active.contributions),[route[6]]);
 assert.equal(next.league.history[0].points,first.result.league.points);
 const rollback=won(structuredClone(next),route[7],'rollback',sunday);
 assert.equal(rollback.result.league,undefined);
 assert.deepEqual(rollback.league,next.league);
 const repeated=won(structuredClone(next),route[6],'repeat',monday);
 assert.equal(repeated.result.league.points,0);
 assert.deepEqual(repeated.league,next.league);
 const migrated=createSave('pt49-legacy',sunday,'UTC','old');
 migrated.profile.solvedIds=route.slice(0,12);migrated.profile.campaignCursor=12;
 const replay=won(migrated,route[4],'old-replay',monday);
 assert.equal(replay.result.first,false);
 assert.equal(replay.result.league.autoJoined,true);
 assert.deepEqual(Object.keys(replay.league.active.contributions),[route[4]]);
 const quarantined=createSave('pt49-quarantine',sunday,'UTC','old');
 quarantined.profile.solvedIds=route.slice(0,12);quarantined.profile.campaignCursor=12;
 quarantined.leagueQuarantine={version:1,raw:{test:true}};
 const q=won(quarantined,route[12],'quarantined-win',monday);
 assert.equal(q.league,undefined);
 assert.deepEqual(q.leagueQuarantine,quarantined.leagueQuarantine);
 console.log('PT49 League: first scored enrollment, duplicate, weekly rollover, backward clock, old replay and quarantine PASS');
}finally{await vite.close();}
