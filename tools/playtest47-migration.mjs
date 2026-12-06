import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {mkdir,writeFile} from 'node:fs/promises';

const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null,hmr:false}});
const now='2026-11-30T12:00:00Z';
try {
  const {createSave,decodeSave}=await vite.ssrLoadModule('/src/app/model.ts');
  const {campaignSequence,getPuzzle,config}=await vite.ssrLoadModule('/src/content/catalog.ts');
  const {buildCampaignPlan,validateCampaignPlan,campaignLevel,campaignRoute}=await vite.ssrLoadModule('/src/content/campaign47.ts');
  const {createAttempt}=await vite.ssrLoadModule('/src/core/engine.ts');
  const {GameSession}=await vite.ssrLoadModule('/src/app/session.ts');
  const {SaveRepository}=await vite.ssrLoadModule('/src/app/saveRepository.ts');
  const {findWitness,availableOffers}=await vite.ssrLoadModule('/src/meta/missions.ts');

  const outcomes=[];
  for(const version of ['content-v1','content-v2']){
    const old=campaignSequence(version);
    for(let cursor=0;cursor<=old.length;cursor++){
      const seed=createSave('p3-migration',now,'UTC','p3-migration',version);
      seed.profile.campaignCursor=cursor;
      seed.profile.solvedIds=old.slice(0,cursor);
      seed.attempt=createAttempt(getPuzzle(old[Math.min(old.length-1,cursor)]),'issued');
      // Cursor 240 must preserve the whole historical path. Other cases retain
      // the currently issued board with a real in-range physical chip.
      if(cursor<old.length){
        const board=getPuzzle(seed.attempt.puzzleId),hole=board.cells.find(c=>c.given===undefined);
        if(hole)seed.attempt.placements[hole.id]=seed.attempt.trayOrder[0];
      }
      const snapshot=structuredClone(seed.attempt);
      const plan=buildCampaignPlan(seed);
      seed.campaignPlan=plan;
      assert.equal(validateCampaignPlan(seed),true);
      assert.deepEqual(decodeSave(seed).attempt,snapshot);
      const route=campaignRoute(seed),prefix=Math.min(old.length,Math.max(5,cursor+1));
      assert.deepEqual(route.slice(0,prefix),old.slice(0,prefix));
      assert.equal(new Set(route).size,240);
      assert.equal(campaignLevel(seed,seed.attempt.puzzleId),Math.min(240,cursor+1));
      outcomes.push({version,cursor,prefix,legacy:plan.legacy??null,
        nextHard:route.slice(prefix).findIndex(id=>getPuzzle(id).difficulty==='hard')});
    }
  }
  const seed=createSave('p3-witness',now,'UTC','issued', 'content-v2');
  const old=campaignSequence(seed.contentVersion);
  seed.profile.campaignCursor=13;seed.profile.solvedIds=old.slice(0,13);
  seed.attempt=createAttempt(getPuzzle(old[13]),'issued');
  const goals=['campaign','boards','equations'].map(key=>config.goals.find(goal=>goal.match===key||goal.metric===key)).filter(Boolean);
  const slots=goals.slice(0,3).map(goal=>({goalId:goal.id,target:goal.metric==='boards'?3:1,progress:0,paid:false}));
  assert.equal(slots.length,3);
  const witness=findWitness(slots,availableOffers(seed).filter(offer=>offer.campaignPosition>=13),seed.meta.effectiveDay,13);
  assert.ok(witness?.length===3);
  seed.meta.quests={dayKey:seed.meta.effectiveDay,configVersion:config.configVersion,issueIndex:0,slots,witness,replacements:[]};
  const data=new Map();
  const storage={getItem:async key=>data.get(key)??null,setItem:async(key,value)=>{data.set(key,value);},removeItem:async key=>{data.delete(key);}};
  const repository=new SaveRepository(storage,()=>seed);
  const original=await repository.load();
  const session=new GameSession(original,repository,()=>crypto.randomUUID(),()=>now);
  await session.restore(true);
  const migrated=await repository.load();
  assert.deepEqual(migrated.meta.quests,original.meta.quests);
  assert.deepEqual(migrated.attempt,original.attempt);
  assert.deepEqual(campaignRoute(migrated).slice(0,16),old.slice(0,16));
  await session.restore(true);
  assert.deepEqual(await repository.load(),migrated);
  const fresh=createSave('p3-fresh',now,'UTC','first');
  fresh.campaignPlan=buildCampaignPlan(fresh);
  const route=campaignRoute(fresh);
  assert.equal(route.findIndex(id=>getPuzzle(id).difficulty==='hard')+1,7);
  assert.equal(route.findIndex(id=>getPuzzle(id).difficulty==='expert')+1,12);
  const fallback=outcomes.filter(row=>row.legacy!==null);
  assert.equal(outcomes.length,482);
  await mkdir('.test-output/playtest47',{recursive:true});
  await writeFile('.test-output/playtest47/migrations.json',JSON.stringify({checked:outcomes.length,fallback,outcomes,witness},null,2));
  console.log('PT47: '+outcomes.length+' migration boundaries; legacy fallback '+fallback.length+'; persisted issued witness unchanged');
}finally{await vite.close();}
