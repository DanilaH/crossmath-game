import {describe,expect,it} from 'vitest';
import {createSave,decodeSave,settleCompletion} from '../src/app/model';
import {GameSession,campaignContinuation} from '../src/app/session';
import {SaveRepository,SAVE_KEY} from '../src/app/saveRepository';
import {buildCampaignPlan,campaignRoute,previousCampaignRoute} from '../src/content/campaign47';
import {buildCampaignExpansion} from '../src/content/campaignExpansion';
import {getPuzzle,expansionBoards,releaseDailyBank} from '../src/content/catalog';
import {boardShape,puzzleOnes} from '../src/content/freeIssuance';
import {freeTierOffer,freeTiers,issueFreeTier,remainingFreeTierPuzzles} from '../src/content/freeTiers';
import {createAttempt} from '../src/core/engine';
import {isSolved} from '../src/core/types';
import {reveal,materializeHelp} from '../src/help/reveal';
import type {Save} from '../src/app/model';

const now='2026-12-02T12:00:00.000Z';
const fresh=()=>createSave('expansion-test',now,'UTC','first');
const legacy=()=>{const save=fresh();save.campaignPlan=buildCampaignPlan(save);return save;};
const assignExpansion=(save:Save)=>{
  const plan=buildCampaignExpansion(save,previousCampaignRoute(save));
  if(!plan)throw Error('Expected an expanded campaign');
  save.campaignExpansion=plan;
  return campaignRoute(save);
};
const at=(save:Save,cursor:number)=>{
  const route=campaignRoute(save);
  save.profile.campaignCursor=cursor;
  save.profile.solvedIds=route.slice(0,cursor);
  save.attempt=createAttempt(getPuzzle(route[cursor]!),`field-${cursor+1}`);
};
function solve(save:Save):Save {
  const puzzle=getPuzzle(save.attempt.puzzleId);
  for(const cell of puzzle.cells){
    if(cell.given!==undefined)continue;
    const plan=reveal(puzzle,save.attempt,cell.id);
    if(!plan)throw Error('Reveal unavailable');
    const layout=materializeHelp(puzzle,save.attempt,plan);
    if(!layout)throw Error('Reveal did not resolve a physical tile');
    save.attempt={...save.attempt,...layout};
  }
  save.attempt.status='won';
  return settleCompletion(save,now);
}

describe('expanded Campaign and Free bank',()=>{
  it('keeps the opening and distributes 600 distinct boards across the route',()=>{
    const save=legacy(),old=campaignRoute(save),route=assignExpansion(save);
    expect(route.slice(0,20)).toEqual(old.slice(0,20));
    expect(route).toHaveLength(600);
    expect(new Set(route).size).toBe(600);
    const fields=route.map(getPuzzle);
    for(let i=20;i<fields.length;i++){
      const p=fields[i]!;
      expect(fields.slice(i-2,i).map(boardShape)).not.toContain(boardShape(p));
      expect(puzzleOnes(p)).toBeLessThanOrEqual(1);
      if(i+20<=fields.length)expect(fields.slice(i,i+20).filter(p=>puzzleOnes(p)>0).length).toBeLessThanOrEqual(7);
    }
    expect(decodeSave(JSON.parse(JSON.stringify(save)))).toEqual(save);
  });

  it('continues all old cursors and leaves the complete prior prefix in place',()=>{
    for(const factory of [fresh,legacy,()=>createSave('oldest',now,'UTC','first','content-v1')]){
      const old=campaignRoute(factory());
      for(let cursor=0;cursor<old.length;cursor++){
        const save=factory();
        at(save,cursor);
        const route=assignExpansion(save);
        expect(route.slice(0,cursor+1)).toEqual(old.slice(0,cursor+1));
        expect(campaignContinuation(save)).toBe(old[cursor]);
        expect(route).toHaveLength(600);
      }
    }
  });

  it('keeps the legacy finish receipt, starts level 241, and reaches a real finish at 600',async()=>{
    const seed=legacy();
    at(seed,239);
    const previous=solve(seed);
    expect(previous.result?.campaignFinished).toBe(true);
    const store=new Map([[SAVE_KEY,JSON.stringify(previous)]]);
    const repo=new SaveRepository({getItem:async k=>store.get(k)??null,setItem:async(k,v)=>{store.set(k,v);},
      removeItem:async k=>{store.delete(k);}},fresh);
    const session=new GameSession(await repo.load(),repo,()=> 'level-241',()=>now);
    await session.restore(true,true);
    expect(session.state.result).toEqual(previous.result);
    expect(session.state.profile).toEqual(previous.profile);
    const reopened=new GameSession(await repo.load(),repo,()=> 'level-241',()=>now);
    await reopened.restore(true,true);
    expect(reopened.state.revision).toBe(session.state.revision);
    expect(await reopened.next()).toBe(true);
    expect(reopened.state.attempt.puzzleId).toBe(campaignRoute(reopened.state)[240]);
    at(reopened.state,599);
    const finished=solve(reopened.state);
    expect(finished.profile.campaignCursor).toBe(600);
    expect(finished.result?.campaignFinished).toBe(true);
    expect(decodeSave(JSON.parse(JSON.stringify(finished)))).toEqual(finished);
  });

  it('preserves a parked campaign attempt and the two remaining mission prerequisites',()=>{
    const save=legacy(),previous=previousCampaignRoute(save);
    at(save,25);
    const playable=save.attempt;
    const freeId=remainingFreeTierPuzzles(new Set()).find(id=>getPuzzle(id).contentVersion!==4)!;
    save.meta.inactive.campaign={attempt:playable,result:null};
    save.meta.activeSlot='free';
    save.attempt=createAttempt(getPuzzle(freeId),'existing-free','free');
    save.meta.quests={dayKey:save.meta.effectiveDay,configVersion:save.balanceVersion,issueIndex:0,
      replacements:[],slots:[{goalId:'boards',target:1,progress:0,paid:false}],
      witness:[{puzzleId:previous[26]!,mode:'campaign',campaignPosition:26,requiresSolved:[previous[27]!] }]};
    const route=assignExpansion(save);
    expect(route.slice(0,28)).toEqual(previous.slice(0,28));
    expect(campaignContinuation(save)).toBe(playable.puzzleId);
    expect(save.meta.inactive.campaign.attempt).toEqual(playable);
  });

  it('balances early Free offers and visits the whole exact tier before issuing repeats',()=>{
    const all=remainingFreeTierPuzzles(new Set());
    expect(all).toHaveLength(1200);
    expect(releaseDailyBank).toHaveLength(100);
    expect(expansionBoards).toHaveLength(700);
    expect(freeTiers.map(tier=>all.filter(id=>getPuzzle(id).difficulty===tier).length)).toEqual([385,280,320,215]);
    for(const tier of freeTiers){
      const save=legacy();
      at(save,23);
      assignExpansion(save);
      const initiallyRemaining=remainingFreeTierPuzzles(new Set(save.profile.solvedIds))
        .filter(id=>getPuzzle(id).difficulty===tier).length;
      const issued=[];
      for(let i=0;i<initiallyRemaining+20;i++){
        const offer=freeTierOffer(save,tier)!;
        const p=getPuzzle(offer.puzzleId);
        expect(p.difficulty).toBe(tier);
        if(i<initiallyRemaining)expect(save.profile.solvedIds).not.toContain(p.puzzleId);
        if(!save.profile.solvedIds.includes(p.puzzleId))save.profile.solvedIds.push(p.puzzleId);
        expect(issueFreeTier(save.meta,tier,p.puzzleId)).toBe(i);
        issued.push(p);
      }
      expect(issued.slice(0,20).filter(p=>p.contentVersion===4).length).toBeGreaterThan(5);
      expect(issued.slice(0,20).filter(p=>puzzleOnes(p)>0).length).toBeLessThanOrEqual(12);
      expect(decodeSave(JSON.parse(JSON.stringify(save)))).toEqual(save);
    }
  });

  it('solves all 700 shipped expansion boards using their production Reveal entries',()=>{
    for(const puzzle of expansionBoards){
      let attempt=createAttempt(puzzle,puzzle.puzzleId);
      for(const cell of puzzle.cells){
        if(cell.given!==undefined)continue;
        const plan=reveal(puzzle,attempt,cell.id);
        if(!plan)throw Error(`Missing Reveal for ${puzzle.puzzleId}`);
        const layout=materializeHelp(puzzle,attempt,plan);
        if(!layout)throw Error(`Invalid Reveal for ${puzzle.puzzleId}`);
        attempt={...attempt,...layout};
      }
      expect(isSolved(puzzle,attempt),puzzle.puzzleId).toBe(true);
    }
  });
});
