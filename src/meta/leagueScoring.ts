import type {Save} from '../app/model';
import {getPuzzle} from '../content/catalog';
import type {Attempt} from '../core/types';
import {evaluate} from '../core/types';
import {equationLeagueStart,leagueDailyBonus,leagueEnabled,leaguePoints,leagueRows} from './league';

const scoresExamples=(attempt:Attempt)=>attempt.mode!=='endless';

export function dailyLeagueOffer(save:Save,day:string):boolean {
 return leagueEnabled&&save.league?.active?.policy.version==='league-lab-4'
  &&day===save.meta.effectiveDay&&!save.meta.completedDates.includes(day);
}

/** Changes are part of the same committed save as the board move. */
export function applyLeagueExamples(before:Save,next:Save,now:string,kind:'move'|'help'|'undo'|undefined):number {
 const a=before.attempt;
 if(!leagueEnabled||!kind||next.meta.effectiveDay<equationLeagueStart||a.id!==next.attempt.id
   ||a.status!=='playing'||!scoresExamples(a)||before.profile.solvedIds.includes(a.puzzleId))return 0;
 const puzzle=getPuzzle(a.puzzleId),current=evaluate(puzzle,next.attempt);
 const existing=next.meta.leagueSeenEquations?.[a.puzzleId];
 // A migrated attempt can contain valid equations and a retained undo history.
 const seen=new Set(existing??before.meta.starRace?.consumed[a.puzzleId]??[]);
 const observed=existing?[a]:[a,...a.history];
 for(const layout of observed)evaluate(puzzle,layout).forEach((state,index)=>{if(state==='valid')seen.add(index);});
 let points=0;
 for(const [index,state] of current.entries()){
  if(state!=='valid'||seen.has(index))continue;
  seen.add(index);
  if(kind==='move')points++;
 }
 if(seen.size)(next.meta.leagueSeenEquations??={})[a.puzzleId]=[...seen].sort((a,b)=>a-b);
 const week=next.league?.active,at=Date.parse(now);
 if(!points||week?.policy.version!=='league-lab-4'||at<week.joinedAt||at>=week.endAt||at<next.league!.lastSeenAt)return 0;
 const journal=week.equationPoints!;
 journal[a.puzzleId]=(journal[a.puzzleId]??0)+points;
 return points;
}

export function settleLeagueExamples(save:Save,now:string,dailyWasComplete:boolean,autoJoined:boolean):void {
 const {attempt,league,result}=save,week=league?.active;
 if(!leagueEnabled||!result||week?.policy.version!=='league-lab-4'||!scoresExamples(attempt))return;
 const at=Date.parse(now);
 if(at<league!.lastSeenAt||at<week.joinedAt||at>=week.endAt)return;
 const equations=result.first?week.equationPoints?.[attempt.puzzleId]??0:0;
 const dailyPoints=week.dailyPoints!;
 const day=attempt.dayKey;
 const bonus=attempt.mode==='daily'&&day&&attempt.leagueDailyPromise&&!dailyWasComplete&&!Object.hasOwn(dailyPoints,day)?leagueDailyBonus:0;
 if(bonus)dailyPoints[day!]=result.id;
 const points=equations+bonus;
 if(!points)return;
 const rows=leagueRows(week,at),after=rows.find(row=>row.id==='self')!;
 const before=leagueRows(week,at,leaguePoints(week)-points).find(row=>row.id==='self')!;
 const higher=rows.find(row=>row.place===after.place-1);
 result.league={weekId:week.id,points,equations,dailyBonus:bonus,fromPoints:before.points,toPoints:after.points,
  fromPlace:before.place,toPlace:after.place,...(higher?{gap:Math.max(1,higher.points-after.points)}:{}),...(autoJoined?{autoJoined:true}:{})};
}
