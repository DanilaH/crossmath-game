import {describe,expect,it} from 'vitest';
import {createSave,decodeSave} from '../src/app/model';
import type {Save} from '../src/app/model';
import {GameSession} from '../src/app/session';
import {SaveRepository,SAVE_KEY} from '../src/app/saveRepository';
import {getPuzzle} from '../src/content/catalog';
import {campaignRoute} from '../src/content/campaign47';
import {generatedDailyAnswer} from '../src/content/generatedDailyRecord';
import {createAttempt,applyCommand} from '../src/core/engine';
import {evaluate} from '../src/core/types';
import {joinLeague,leagueEnabled,leaguePoints,leagueRows} from '../src/meta/league';
import {applyLeagueExamples,dailyLeagueOffer} from '../src/meta/leagueScoring';
import {product} from '../src/product/releaseProfile';
import oldAnswers from '../docs/spec/product/content_v09/author_solutions.json';
import newAnswers from '../docs/spec/product/content_v2/author_solutions.json';

const start='2026-12-07T11:00:00.000Z';
const zone='Asia/Yekaterinburg';
const answers:Record<string,{answer:number[]}>= {...oldAnswers,...newAnswers};
async function setup(now=start,puzzleId?:string){
 const seed=createSave('week-equations',now,zone,'first');
 seed.profile.coins=1200;
 seed.profile.solvedIds=campaignRoute(seed).filter(id=>id!==puzzleId&&id!==seed.attempt.puzzleId).slice(30,46);
 if(puzzleId){seed.attempt=createAttempt(getPuzzle(puzzleId),'first');seed.profile.campaignCursor=campaignRoute(seed).indexOf(puzzleId);}
 const data=new Map<string,string>();let count=0,fail=false;
 const storage={getItem:async(k:string)=>data.get(k)??null,removeItem:async(k:string)=>{data.delete(k);},
  setItem:async(k:string,v:string)=>{if(fail&&k===SAVE_KEY)throw Error('disk full');data.set(k,v);}};
 const repo=new SaveRepository(storage,()=>structuredClone(seed));
 const open=async()=>new GameSession(await repo.load(),repo,()=>`league-v4-${++count}`,()=>now);
 return {session:await open(),open,repo,setTime:(date:string)=>{now=date;},setFail:(value:boolean)=>{fail=value;}};
}
function placement(save:Save,cellId:number){
 const puzzle=getPuzzle(save.attempt.puzzleId),answer=answers[puzzle.puzzleId]?.answer??generatedDailyAnswer(puzzle.puzzleId)!;
 const token=puzzle.tray.findIndex((value,i)=>value===answer[cellId]&&!Object.values(save.attempt.placements).includes(`t${i}`));
 expect(token).toBeGreaterThanOrEqual(0);
 return {type:'PlaceFromTray' as const,tokenId:`t${token}`,cellId};
}
async function solve(session:GameSession){
 const p=getPuzzle(session.state.attempt.puzzleId);
 for(const cell of p.cells)if(cell.given===undefined&&session.state.attempt.placements[cell.id]===undefined){
  expect((await session.command(placement(session.state,cell.id))).outcome).toBe('applied');
 }
}
const points=(session:GameSession)=>leaguePoints(session.state.league!.active!);

describe.runIf(leagueEnabled)('Weekly League per equation',()=>{
 it('freezes an enrolled v3 week and selects v4 only for a newly opened Monday week',async()=>{
  const f=await setup('2026-12-06T18:50:00Z');
  await f.session.enterLeague();
  expect(f.session.state.league!.active!.policy.version).toBe('league-lab-3');
  const plan=structuredClone(f.session.state.league!.active!.bots);
  await solve(f.session);
  expect(f.session.state.result?.league?.points).toBe(1);
  expect(f.session.state.league!.active!.bots).toEqual(plan);
  f.setTime('2026-12-06T19:00:00Z');await f.session.refreshDay();await f.session.enterLeague();
  expect(f.session.state.league!.active!.policy.version).toBe('league-lab-4');
  expect(f.session.state.league!.history[0]!.points).toBe(1);
  expect(f.session.state.league!.history[0]!.policyVersion).toBe('league-lab-3');
  await f.session.restart();await solve(f.session);
  expect(points(f.session)).toBe(0);
  expect(decodeSave(await f.repo.load()).league).toEqual(f.session.state.league);
 });
 it('records two independent equations on a real crossing, survives restart and a new week',async()=>{
  const f=await setup(start,'cm-own-02-220'),s=f.session;
  await s.enterLeague();
  const p=getPuzzle(s.state.attempt.puzzleId);
  const crossing=p.cells.find(c=>c.given===undefined&&p.equations.filter(eq=>eq.cells.includes(c.id)).length===2)!;
  const ids=p.equations.filter(eq=>eq.cells.includes(crossing.id)).flatMap(eq=>eq.cells).filter(id=>id!==crossing.id&&p.cells.find(c=>c.id===id)!.given===undefined);
  for(const id of new Set(ids))await s.command(placement(s.state,id));
  const before=points(s),oldSave=structuredClone(s.state);
  f.setFail(true);await expect(s.command(placement(s.state,crossing.id))).rejects.toThrow('disk full');
  expect(s.state).toEqual(oldSave);
  f.setFail(false);await s.command(placement(s.state,crossing.id));
  expect(s.lastLeagueGain).toBe(2);expect(points(s)).toBe(before+2);
  const cold=await f.open();expect(points(cold)).toBe(before+2);
  await cold.command({type:'Undo'});await cold.command(placement(cold.state,crossing.id));
  expect(cold.lastLeagueGain).toBe(0);expect(points(cold)).toBe(before+2);
  await cold.restart();
  f.setTime('2026-12-14T12:00:00Z');await cold.refreshDay();await cold.enterLeague();
  for(const id of new Set(ids))await cold.command(placement(cold.state,id));
  await cold.command(placement(cold.state,crossing.id));
  expect(cold.lastLeagueGain).toBe(0);expect(points(cold)).toBe(0);
 });
 it('pays the same hint cost, credits a manually placed explanation and consumes automatic placement',async()=>{
  const manual=await setup(),s=manual.session;await s.enterLeague();
  const plan=s.prepareHelp('explain')!;
  const receipt=await s.help('explain','manual-proof',0,plan,0,true);
  expect(receipt.outcome).toBe('applied');expect(s.state.attempt.placements).toEqual({});
  expect(points(s)).toBe(0);await s.command(placement(s.state,plan.assignments[0]!.cellId));
  expect(s.lastLeagueGain).toBeGreaterThan(0);
  const automatic=await setup(),a=automatic.session;await a.enterLeague();
  const reveal=a.prepareHelp('reveal',plan.assignments[0]!.cellId)!;
  const paid=await a.help('reveal','automatic',0,reveal);
  expect(paid.outcome).toBe('applied');expect(paid.costCoins).toBe(receipt.costCoins);expect(paid.costCredits).toBe(receipt.costCredits);
  expect(points(a)).toBe(0);await a.restart();await a.command(placement(a.state,plan.assignments[0]!.cellId));
  expect(a.lastLeagueGain).toBe(0);expect(points(a)).toBe(0);
 });
 it('keeps proof of an already resolved example through late entry on an unfinished board',async()=>{
  const f=await setup(start,'cm-own-02-220'),s=f.session;
  const p=getPuzzle(s.state.attempt.puzzleId);
  const equation=p.equations.find(eq=>eq.cells.some(id=>p.cells.find(c=>c.id===id)!.given===undefined))!;
  const holes=equation.cells.filter(id=>p.cells.find(c=>c.id===id)!.given===undefined);
  for(const id of holes)await s.command(placement(s.state,id));
  expect(evaluate(p,s.state.attempt)).toContain('valid');
  expect(s.state.attempt.status).toBe('playing');
  await s.enterLeague();await s.command({type:'Undo'});await s.command(placement(s.state,holes.at(-1)!));
  expect(points(s)).toBe(0);
 });
 it('awards fourteen example points plus seven for Today once; the archive earns only examples',async()=>{
  const f=await setup('2026-12-11T11:00:00Z'),s=f.session;await s.enterLeague();
  expect(dailyLeagueOffer(s.state,'2026-12-11')).toBe(true);
  const playableExamples=()=>{
   const p=getPuzzle(s.state.attempt.puzzleId);
   return p.equations.filter(eq=>eq.cells.some(id=>p.cells.find(cell=>cell.id===id)!.given===undefined)).length;
  };
  expect(await s.openDaily('2026-12-11')).toBe('opened');const today=playableExamples();await solve(s);
  if(product.candidate)expect(today).toBe(14);
  expect(s.state.result!.league).toMatchObject({equations:today,dailyBonus:7,points:today+7});
  expect(points(s)).toBe(today+7);
  expect((await f.repo.load()).result?.league?.dailyBonus).toBe(7);
  await s.restart();await solve(s);expect(points(s)).toBe(today+7);
  expect(dailyLeagueOffer(s.state,'2026-12-09')).toBe(false);
  expect(await s.openDaily('2026-12-09')).toBe('opened');const archive=playableExamples();await solve(s);
  if(product.candidate)expect(archive).toBe(15);
  expect(s.state.result!.league).toMatchObject({equations:archive,dailyBonus:0,points:archive});
  expect(points(s)).toBe(today+7+archive);
 });
 it('honours a promised Today bonus with help and across the Sunday midnight boundary',async()=>{
  const f=await setup('2026-12-13T18:55:00Z'),s=f.session;await s.enterLeague();
  expect(await s.openDaily('2026-12-13')).toBe('opened');
  const reveal=s.prepareHelp('reveal')!;expect((await s.help('reveal','daily-help',s.state.attempt.boardRevision,reveal)).outcome).toBe('applied');
  expect(s.state.attempt.leagueDailyPromise).toBe(true);
  f.setTime('2026-12-13T19:00:05Z');const cold=await f.open();await cold.restore();
  if(!product.candidate)await cold.enterLeague();
  await solve(cold);
  if(product.candidate)expect(cold.state.result!.league).toMatchObject({equations:0,points:7});
  expect(cold.state.result!.league?.dailyBonus).toBe(7);
  expect(cold.state.league!.history).toHaveLength(1);
  expect(cold.state.league!.active?.startDay).toBe('2026-12-14');
  expect(points(cold)).toBe(cold.state.result!.league!.points);
  expect((await f.repo.load()).league!.active!.dailyPoints).toEqual({'2026-12-13':cold.state.result!.id});
 });
 it('credits a real Free Play layout and uses accumulated points before a late join',()=>{
  const save=createSave('late-equations','2026-12-07T09:00:00Z',zone,'late');
  const puzzle=getPuzzle(save.attempt.puzzleId);save.attempt=createAttempt(puzzle,'late','free');
  save.league=joinLeague(undefined,save.profile.id,zone,'2026-12-12T11:00:00Z')!;
  expect(leagueRows(save.league.active!,save.league.active!.joinedAt).find(r=>r.id!=='self')!.points).toBeGreaterThan(130);
  const cell=puzzle.cells.find(c=>c.given===undefined)!;
  const after=structuredClone(save);
  after.attempt=applyCommand(puzzle,save.attempt,{...placement(save,cell.id),expectedRevision:0,commandId:'one-free'}).state;
  expect(applyLeagueExamples(save,after,'2026-12-12T11:00:00Z','move')).toBeGreaterThan(0);
 });
});
