import type {Save} from '../app/model';
import type {Difficulty} from '../core/types';
import {campaignSequence, getPuzzle} from './catalog';
import candidate from './campaign47.json';

const version='campaign-v3-pt47';
type LegacyReason='issued-board'|'issued-witness'|'no-certified-suffix';
export type Campaign47Plan =
  | {version:typeof version; frozenPrefix:number; ids:string[]}
  | {version:typeof version; legacy:LegacyReason};
const canonical=Object.freeze(candidate.route);
const shapes:Readonly<Record<string,string>>=candidate.shapes;
const tierQueues:Readonly<Record<Difficulty,readonly (readonly [string,number,string])[]>>=candidate.queues as Record<Difficulty,[string,number,string][]>;
const tiers=canonical.map(id=>getPuzzle(id).difficulty);
const heavy=(tier:Difficulty|undefined):boolean=>tier==='hard'||tier==='expert';

export function previousCampaignRoute(save:Save):readonly string[] {
  const plan=save.campaignPlan;
  return plan&&'ids' in plan?plan.ids:campaignSequence(save.contentVersion);
}
export function campaignRoute(save:Save):readonly string[] {
  return save.campaignExpansion?.ids??previousCampaignRoute(save);
}
export function campaignLevel(save:Save,id:string):number {
  return campaignRoute(save).indexOf(id)+1 || getPuzzle(id).campaignPosition;
}
export function plannedPuzzle(save:Save,index:number) {
  const id=campaignRoute(save)[index];
  if(!id)throw Error('Campaign complete');
  return getPuzzle(id);
}

export function validateCampaignPlan(save:Save):boolean {
  const plan=save.campaignPlan;
  if(plan===undefined)return true;
  if(!plan||plan.version!==version)return false;
  if('legacy' in plan)return ['issued-board','issued-witness','no-certified-suffix'].includes(plan.legacy);
  if(!Array.isArray(plan.ids)||plan.ids.length!==canonical.length||new Set(plan.ids).size!==plan.ids.length
    ||!Number.isInteger(plan.frozenPrefix)||plan.frozenPrefix<0||plan.frozenPrefix>plan.ids.length)return false;
  const old=campaignSequence(save.contentVersion);
  const inBank=new Set([...canonical,...Object.values(tierQueues).flatMap(queue=>queue.map(row=>row[0]))]);
  return plan.ids.every((id,index)=>index<plan.frozenPrefix?id===old[index]:inBank.has(id));
}

function bringHardForward(tiers:Difficulty[],start:number,previous:Difficulty|undefined):void {
  if (tiers.slice(start,start+3).includes('hard')) return;
  const following=tiers.findIndex((tier,index)=>index>=start+3&&tier==='hard');
  if(following<0)return;
  for(let pick=start;pick<Math.min(start+3,tiers.length);pick++){
    const prior=pick===start?previous:tiers[pick-1];
    const current=tiers[pick];
    if(!current||heavy(prior)||heavy(tiers[pick+1]))continue;
    tiers[pick]='hard';
    tiers[following]=current;
    return;
  }
}

export function buildCampaignPlan(save:Save):Campaign47Plan {
  const old=campaignSequence(save.contentVersion);
  const index=new Map(old.map((id,i)=>[id,i]));
  const cursor=save.profile.campaignCursor;
  const solved=new Set(save.profile.solvedIds);
  let frozenPrefix=Math.max(5,cursor);
  const attempt=save.meta.activeSlot==='campaign'?save.attempt:save.meta.inactive.campaign?.attempt;
  if(attempt){
    const position=index.get(attempt.puzzleId);
    if(position===undefined||position>cursor)return {version,legacy:'issued-board'};
    frozenPrefix=Math.max(frozenPrefix,position+1);
  }
  const quest=save.meta.quests;
  if(quest?.slots.some(slot=>!slot.paid)){
    for(const offer of quest.witness){
      if(offer.mode==='campaign'){
        const position=index.get(offer.puzzleId);
        if(position===undefined||(offer.campaignPosition!==undefined&&position!==offer.campaignPosition))return {version,legacy:'issued-witness'};
        frozenPrefix=Math.max(frozenPrefix,position+1);
      }
      for(const id of offer.requiresSolved??[]){
        const position=index.get(id);
        if(position!==undefined&&!solved.has(id))frozenPrefix=Math.max(frozenPrefix,position+1);
      }
    }
  }
  if(cursor===0&&frozenPrefix===5&&solved.size===0)return {version,frozenPrefix,ids:[...canonical]};
  const ids=old.slice(0,frozenPrefix),used=new Set(ids);
  const pattern=[...tiers];
  if(frozenPrefix<pattern.length){
    const prior=ids.at(-1);
    bringHardForward(pattern,frozenPrefix,prior?getPuzzle(prior).difficulty:undefined);
  }
  for(let position=frozenPrefix;position<canonical.length;position++){
    const tier=pattern[position]!;
    const recent=new Set(ids.slice(-2).map(id=>shapes[id]));
    const eligible=tierQueues[tier].filter(([id,holes,shape])=>!used.has(id)&&!recent.has(shape)
      &&(position<20||heavy(tier)||holes>=7));
    const preferred=canonical[position]!;
    const choice=eligible.find(([id])=>id===preferred&&!solved.has(id))
      ??eligible.find(([id])=>!solved.has(id))
      ??eligible.find(([id])=>id===preferred)
      ??eligible[0];
    if(!choice)return {version,legacy:'no-certified-suffix'};
    used.add(choice[0]);ids.push(choice[0]);
  }
  return {version,frozenPrefix,ids};
}
