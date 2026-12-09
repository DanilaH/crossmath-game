import {getDailyStreak,recordDailyStreak} from '@danilah/mini-games-kit/core';
import type {DailyStreakState} from '@danilah/mini-games-kit/core';
import type {Save,Completion} from '../app/model';
import {isCalendarDay,profileDay} from './calendar';

export type DailyReminderChoice='enabled'|'declined';
export type ReminderChannel='daily'|'league';
export type SavedDailyStreak=DailyStreakState&{since:string};

export function settleDailyStreak(save:Save,receipt:Completion,now:string):void {
  const day=save.attempt.dayKey!;
  if(day!==save.meta.effectiveDay||day!==profileDay(now,save.profile.timeZone))return;
  const old=save.meta.dailyStreak;
  const step=recordDailyStreak(old??null,day,save.meta.effectiveDay);
  if(!step.recorded||!step.state)return;
  save.meta.dailyStreak={...step.state,since:old?.since??day};
  receipt.dailyStreakCount=step.state.count;
}

export function dailyStreakView(save:Save){
  return getDailyStreak(save.meta.dailyStreak??null,save.meta.effectiveDay);
}

export function validateDailyEngagement(save:Save):void {
  const {dailyStreak,dailyReminder,leagueReminder,effectiveDay,completedDates}=save.meta;
  if(dailyStreak!==undefined){
    if(!dailyStreak||!isCalendarDay(dailyStreak.since)||dailyStreak.since>dailyStreak.lastDay
       ||dailyStreak.lastDay>effectiveDay||!completedDates.includes(dailyStreak.lastDay))throw Error('Invalid daily streak');
    getDailyStreak(dailyStreak,effectiveDay);
  }
  if(dailyReminder!==undefined&&dailyReminder!=='enabled'&&dailyReminder!=='declined')throw Error('Invalid reminder intent');
  if(leagueReminder!==undefined&&leagueReminder!=='enabled'&&leagueReminder!=='declined')throw Error('Invalid League reminder intent');
}

/** Read-only projection for the Android alarm receiver when the save root is paged. */
export function dailyReminderProjection(save:Save){
  if(save.meta.dailyReminder!=='enabled')return;
  const day=save.meta.effectiveDay;
  return {day,solved:save.meta.completedDates.includes(day),zone:save.profile.timeZone,language:save.settings.language};
}
