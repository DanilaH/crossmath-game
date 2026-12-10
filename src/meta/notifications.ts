import type {Save} from '../app/model';
import {canResumeDaily,profileDay} from './calendar';
import {leagueEnabled,leaguePeriod,leaguePoints} from './league';

export type ReminderEntry={kind:'daily'|'league-opening'|'league-closing';day:string;expires:number};

export function canOfferLeagueReminder(save:Save):boolean {
  const week=save.league?.active;
  return leagueEnabled&&!save.leagueQuarantine&&save.meta.leagueReminder===undefined&&!!week&&leaguePoints(week)>0;
}

export function notificationProjection(save:Save) {
  const {meta,profile,settings}=save;
  const daily=meta.dailyReminder==='enabled';
  const league=leagueEnabled&&!save.leagueQuarantine&&meta.leagueReminder==='enabled' ? save.league : undefined;
  if(!daily&&!league)return;
  const day=meta.effectiveDay;
  const slot='daily:'+day;
  const attempt=meta.activeSlot===slot?save.attempt:meta.inactive[slot]?.attempt;
  const active=league?.active;
  const previous=league?.history.at(-1);
  return {
    version:1, revision:save.revision, profile:profile.id, day, zone:profile.timeZone, language:settings.language,
    ...(daily?{daily:{solved:meta.completedDates.includes(day),streakLast:meta.dailyStreak?.lastDay,
      savedMove:canResumeDaily(attempt)&&!!attempt?.history.length}}:{}),
    ...(league?{league:{observedAt:league.lastSeenAt,
      active:active?{startDay:active.startDay,endAt:active.endAt,points:leaguePoints(active)}:null,
      previous:previous?{startDay:previous.startDay,endAt:previous.endAt,points:previous.points}:null}}:{}),
  };
}

export function reminderEntryAllowed(save:Save,entry:ReminderEntry,now=new Date()):boolean {
  if(now.getTime()>=entry.expires)return false;
  if(entry.kind==='daily'){
    return save.meta.dailyReminder==='enabled'&&entry.day===profileDay(now.toISOString(),save.profile.timeZone)
      &&!save.meta.completedDates.includes(entry.day);
  }
  const state=save.league;
  if(!leagueEnabled||save.leagueQuarantine||!state||save.meta.leagueReminder!=='enabled'||now.getTime()<state.lastSeenAt)return false;
  const current=leaguePeriod(now.toISOString(),save.profile.timeZone);
  if(entry.day!==current.startDay)return false;
  if(entry.kind==='league-closing')return state.active?.startDay===current.startDay&&leaguePoints(state.active)>0;
  if(state.active?.startDay===current.startDay)return false;
  const previous=state.active??state.history.at(-1);
  return !!previous&&previous.endAt===current.startAt&&('contributions' in previous?leaguePoints(previous):previous.points)>0;
}
