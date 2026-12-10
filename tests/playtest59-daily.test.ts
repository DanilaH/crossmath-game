import {describe,expect,it,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {createSave,decodeSave} from '../src/app/model';
import {GameSession} from '../src/app/session';
import {SaveRepository} from '../src/app/saveRepository';
import {planSave,readSave} from '../src/app/savePages';
import {campaignRoute} from '../src/content/campaign47';
import {config,getPuzzle} from '../src/content/catalog';
import {dailyStreakView} from '../src/meta/dailyEngagement';
import {notificationProjection,reminderEntryAllowed} from '../src/meta/notifications';
import {joinLeague,recordLeagueWin,leagueEnabled} from '../src/meta/league';

const initial='2026-11-30T10:00:00Z';
const answers={...JSON.parse(readFileSync('docs/spec/product/content_v2/author_solutions.json','utf8')),...JSON.parse(readFileSync('docs/spec/product/content_v09/author_solutions.json','utf8'))};
async function fixture(){
 const seed=createSave('streak-profile',initial,'Asia/Yekaterinburg','streak-first');
 seed.profile.solvedIds=campaignRoute(seed).slice(0,config.unlockProposal.dailyAfterNewWins);
 const memory=new Map<string,string>();
 const repo=new SaveRepository({getItem:async key=>memory.get(key)??null,setItem:async(key,value)=>{memory.set(key,value);},removeItem:async key=>{memory.delete(key);}},()=>seed);
 let id=0,now=initial;
 const session=new GameSession(await repo.load(),repo,()=>`daily59-${++id}`,()=>now);
 await session.restore();
 return {session,repo,date:(value:string)=>{now=value;}};
}

function solution(session:GameSession){
 const p=getPuzzle(session.state.attempt.puzzleId);
 const taken=new Set<string>();
 return p.cells.filter(c=>c.given===undefined).map(c=>{
  const index=p.tray.findIndex((num,i)=>num===answers[p.puzzleId].answer[c.id]&&!taken.has(`t${i}`));
  const tokenId=`t${index}`;taken.add(tokenId);
  return {type:'PlaceFromTray',tokenId,cellId:c.id} as const;
 });
}

async function win(session:GameSession,day:string){
 expect(await session.openDaily(day)).toBe('opened');
 for(const move of solution(session))await session.command(move);
 expect(session.state.attempt.status).toBe('won');
}

describe('Daily streak records the first saved today, in the profile calendar',()=>{
 it('increments for two consecutive dates and only enables one reminder offer',async()=>{
  const {session,repo,date}=await fixture();
  await win(session,'2026-11-30');
  expect((await repo.load()).meta.dailyStreak).toEqual({since:'2026-11-30',lastDay:'2026-11-30',count:1,best:1});
  expect(session.state.result?.dailyStreakCount).toBe(1);
  await session.navigate('calendar');
  expect(await session.chooseDailyReminder('enabled')).toBe(true);
  expect(await session.chooseDailyReminder('declined')).toBe(false);
  date('2026-11-30T20:00:00Z');
  await session.refreshDay();
  await win(session,'2026-12-01');
  expect(session.state.result?.dailyStreakCount).toBe(2);
  date('2026-12-02T20:00:00Z');
  await session.refreshDay();
  expect(dailyStreakView(session.state)).toMatchObject({count:0,best:2,nextCount:1});
 });

 it('does not count archive work, replay, or an effective date ahead of a rolled-back clock',async()=>{
  const {session,date}=await fixture();
  await win(session,'2026-11-29');
  expect(session.state.meta.dailyStreak).toBeUndefined();
  await win(session,'2026-11-30');
  // Returning to an existing result is not a new receipt.
  await session.navigate('calendar');await session.openDaily('2026-11-30');
  const saved=session.state.meta.dailyStreak;
  date('2026-11-30T20:00:00Z');await session.refreshDay();
  expect(await session.openDaily('2026-12-01')).toBe('opened');
  date(initial);
  for(const move of solution(session))await session.command(move);
  expect(session.state.meta.dailyStreak).toEqual(saved);
  expect(session.state.result?.dailyStreakCount).toBeUndefined();
 });

 it('failed final writes cannot advance a streak and legacy completion dates are never backfilled',async()=>{
  const {session,repo}=await fixture();
  const state=structuredClone(session.state);
  state.meta.completedDates=['2026-11-28','2026-11-29'];
  expect(decodeSave(state).meta.dailyStreak).toBeUndefined();
  expect(await session.openDaily('2026-11-30')).toBe('opened');
  const moves=solution(session);
  for(const move of moves.slice(0,-1))await session.command(move);
  vi.spyOn(repo,'commit').mockRejectedValueOnce(new Error('Disk failure'));
  await expect(session.command(moves.at(-1)!)).rejects.toThrow();
  expect((await repo.load()).meta.dailyStreak).toBeUndefined();
  await session.command(moves.at(-1)!);
  expect((await repo.load()).meta.dailyStreak?.count).toBe(1);
 });

 it('a paged save publishes the alarm projection inside its atomic root',async()=>{
  const {session}=await fixture();
  await win(session,'2026-11-30');
  await session.navigate('calendar');await session.chooseDailyReminder('enabled');
  const state=structuredClone(session.state);
  Object.assign(state,{payloadForPageBoundary:'x'.repeat(140_000)});
  const packed=JSON.parse((await planSave(state)).raw);
  expect(packed.storageFormat).toBe('crossmath.pages.v1');
  expect(packed.dailyReminder).toEqual({day:'2026-11-30',solved:true,zone:'Asia/Yekaterinburg',language:'ru'});
  expect(packed.notifications).toEqual(notificationProjection(state));
 });

 it('publishes a durable Daily move in both the current and parked slot and strips inline metadata on restore',async()=>{
  const {session,date}=await fixture();
  await win(session,'2026-11-30');
  await session.navigate('calendar');
  await session.chooseDailyReminder('enabled');
  date('2026-12-01T10:00:00Z');
  await session.openDaily('2026-12-01');
  expect(notificationProjection(session.state)?.daily?.savedMove).toBe(false);
  await session.command(solution(session)[0]!);
  expect(notificationProjection(session.state)?.daily).toEqual({solved:false,savedMove:true,streakLast:'2026-11-30'});
  await session.openCampaign();
  const state=session.state;
  const plan=await planSave(state);
  expect(JSON.parse(plan.raw).notifications.daily.savedMove).toBe(true);
  expect(await readSave(plan.raw,{} as Parameters<typeof readSave>[1])).toEqual(state);
 });

 it.runIf(leagueEnabled)('keeps League consent separate and validates next-week entry before joining',async()=>{
  const {session}=await fixture();
  const state=session.state;
  const date='2026-11-30T10:00:00Z';
  const league=joinLeague(undefined,state.profile.id,state.profile.timeZone,date)!;
  state.league=league;
  state.meta.screen='league';
  expect(await session.chooseLeagueReminder('enabled')).toBe(false);
  const puzzle=getPuzzle(state.attempt.puzzleId);
  expect(recordLeagueWin(league,{profileId:state.profile.id,weekId:league.active!.id,receiptId:'win:league-reminder',
    puzzleId:puzzle.puzzleId,mode:'campaign',difficulty:puzzle.difficulty,assisted:false,at:Date.parse(date)},date)).toBeGreaterThan(0);
  expect(await session.chooseLeagueReminder('enabled')).toBe(true);
  expect(session.state.meta.dailyReminder).toBeUndefined();
  expect(notificationProjection(session.state)?.league?.active?.points).toBeGreaterThan(0);
  const now=new Date('2026-12-07T14:15:00Z');
  const entry={kind:'league-opening',day:'2026-12-07',expires:Date.parse('2026-12-07T16:00:00Z')} as const;
  expect(reminderEntryAllowed(session.state,entry,now)).toBe(true);
  expect(reminderEntryAllowed(session.state,{...entry,day:'2026-11-30'},now)).toBe(false);
  session.state.league=joinLeague(session.state.league,state.profile.id,state.profile.timeZone,now.toISOString())!;
  expect(reminderEntryAllowed(session.state,entry,now)).toBe(false);
 });
});
