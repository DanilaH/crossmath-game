import type {Save} from '../app/model';
import type {Puzzle} from '../core/types';
import {boards,referenceBoards,additionalBoards,expansionBoards,getPuzzle} from './catalog';
import {boardShape,puzzleOnes} from './freeIssuance';
import route from './expansionCampaign.json';

export interface CampaignExpansion {
  version:'campaign-v4-content04';
  frozenPrefix:number;
  ids:string[];
}

const canonical=Object.freeze(route);
const canonicalIds=new Set(canonical);
const all=[...boards,...referenceBoards,...additionalBoards,...expansionBoards];
const byId=new Map(all.filter(p=>p.bucket!=='daily').map(p=>[p.puzzleId,p]));
if(canonical.length!==600||canonicalIds.size!==canonical.length||canonical.some(id=>!byId.has(id)))throw Error('Incomplete expanded campaign');

export function validExpansion(save:Save,previous:readonly string[]):boolean {
  const plan=save.campaignExpansion;
  if(plan===undefined)return true;
  return !!plan&&plan.version==='campaign-v4-content04'&&Number.isSafeInteger(plan.frozenPrefix)&&plan.frozenPrefix>=5
    &&plan.frozenPrefix<=previous.length&&Array.isArray(plan.ids)&&plan.ids.length===canonical.length
    &&new Set(plan.ids).size===canonical.length
    &&plan.ids.every((id,i)=>i<plan.frozenPrefix?id===previous[i]:byId.has(id));
}

export function buildCampaignExpansion(save:Save,previous:readonly string[]):CampaignExpansion|undefined {
  const cursor=save.profile.campaignCursor;
  const positions=new Map(previous.map((id,index)=>[id,index]));
  const slot=save.meta.activeSlot==='campaign'?save.attempt:save.meta.inactive.campaign?.attempt;
  let frozenPrefix=Math.max(5,cursor);
  if(slot){
    const index=positions.get(slot.puzzleId);
    if(index===undefined||index>cursor)return;
    frozenPrefix=Math.max(frozenPrefix,index+1);
  }
  const quest=save.meta.quests;
  const solved=new Set(save.profile.solvedIds);
  if(quest?.slots.some(item=>!item.paid))for(const offer of quest.witness){
    if(offer.mode==='campaign'){
      const index=positions.get(offer.puzzleId);
      if(index===undefined||offer.campaignPosition!==undefined&&offer.campaignPosition!==index)return;
      frozenPrefix=Math.max(frozenPrefix,index+1);
    }
    for(const id of offer.requiresSolved??[]){
      const index=positions.get(id);
      if(index!==undefined&&!solved.has(id))frozenPrefix=Math.max(frozenPrefix,index+1);
    }
  }
  const ids=previous.slice(0,frozenPrefix);
  const used=new Set(ids);
  // Prefer unused spares for collisions so later positions can still use the certified route.
  const spares=all.filter(p=>p.bucket!=='daily'&&!canonicalIds.has(p.puzzleId));
  for(let i=frozenPrefix;i<canonical.length;i++){
    const desired=getPuzzle(canonical[i]!);
    const recent=new Set(ids.slice(-2).map(id=>boardShape(getPuzzle(id))));
    const fits=(p:Puzzle)=>p.difficulty===desired.difficulty&&!used.has(p.puzzleId)&&!recent.has(boardShape(p))
      &&(i<20||puzzleOnes(p)<=1&&(desired.tray.length<7||p.tray.length>=7));
    let chosen=desired;
    if(!fits(desired)){
      const unused=spares.filter(p=>p.difficulty===desired.difficulty&&!used.has(p.puzzleId));
      const options=unused.filter(fits);
      const replacement=options.find(p=>!solved.has(p.puzzleId)&&puzzleOnes(p)===puzzleOnes(desired))
        ??options.find(p=>!solved.has(p.puzzleId))??options[0]
        ??unused.find(p=>!recent.has(boardShape(p)))??unused[0]
        ??(!used.has(desired.puzzleId)?desired:undefined);
      if(!replacement)return;
      chosen=replacement;
    }
    ids.push(chosen.puzzleId);
    used.add(chosen.puzzleId);
  }
  return {version:'campaign-v4-content04',frozenPrefix,ids};
}
