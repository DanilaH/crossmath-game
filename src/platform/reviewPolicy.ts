import type {Save} from '../app/model';

export interface ReviewProgress {
  sessions:number;
  lastSession:string;
  activeSeconds:number;
  prepareAt?:number;
  launches:number[];
  done?:true;
}

const day=86_400_000;

export function recordReviewSession(save:Save,session:string|undefined,elapsed:number):void {
  if(!session||elapsed<=0)return;
  const state=save.meta.review??={sessions:0,lastSession:'',activeSeconds:0,launches:[]};
  state.activeSeconds=Math.min(600,state.activeSeconds+elapsed);
  if(state.sessions<2&&state.lastSession!==session){state.sessions++;state.lastSession=session;}
}

export function reviewEligible(save:Save,now:number):boolean {
  const state=save.meta.review;
  return !!state&&!state.done&&state.sessions>=2&&state.launches.length<2
    && now-(state.launches.at(-1)??-Infinity)>=30*day
    && state.activeSeconds>=600;
}

export function reviewMayPrepare(save:Save,now:number):boolean {
  return reviewEligible(save,now)&&now-(save.meta.review?.prepareAt??-Infinity)>=day;
}

export function validateReviewProgress(state:ReviewProgress|undefined):void {
  if(state===undefined)return;
  const timestamp=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>=0;
  if(!state||!Number.isInteger(state.sessions)||state.sessions<0||state.sessions>2
    ||typeof state.lastSession!=='string'||state.lastSession.length>64
    ||!Number.isFinite(state.activeSeconds)||state.activeSeconds<0||state.activeSeconds>600
    ||state.prepareAt!==undefined&&!timestamp(state.prepareAt)
    ||!Array.isArray(state.launches)||state.launches.length>2||!state.launches.every(timestamp)
    ||state.launches.length===2&&state.launches[1]!<state.launches[0]!+30*day
    ||state.done!==undefined&&state.done!==true)throw Error('Corrupt review progress');
}

export function recentPlaySeconds(lastAction:number,now:number,elapsed:number):number{
  const start=Math.max(lastAction,now-Math.max(0,elapsed)*1000);
  return Math.max(0,Math.min(now,lastAction+30_000)-start)/1000;
}
