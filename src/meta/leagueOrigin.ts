import type {Save} from '../app/model';

export interface LeagueResultReturn {
  kind:'result';
  slot:string;
  attemptId:string;
  resultId:string;
}

export function wonResultOrigin(save:Save):LeagueResultReturn|undefined {
  const {attempt,result,meta}=save;
  if(attempt.status!=='won'||!result||result.attemptId!==attempt.id||result.id!==`win:${attempt.id}`)return;
  return {kind:'result',slot:meta.activeSlot,attemptId:attempt.id,resultId:result.id};
}

export function matchesLeagueResult(save:Save,origin:LeagueResultReturn|undefined):boolean {
  const active=wonResultOrigin(save);
  return Boolean(origin?.kind==='result'&&active&&origin.slot===active.slot&&
    origin.attemptId===active.attemptId&&origin.resultId===active.resultId);
}

export function leagueBackScreen(save:Save):'play'|'home'|'profile' {
  if(save.meta.screen==='league'&&matchesLeagueResult(save,save.meta.leagueResultReturn))return 'play';
  return save.meta.leagueOrigin??'profile';
}
