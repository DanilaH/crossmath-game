import { calendarDayIndex, isCalendarDay } from '@danilah/mini-games-kit/core';
import { config, dailyBank, releaseDailyBank, dailyVersion, routes } from '../content/catalog';
import {generatedDailyStart} from '../content/generatedDailyRecord';
import {product} from '../product/releaseProfile';
import type { Attempt } from '../core/types';
export { calendarDayIndex, isCalendarDay };
export function profileDay(instant:string,zone:string):string {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(instant));
  const field=(type:string)=>parts.find(p=>p.type===type)!.value;
  return `${field('year')}-${field('month')}-${field('day')}`;
}
export const dayFromIndex=(index:number):string=>new Date(index*86_400_000).toISOString().slice(0,10);
export const usesGeneratedDaily=(day:string):boolean=>product.candidate&&day>=generatedDailyStart&&isCalendarDay(day);
function calendarIndex(day:string,length:number):number {
  const offset=calendarDayIndex(day)-calendarDayIndex(routes.dailyEpoch);
  return ((offset%length)+length)%length;
}
export function generatedDailyFallback(day:string):string {
  // The original 100-field cycle is part of the seeded v1 date contract.
  const index=(calendarDayIndex(day)-calendarDayIndex('2026-01-01'))%100;
  return index<50?'cm-own-02-'+(226+index):'cm-own-03-'+String(index-9).padStart(3,'0');
}
export function calendarPuzzle(day:string, legacy = false):string {
  const sequence = legacy ? routes.dailySequence : dailyVersion==='calendar-v3'?releaseDailyBank:dailyBank;
  return sequence[calendarIndex(day,sequence.length)]!;
}
const dailyHistoryStart='2026-06-01';

export function dateAvailable(effectiveDay:string,selected:string):boolean {
  if(!isCalendarDay(selected))return false;
  return selected>=dailyArchiveStart(effectiveDay)&&selected<=effectiveDay;
}

export function dailyArchiveStart(effectiveDay:string):string {
  const recent=dailyResultRetentionStart(effectiveDay);
  return recent<dailyHistoryStart?recent:dailyHistoryStart;
}

export function dailyResultRetentionStart(effectiveDay:string):string {
  return dayFromIndex(calendarDayIndex(effectiveDay)-config.calendar.previousDaysAccessible);
}

export function canResumeDaily(attempt: Attempt | undefined): boolean {
  return attempt?.mode === 'daily' && attempt.status === 'playing' && attempt.lives > 0;
}
