import type {Save} from '../app/model';
import {campaignRoute} from '../content/campaign47';
import {getPuzzle} from '../content/catalog';
import {freeTiers,remainingFreeTierPuzzles} from '../content/freeTiers';
import {evaluate} from '../core/types';
import type {Attempt, Difficulty, Puzzle} from '../core/types';
import {leagueAliasPools,leagueAliases} from './leagueAliases';
import {advanceRaceBoard,initialRaceBoard,nextRaceRandom,raceFee,raceOrder,racePrizes,raceTarget,raceUnlockWins,strengthNames} from './starRaceClock';
import type {RaceBoard,RaceOpponent,RaceStrength} from './starRaceClock';

type EligibleMode = 'campaign' | 'free';
type RaceSource = 'home' | 'modes' | 'board' | 'result' | 'rematch';
type Bucket = 'all' | Difficulty;
interface PaceSample {seconds: number; stars: number; samples: number}
interface PaceWindow {seconds: number; stars: number}
interface RaceCredit {puzzleId:string;equation:number;stars:number}
export interface RaceEntry {
  id: string;
  policy: 'race-v1';
  source: RaceSource;
  start: number;
  mode: EligibleMode;
  tier: Difficulty;
  fee: number;
  first: boolean;
}
export interface RaceMatch {seed: number; opponents: [RaceOpponent,RaceOpponent]; initialPace: number}
export interface ActiveRace extends RaceMatch {
  board: RaceBoard;
  pace: number;
  activeSeconds: number;
  window: PaceWindow[];
  updateAfter: number;
  credits: RaceCredit[];
  gains: Partial<Record<`${EligibleMode}:${Difficulty}`,number>>;
}
export interface RaceResult extends RaceEntry {
  opponents: [RaceOpponent,RaceOpponent];
  initialPace: number;
  finalPace: number;
  scores: RaceBoard['scores'];
  reached: RaceBoard['reached'];
  place: 1 | 2 | 3 | null;
  end: number;
  activeSeconds: number;
  credits: RaceCredit[];
  gains: ActiveRace['gains'];
  prize: number;
  net: number;
  reason: 'finish' | 'forfeit' | 'technical';
  attemptId: string;
}
export interface RaceState {
  version: 1;
  started: number;
  entry?: RaceEntry;
  active?: ActiveRace;
  last?: RaceResult;
  recent: RaceResult[];
  totals: {places: [number,number,number]; forfeits: number; voids: number; net: number};
  consumed: Record<string,number[]>;
  history: Partial<Record<Bucket,PaceSample>>;
  invite: {wins: number; day?: string; session?: string; dismissedDay?: string};
  quarantine?: {entryId?: string};
}
export interface RaceGain {stars: number; equations: number[]}
export type RaceAdmission = 'ready' | 'locked' | 'active' | 'board' | 'funds' | 'exhausted';

const createRaceState = (): RaceState => ({version:1, started:0, recent:[], totals:{places:[0,0,0], forfeits:0, voids:0, net:0},
  consumed:{}, history:{}, invite:{wins:0}});
const ranges: Record<RaceStrength, readonly [number,number]> = {
  easy:[.75,.9], comparable:[.9,1.1], strong:[1.15,1.35], overwhelming:[1.8,2.2],
};
const clamp = (value: number, min: number, max: number) => Math.max(min,Math.min(max,value));
export const raceUnlocked = (save: Save) => save.profile.solvedIds.length >= raceUnlockWins;
export const racePrice = (save: Save) => save.meta.starRace?.started ? raceFee : 0;

function eligibleMode(mode: Attempt['mode']): mode is EligibleMode {
  return mode === 'campaign' || mode === 'free';
}
function eligibleBoard(save: Save, attempt = save.attempt): boolean {
  return eligibleMode(attempt.mode) && attempt.status === 'playing' && !attempt.userPaused && !save.profile.solvedIds.includes(attempt.puzzleId);
}
export function equationWeights(puzzle: Puzzle): number[] {
  const holes = new Set(puzzle.cells.filter(cell => cell.given === undefined).map(cell => cell.id));
  return puzzle.equations.map(equation => equation.cells.filter(cell => holes.has(cell)).length);
}
function availableStars(save: Save): number {
  const excluded = new Set(save.profile.solvedIds);
  const active = [save.attempt,...Object.values(save.meta.inactive).map(slot => slot.attempt)].filter(attempt => eligibleBoard(save,attempt));
  const route = campaignRoute(save).slice(save.profile.campaignCursor);
  const available = new Set([...active.map(attempt => attempt.puzzleId), ...route, ...remainingFreeTierPuzzles(excluded)]);
  let stars = 0;
  for (const id of available) {
    if (excluded.has(id)) continue;
    const puzzle = getPuzzle(id);
    const consumed = save.meta.starRace?.consumed[id] ?? [];
    const attempt = active.find(item => item.puzzleId === id);
    const values = attempt && evaluate(puzzle,attempt);
    stars += equationWeights(puzzle).reduce((total, weight, index) => total + (consumed.includes(index) || values?.[index] === 'valid' ? 0 : weight),0);
    if (stars >= raceTarget) break;
  }
  return stars;
}
export function raceAdmission(save: Save): RaceAdmission {
  if (!raceUnlocked(save)) return 'locked';
  if (save.meta.starRace?.active) return 'active';
  if (save.profile.coins < racePrice(save)) return 'funds';
  if (availableStars(save) < raceTarget) return 'exhausted';
  return !eligibleBoard(save) ? 'board' : 'ready';
}

function historicalPace(state: RaceState, tier: Difficulty): number {
  const specific = state.history[tier];
  const sample = specific && specific.seconds >= 45 && specific.samples >= 3 ? specific : state.history.all;
  return sample && sample.seconds >= 45 && sample.samples >= 3 ? clamp(sample.stars * 60 / sample.seconds,3,45) : 10;
}
export function prepareRace(save: Save): RaceMatch {
  const state = save.meta.starRace ?? createRaceState();
  // This offer is reproducible until starting it, including across process restart.
  const seed = [...`${save.profile.id}:race-v1:${state.started}`].reduce((acc, char) => Math.imul(acc ^ char.charCodeAt(0),16777619) >>> 0,2166136261);
  const tempo = historicalPace(state,getPuzzle(save.attempt.puzzleId).difficulty);
  const recent = state.recent.filter(item => item.reason === 'finish' && item.activeSeconds >= 30).slice(-5);
  const wins = recent.filter(item => item.place === 1).length;
  const profiles: [RaceStrength,RaceStrength] = state.started === 0 ? ['easy','comparable']
    : recent.length >= 3 && wins >= 3 && recent.some(result=>result.finalPace>=14) ? ['strong',seed % 9 === 0 ? 'overwhelming' : 'comparable']
    : recent.length >= 3 && wins === 0 ? ['easy','comparable'] : ['comparable',seed % 3 ? 'strong' : 'easy'];
  const pool = leagueAliasPools[seed % 4 < 3 ? 0 : 1]!;
  const first = nextRaceRandom(seed) % pool.length;
  const avatar = nextRaceRandom(nextRaceRandom(seed)) % 16;
  const opponent = (index: 0 | 1): RaceOpponent => {
    const rng = index ? nextRaceRandom(nextRaceRandom(nextRaceRandom(seed))) : nextRaceRandom(seed);
    const strength = profiles[index];
    const [low,high] = ranges[strength];
    return {alias: pool[index ? (first + 1 + rng % (pool.length - 1)) % pool.length : first]!,
      avatar:index ? (avatar + 1 + rng % 15) % 16 : avatar, strength,
      factor:Math.round((low + rng / 0xffffffff * (high-low))*1000)/1000,burst:index === 1,seed:rng};
  };
  return {seed,opponents:[opponent(0),opponent(1)],initialPace:tempo};
}

export function startRace(save: Save, at: number, source: RaceSource, match: RaceMatch): boolean {
  if (raceAdmission(save) !== 'ready') return false;
  const state = save.meta.starRace ??= createRaceState();
  const current = prepareRace(save);
  if (JSON.stringify(current) !== JSON.stringify(match)) return false;
  const fee = racePrice(save);
  const mode = save.attempt.mode;
  if (!eligibleMode(mode)) return false;
  const puzzle = getPuzzle(save.attempt.puzzleId);
  state.entry = {id:`race:${save.profile.id}:${state.started+1}`,policy:'race-v1',source,start:at,
    mode,tier:puzzle.difficulty,fee,first:fee===0};
  state.started++;
  state.invite.wins = 0;
  state.active = {...current,board:initialRaceBoard(at,current.opponents),pace:current.initialPace,
    activeSeconds:0,window:[],updateAfter:25,credits:[],gains:{}};
  const parked=Object.values(save.meta.inactive).map(slot=>slot.attempt);
  for(const attempt of [save.attempt,...parked]){
    if(!eligibleBoard(save,attempt))continue;
    const board=getPuzzle(attempt.puzzleId),weights=equationWeights(board);
    const valid=evaluate(board,attempt).flatMap((value,index)=>value==='valid'&&weights[index]?[index]:[]);
    if(valid.length)state.consumed[board.puzzleId]=[...new Set([...(state.consumed[board.puzzleId]??[]),...valid])];
  }
  save.profile.coins -= fee;
  return true;
}
function addPace(state: RaceState, tier: Difficulty, seconds: number, stars: number): void {
  for (const bucket of [tier,'all'] as const) {
    const sample = state.history[bucket] ??= {seconds:0,stars:0,samples:0};
    const carry = Math.min(1,Math.max(0,240-seconds)/Math.max(1,sample.seconds));
    sample.seconds = sample.seconds * carry + seconds;
    sample.stars = sample.stars * carry + stars;
    sample.samples = Math.min(100,sample.samples + Number(stars > 0));
  }
}
export function updateRacePace(active: ActiveRace, seconds: number, stars: number, tierPace: number): void {
  active.activeSeconds += seconds;
  if (seconds > 0 || stars > 0) active.window.push({seconds,stars});
  let span = active.window.reduce((sum,sample) => sum+sample.seconds,0);
  while (active.window.length > 80 || active.window.length > 1 && span - active.window[0]!.seconds >= 75) {
    span -= active.window.shift()!.seconds;
  }
  if (active.activeSeconds < active.updateAfter || span < 25) return;
  active.updateAfter = active.activeSeconds + 25;
  const earned = active.window.reduce((sum,sample) => sum+sample.stars,0);
  const estimate = (tierPace + earned) * 60 / (60 + span);
  active.pace = clamp(clamp(estimate,active.pace*.85,active.pace*1.15),active.initialPace*.65,active.initialPace*1.6);
}
function finish(save: Save, reason: RaceResult['reason'], at: number): void {
  const state=save.meta.starRace!, entry=state.entry!, active=state.active!;
  const place=reason==='finish' ? (raceOrder(active.board).indexOf(0)+1 as 1|2|3) : null;
  const prize=place===null ? reason==='technical' ? entry.fee : 0 : racePrizes[place-1]!;
  const result: RaceResult = {...entry,opponents:active.opponents,initialPace:active.initialPace,finalPace:active.pace,
    scores:active.board.scores,reached:active.board.reached,place,end:at,activeSeconds:active.activeSeconds,
    credits:active.credits,gains:active.gains,prize,net:prize-entry.fee,reason,attemptId:save.attempt.id};
  recordResult(save,state,result);
}
function recordResult(save:Save,state:RaceState,result:RaceResult):void {
  delete state.active;
  delete state.entry;
  state.last=result;
  state.recent.push(result);
  if (state.recent.length>18) state.recent.shift();
  if (result.place!==null) state.totals.places[result.place-1]!++;
  else if (result.reason==='technical') state.totals.voids++;
  else state.totals.forfeits++;
  state.totals.net+=result.net;
  save.profile.coins+=result.prize;
}
export function forfeitRace(save: Save, at: number): boolean {
  const active=save.meta.starRace?.active;
  if (!active) return false;
  active.board=advanceRaceBoard(active.board,at,0,active.pace,active.opponents);
  finish(save,active.board.scores.includes(raceTarget)?'finish':'forfeit',active.board.at);
  return true;
}

export function raceFrame(save: Save, at: number): RaceBoard | undefined {
  const race=save.meta.starRace?.active;
  return race && advanceRaceBoard(race.board,at,0,race.pace,race.opponents);
}

export function applyRaceProgress(before: Save, next: Save, at: number, elapsed: number, event?: 'move'|'help'|'undo'): RaceGain {
  let state=next.meta.starRace;
  const eligible=eligibleBoard(before) && before.meta.screen==='play';
  const seconds=eligible?clamp(elapsed,0,120):0;
  const attempt=before.attempt;
  const puzzle=(eligible||state?.active)?getPuzzle(attempt.puzzleId):undefined;
  const equations:number[]=[];
  let potential=0;
  if (eligible && puzzle && attempt.id===next.attempt.id && event) {
    const old=evaluate(puzzle,attempt), current=evaluate(puzzle,next.attempt);
    const weights=equationWeights(puzzle);
    const completed=current.flatMap((value,index) => value==='valid' && old[index]!=='valid' && weights[index] ? [index] : []);
    if (completed.length) {
      state ??= next.meta.starRace = createRaceState();
      const consumed=state.consumed[puzzle.puzzleId] ??= [];
      for (const index of completed) {
        if (consumed.includes(index)) continue;
        consumed.push(index);
        if (event!=='move') continue;
        equations.push(index);
        potential+=weights[index]!;
      }
    }
  }
  let stars=0;
  const active=state?.active;
  if (active && state?.entry && before.meta.starRace?.active) {
    const beforeScore=active.board.scores[0];
    const frame=advanceRaceBoard(active.board,at,potential,active.pace,active.opponents);
    // A clock-only observation leaves the finishing millisecond open to a confirmed input.
    active.board=potential===0&&frame.at===at&&frame.scores.includes(raceTarget)
      ? advanceRaceBoard(active.board,at-1,0,active.pace,active.opponents) : frame;
    stars=active.board.scores[0]-beforeScore;
    if (stars>0 && puzzle && eligibleMode(attempt.mode)) {
      const bucket=`${attempt.mode}:${puzzle.difficulty}` as const;
      active.gains[bucket]=(active.gains[bucket]??0)+stars;
      const weights=equationWeights(puzzle);
      let remaining=stars;
      for(const equation of equations){
        const credited=Math.min(remaining,weights[equation]!);
        if(!credited)break;
        active.credits.push({puzzleId:puzzle.puzzleId,equation,stars:credited});
        remaining-=credited;
      }
    }
    const finished=active.board.scores.includes(raceTarget);
    const counted=finished?Math.min(seconds,Math.max(0,active.board.at-before.meta.starRace.active.board.at)/1000):seconds;
    if (finished) {
      active.activeSeconds+=counted;
      finish(next,'finish',active.board.at);
    } else if (eligible && puzzle) {
      updateRacePace(active,counted,potential,historicalPace(state,puzzle.difficulty));
    }
  }
  if (puzzle && (seconds>0 || potential>0)) {
    state ??= next.meta.starRace = createRaceState();
    addPace(state,puzzle.difficulty,seconds,potential);
  }
  return {stars,equations:stars?equations:[]};
}
export function raceAfterCompletion(before: Save,next: Save): void {
  const state=next.meta.starRace;
  if (!state || !next.result?.first || next.result.id===before.result?.id) return;
  delete state.consumed[next.result.puzzleId];
  if (eligibleMode(next.attempt.mode) && raceUnlocked(before) && !before.meta.starRace?.active) state.invite.wins++;
}
export function raceInvitation(save:Save,session:string):boolean {
  const invite=save.meta.starRace?.invite;
  if (!invite || invite.wins<3 || save.meta.starRace?.active || !save.result?.first || !eligibleMode(save.attempt.mode)
    || invite.day===save.meta.effectiveDay || invite.session===session || racePrice(save)>save.profile.coins) return false;
  return !invite.dismissedDay || Date.parse(save.meta.effectiveDay)-Date.parse(invite.dismissedDay)>=259_200_000;
}
export type {RaceSource};

const int = (n: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): n is number =>
  Number.isSafeInteger(n) && Number(n) >= min && Number(n) <= max;
const number = (n: unknown, min: number, max: number): n is number => typeof n==='number' && Number.isFinite(n) && n>=min && n<=max;
const sources: readonly RaceSource[]=['home','modes','board','result','rematch'];
const dayPattern=/^\d{4}-\d{2}-\d{2}$/;
function validOpponents(list: unknown): list is [RaceOpponent,RaceOpponent] {
  if (!Array.isArray(list) || list.length!==2) return false;
  return list.every(bot => bot && strengthNames.includes(bot.strength) && leagueAliases.has(bot.alias) && int(bot.avatar,0,15)
    && int(bot.seed,0,0xffffffff) && typeof bot.burst==='boolean'
    && number(bot.factor,ranges[bot.strength as RaceStrength][0],ranges[bot.strength as RaceStrength][1]))
    && list[0].alias!==list[1].alias && list[0].avatar!==list[1].avatar;
}
function validEntry(entry: RaceEntry|undefined,profileId:string): entry is RaceEntry {
  return !!entry && typeof entry.id==='string' && entry.id.startsWith(`race:${profileId}:`)
    && int(Number(entry.id.slice(`race:${profileId}:`.length)),1) && entry.policy==='race-v1'
    && sources.includes(entry.source) && int(entry.start) && eligibleMode(entry.mode) && freeTiers.includes(entry.tier)
    && typeof entry.first==='boolean' && entry.fee===(entry.first?0:raceFee);
}
function validScores(scores: RaceBoard['scores'], reached: RaceBoard['reached'], start:number, end:number):boolean {
  return Array.isArray(scores) && scores.length===3 && scores.every(score=>int(score,0,raceTarget))
    && Array.isArray(reached) && reached.length===3 && reached.every((at,index)=>int(at,start,end)&&(scores[index]!==0||at===start));
}
function validGains(gains:ActiveRace['gains'],total:number):boolean {
  if (!gains || typeof gains!=='object' || Array.isArray(gains)) return false;
  const parts=Object.entries(gains);
  return parts.every(([key,value])=>/^(campaign|free):(easy|standard|hard|expert)$/.test(key)&&int(value,1,raceTarget))
    && parts.reduce((sum,[,value])=>sum+value,0)===total;
}
function validCredits(credits:RaceCredit[],score:number):boolean {
  if(!Array.isArray(credits)||credits.length>raceTarget)return false;
  const keys=new Set<string>();
  let total=0;
  for(const credit of credits){
    if(!credit||typeof credit.puzzleId!=='string'||!int(credit.equation)||!int(credit.stars,1,3))return false;
    try{if(credit.stars>(equationWeights(getPuzzle(credit.puzzleId))[credit.equation]??0))return false;}
    catch{return false;}
    const key=`${credit.puzzleId}:${credit.equation}`;
    if(keys.has(key))return false;
    keys.add(key);
    total+=credit.stars;
  }
  return total===score;
}
function validResult(result:RaceResult,id:string):boolean {
  return validEntry(result,id) && int(result.end,result.start) && validOpponents(result.opponents)
    && number(result.activeSeconds,0,Number.MAX_SAFE_INTEGER) && number(result.initialPace,3,45)
    && number(result.finalPace,result.initialPace*.65,result.initialPace*1.6)
    && typeof result.attemptId==='string' && validScores(result.scores,result.reached,result.start,result.end)
    && validCredits(result.credits,result.scores[0]) && validGains(result.gains,result.scores[0]) && result.net===result.prize-result.fee
    && (result.reason==='finish' ? int(result.place,1,3) && result.scores.includes(raceTarget)
      && raceOrder(result).indexOf(0)+1===result.place && result.prize===racePrizes[result.place-1]
      : result.place===null && (result.reason==='forfeit' && result.prize===0 || result.reason==='technical' && result.prize===result.fee));
}
function validActive(active:ActiveRace,entry:RaceEntry):boolean {
  const board=active?.board;
  return !!board && int(board.at,entry.start) && int(active.seed,0,0xffffffff) && validOpponents(active.opponents)
    && validScores(board.scores,board.reached,entry.start,board.at) && !board.scores.includes(raceTarget)
    && Array.isArray(board.bots) && board.bots.length===2 && board.bots.every(bot=>bot && int(bot.rng,0,0xffffffff)
      && int(bot.packet,1,3) && int(bot.threshold,bot.packet*880_000,bot.packet*1_120_000)
      && int(bot.work,0,bot.threshold-1))
    && number(active.initialPace,3,45) && number(active.pace,active.initialPace*.65,active.initialPace*1.6)
    && number(active.activeSeconds,0,Number.MAX_SAFE_INTEGER) && number(active.updateAfter,25,active.activeSeconds+25)
    && Array.isArray(active.window) && active.window.length<=80 && active.window.every(sample=>sample&&number(sample.seconds,0,120)&&int(sample.stars,0,12))
    && validCredits(active.credits,board.scores[0]) && validGains(active.gains,board.scores[0]);
}
function technicalOpponents():[RaceOpponent,RaceOpponent] {
  return leagueAliasPools[0]!.slice(0,2).map((alias,index)=>({alias,avatar:index,strength:'comparable',factor:1,burst:false,seed:index})) as [RaceOpponent,RaceOpponent];
}
/** Repair optional Race state inside the canonical save, keeping unrelated progress intact. */
export function validateRace(save:Save):void {
  const state=save.meta.starRace;
  if (state===undefined) return;
  const totals=state?.totals;
  const invites=state?.invite;
  if (!state || state.version!==1 || !int(state.started) || !totals || !Array.isArray(totals.places) || totals.places.length!==3
    || !totals.places.every(place=>int(place)) || !int(totals.forfeits) || !int(totals.voids) || !int(totals.net,-Number.MAX_SAFE_INTEGER)
    || !Array.isArray(state.recent) || state.recent.length>18 || !state.recent.every(result=>validResult(result,save.profile.id))
    || new Set(state.recent.map(result=>result.id)).size!==state.recent.length
    || JSON.stringify(state.last)!==JSON.stringify(state.recent.at(-1)) || !invites || !int(invites.wins)
    || [invites.day,invites.dismissedDay].some(day=>day!==undefined && (typeof day!=='string'||!dayPattern.test(day)))
    || invites.session!==undefined&&typeof invites.session!=='string') {
    // Without a valid money ledger there is no trusted debit to compensate.
    const priorCount=int(state?.started)?Math.max(1,state.started):1;
    save.meta.starRace={...createRaceState(),started:priorCount,quarantine:{}};
    return;
  }
  if (!state.history || typeof state.history!=='object' || Array.isArray(state.history)) state.history={};
  for (const key of ['all',...freeTiers] as const) {
    const sample=state.history[key];
    if (sample && (!number(sample.seconds,0,240.001)||!number(sample.stars,0,3000)||!int(sample.samples,0,100))) delete state.history[key];
  }
  if (!state.consumed || typeof state.consumed!=='object' || Array.isArray(state.consumed)) state.consumed={};
  for (const [id,keys] of Object.entries(state.consumed)) {
    try {
      const max=getPuzzle(id).equations.length-1;
      if (!Array.isArray(keys)||keys.length>max+1||new Set(keys).size!==keys.length||!keys.every(key=>int(key,0,max))) delete state.consumed[id];
    } catch { delete state.consumed[id]; }
  }
  if (!state.entry && !state.active) return;
  const entry=state.entry;
  if (validEntry(entry,save.profile.id) && entry.id===`race:${save.profile.id}:${state.started}`
    && entry.first===(state.started===1) && !state.recent.some(result=>result.id===entry.id)) {
    if (state.active && validActive(state.active,entry)) return;
    const opponents=validOpponents(state.active?.opponents)?state.active!.opponents:technicalOpponents();
    state.quarantine={entryId:entry.id};
    recordResult(save,state,{...entry,place:null,reason:'technical',net:0,prize:entry.fee,initialPace:10,finalPace:10,
      end:entry.start,activeSeconds:0,scores:[0,0,0],reached:[entry.start,entry.start,entry.start],opponents,credits:[],gains:{},attemptId:save.attempt.id});
  } else {
    state.quarantine={};
    delete state.entry;
    delete state.active;
  }
}
