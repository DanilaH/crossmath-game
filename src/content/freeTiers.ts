import type {Save} from '../app/model';
import type {Attempt,Difficulty} from '../core/types';
import type {MetaState,Offer} from '../meta/types';
import {boards,referenceBoards,additionalBoards,expansionBoards,getPuzzle,config,routes} from './catalog';
import {selectPilotPuzzle} from './freeIssuance';

export const freeTiers=['easy','standard','hard','expert'] as const;
export const tierFreePolicy='tier-v1' as const;
const ftue=new Set(routes.campaignSequence.slice(0,5));
const pools=Object.fromEntries(freeTiers.map(tier=>[tier,[...boards,...referenceBoards,...additionalBoards,...expansionBoards]
  .filter(p=>p.difficulty===tier&&p.bucket!=='daily'&&!ftue.has(p.puzzleId))
  .sort((a,b)=>a.puzzleId.localeCompare(b.puzzleId))]));
const poolIds=Object.fromEntries(freeTiers.map(tier=>[tier,new Set(pools[tier]!.map(p=>p.puzzleId))]));
export const freeTierBoardSizes=Object.fromEntries(freeTiers.map(tier=>{
  const sizes=pools[tier]!.map(({width,height})=>Math.max(width,height));
  return [tier,[Math.min(...sizes),Math.max(...sizes)] as const];
}));
type Issued={count:number;lastIndex:number};
interface TierHistory {nextIndex:number;issued:Record<string,Issued>}
export type FreeTierIssuance={policy:typeof tierFreePolicy;tiers:Partial<Record<Difficulty,TierHistory>>};

export function freeTierOffer(save:Save,tier:Difficulty):Offer|undefined {
  if(save.profile.solvedIds.length<config.unlockProposal.freePlayAfterNewWins)return;
  const quest=save.meta.quests;
  if(save.campaignExpansion&&quest?.slots.some(slot=>!slot.paid)){
    const witness=quest.witness.find(offer=>offer.mode==='free'&&offer.freeTier===tier&&poolIds[tier]!.has(offer.puzzleId)
      &&!save.meta.contributedIds.includes(offer.puzzleId)&&!offer.requiresSolved?.some(id=>!save.profile.solvedIds.includes(id)));
    if(witness)return witness;
  }
  const history=save.meta.freeTierIssuance?.tiers[tier];
  const id=selectPilotPuzzle(pools[tier]!,save.profile.solvedIds,history?.nextIndex??0,history?.issued??{},true)?.puzzleId;
  return id?{mode:'free',puzzleId:id,freeTier:tier}:undefined;
}

export function issueFreeTier(meta:MetaState,tier:Difficulty,id:string):number {
  if(!poolIds[tier]?.has(id))throw Error('Invalid Free difficulty assignment');
  const journal=meta.freeTierIssuance??={policy:tierFreePolicy,tiers:{}};
  const history=journal.tiers[tier]??={nextIndex:0,issued:{}},index=history.nextIndex++;
  history.issued[id]={count:(history.issued[id]?.count??0)+1,lastIndex:index};
  return index;
}

export function validateTierAttempt(meta:MetaState,a:Attempt):boolean{
  if(a.freeTierPolicy===undefined)return a.freeTierIndex===undefined;
  const tier=getPuzzle(a.puzzleId).difficulty;
  const issued=meta.freeTierIssuance?.tiers[tier]?.issued[a.puzzleId];
  return a.mode==='free'&&a.freeTrack===undefined&&a.freeIndex===undefined&&a.freeAssignmentVersion===undefined
    &&a.freeTierPolicy===tierFreePolicy&&Number.isSafeInteger(a.freeTierIndex)&&a.freeTierIndex!>=0
    &&poolIds[tier]!.has(a.puzzleId)&&issued?.lastIndex===a.freeTierIndex;
}

export function validateTierJournal(meta:MetaState):boolean{
  const journal=meta.freeTierIssuance;
  if(journal===undefined)return true;
  if(!journal||journal.policy!==tierFreePolicy||!journal.tiers||typeof journal.tiers!=='object'||Array.isArray(journal.tiers))return false;
  for(const [tier,record] of Object.entries(journal.tiers)){
    const ids=poolIds[tier];
    if(!ids||!record||!Number.isSafeInteger(record.nextIndex)||record.nextIndex<1
      ||!record.issued||typeof record.issued!=='object'||Array.isArray(record.issued))return false;
    let total=0;
    const indices=new Set<number>();
    for(const [id,issue] of Object.entries(record.issued)){
      if(!ids.has(id)||!issue||!Number.isSafeInteger(issue.count)||issue.count<1
        ||!Number.isSafeInteger(issue.lastIndex)||issue.lastIndex<0||issue.lastIndex>=record.nextIndex
        ||indices.has(issue.lastIndex))return false;
      total+=issue.count;indices.add(issue.lastIndex);
    }
    if(total!==record.nextIndex)return false;
  }
  return true;
}

/** The same pools as normal issuance, with known repeats removed for Race entry. */
export function remainingFreeTierPuzzles(solved: ReadonlySet<string>): string[] {
  return freeTiers.flatMap(tier => pools[tier]!.filter(puzzle => !solved.has(puzzle.puzzleId)).map(puzzle => puzzle.puzzleId));
}
