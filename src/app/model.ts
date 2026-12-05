import {validateRace} from '../meta/starRace';
import {discoveryAvailable,discoveryKeys} from '../meta/discovery';
import type {DiscoveryKey} from '../meta/discovery';
import {product} from '../product/releaseProfile';
import {validateTierAttempt,validateTierJournal} from '../content/freeTiers';
import {campaignRoute,previousCampaignRoute,validateCampaignPlan} from '../content/campaign47';
import type {Campaign47Plan} from '../content/campaign47';
import {validExpansion} from '../content/campaignExpansion';
import type {CampaignExpansion} from '../content/campaignExpansion';
import {advanceLeague,joinLeague,leagueEnabled,leagueRows,recordLeagueWin,validateLeague} from '../meta/league';
import type {LeagueState} from '../meta/league';
import {settleLeagueExamples} from '../meta/leagueScoring';
import { bucketTurn, challengeUnlockWins, isFreeTrack } from '../content/rotation';
import type { ContentVersion } from '../content/rotation';
import { createAdState, validateAdState } from '../platform/adState';
import type { AdState } from '../platform/adState';
import { config, getPuzzle, routes, campaignPuzzle, dailyVersion, freeAssignmentVersion, freeTrackPuzzle } from '../content/catalog';
import {generatedDailyStart,generatedDailyVersion,registerDailyRecipe} from '../content/generatedDailyRecord';
import { createAttempt } from '../core/engine';
import { assertInventory, isSolved } from '../core/types';
import type { Attempt } from '../core/types';
import type { MetaState } from '../meta/types';
import { createMeta, refreshDay, settleDailyAndQuests, upgradeSave, validateMeta } from '../meta/progress';
import { activeTrackGoal, settleTrackGoal, validTrackGoalReceipt } from '../meta/trackGoals';
import type { TrackGoalReceipt } from '../meta/trackGoals';
import { dailyResultRetentionStart, generatedDailyFallback, isCalendarDay, profileDay } from '../meta/calendar';
import { createCareer, settleAchievements, settleStage, upgradeCareer, validateCareer } from '../meta/career';
import type { Career } from '../meta/career';
import type { WorkshopReceipt } from '../meta/workshopProgress';
import { endlessEnabled } from '../content/modeAvailability';
import { closeFreeAssignment, validateFreeIssuance } from '../content/freeIssuance';

export interface Settings { theme: 'light' | 'dark'; sound: boolean; vibration: boolean; reducedMotion: boolean; language: 'ru' | 'en'; timerVisible: boolean; avatarIndex?: number }
export interface Completion {
  id: string; attemptId: string; puzzleId: string; first: boolean; coins: number; xp: number;
  rankUps: number; fragments: number; cardCoins: number; elapsedPlaying: number;
  baseCoins?: number; rankCoins?: number; dailyCoins?: number; taskCoins?: number; setCoins?: number; unlockedModes?: string[];
  collectionFragments?:number; rankLevel?:number;
  stageScore?:number; runScore?:number; stageKey?:string; badges?:string[];
  relaxGoalProgress?: number;
  campaignFinished?: boolean;
  dailyTrophyMonth?: string;
  dailyStreakCount?: number;
  trackGoal?: TrackGoalReceipt;
  workshop?: WorkshopReceipt;
  interstitialRequested?: true;
  discoveryOffers?:DiscoveryKey[];
  league?: {weekId:string;points:number;fromPoints?:number;toPoints?:number;fromPlace?:number;toPlace?:number;autoJoined?:true;gap?:number;observedPlace?:number;equations?:number;dailyBonus?:number};
}
export type HelpOutcome = 'applied' | 'no_step' | 'stale_snapshot' | 'busy' | 'already_solved' | 'insufficient_resource' | 'invalid_proof';
export interface HelpReceipt { outcome: HelpOutcome; kind: 'explain' | 'reveal'; costCoins: number; costCredits: number }
export interface Save {
  schemaVersion: 4; revision: number; contentVersion: ContentVersion; balanceVersion: string;
  campaignPlan?: Campaign47Plan;
  campaignExpansion?: CampaignExpansion;
  profile: { id: string; createdAt: string; timeZone: string; coins: number; hintCredits: number;
    rank: number; xp: number; solvedIds: string[]; campaignCursor: number; fragments: number; paidCardIds: string[] };
  settings: Settings; attempt: Attempt; result: Completion | null; helpReceipts: Record<string,HelpReceipt>;
  meta: MetaState;
  career:Career;
  ads:AdState;
  league?:LeagueState;
  leagueQuarantine?:{version:1;raw:unknown};
  leagueReceiptQuarantine?:Record<string,unknown>;
}
export function createSave(id: string, now: string, timeZone: string, attemptId: string, contentVersion: ContentVersion = 'content-v2'): Save {
  const career=createCareer(now);career.modes.campaign.starts=1;
  return {schemaVersion:4,revision:0,contentVersion,balanceVersion:config.configVersion,meta:createMeta(now,timeZone),career,ads:createAdState(),
    profile:{id,createdAt:now,timeZone,coins:config.initialCoins,hintCredits:config.initialHintCredits,rank:1,xp:0,solvedIds:[],campaignCursor:0,fragments:0,paidCardIds:[]},
    settings:{theme:'light',sound:true,vibration:true,reducedMotion:false,language:'ru',timerVisible:false},
    attempt:createAttempt(campaignPuzzle(0, contentVersion),attemptId),result:null,helpReceipts:{}};
}
export const rankThreshold = (rank: number): number => Math.min(config.rank.baseXp+config.rank.stepXp*(rank-1),config.rank.maxXpPerRank);

export function campaignResultStatus(save:Save): 'finish'|'complete'|'replay'|null {
  const {attempt,result}=save;
  if (attempt.mode!=='campaign' || !result) return null;
  const campaign=campaignRoute(save);
  if (save.profile.campaignCursor!==campaign.length) return null;
  if (result.campaignFinished===true) return 'finish';
  if (result.campaignFinished===undefined && result.puzzleId===campaign.at(-1)) return result.first?'finish':'complete';
  return 'replay';
}
const modeUnlockThresholds: ReadonlyArray<readonly [string, number]> = [
  ['free', config.unlockProposal.freePlayAfterNewWins],
  ['daily', config.unlockProposal.dailyAfterNewWins],
  ['challenge', challengeUnlockWins],
  ['endless', config.unlockProposal.endlessAfterNewWins],
];

export function settleCompletion(save: Save, now=new Date().toISOString()): Save {
  const observedWeek=product.candidate&&save.attempt.status==='won'&&save.result?.attemptId!==save.attempt.id?save.league?.active:undefined;
  const observedPlace=observedWeek&&save.league?leagueRows(observedWeek,save.league.lastSeenAt).find(row=>row.id==='self')?.place:undefined;
  if(leagueEnabled&&save.league){save=structuredClone(save);advanceLeague(save.league!,now);}
  if (save.attempt.status !== 'won' || save.result?.attemptId === save.attempt.id) return save;
  const next=structuredClone(save);refreshDay(next,now);const p=getPuzzle(next.attempt.puzzleId), profile=next.profile;
  const previousWins=profile.solvedIds.length;
  const first=!profile.solvedIds.includes(p.puzzleId), reward=first ? config.difficultyRewards[p.difficulty] : {coins:0,xp:0};
  const previousFragments=profile.fragments; let coins=reward.coins, rankUps=0, cardCoins=0;
  if (first) {
    profile.solvedIds.push(p.puzzleId); profile.xp+=reward.xp;
    while (profile.xp >= rankThreshold(profile.rank)) { profile.xp-=rankThreshold(profile.rank); profile.rank++; rankUps++; coins+=config.rank.rewardCoins; }
    profile.fragments=Math.max(profile.fragments,config.collection.fragmentWinThresholds.filter(t => t <= profile.solvedIds.length).length);
    for (let i=0;i<Math.floor(profile.fragments/config.collection.fragmentsPerCard);i++) {
      const id=config.cards[i]!.id;
      if (!profile.paidCardIds.includes(id)) { profile.paidCardIds.push(id); cardCoins+=config.collection.cardRewardCoins; }
    }
  }
  coins+=cardCoins; profile.coins+=coins;
  const campaign = campaignRoute(next);
  const previousCursor = profile.campaignCursor;
  if (next.attempt.mode === 'campaign' && campaign[previousCursor] === p.puzzleId) profile.campaignCursor++;
  const track = next.attempt.freeTrack;
  const activeGoal = track ? activeTrackGoal(next,track) : null;
  if (track) {
    const progress = next.meta.freeProgress ??= {relax: 0, challenge: 0};
    if (next.attempt.freeIndex === progress[track]) {
      closeFreeAssignment(next.meta,track,progress[track]);
      progress[track]++;
    }
  }
  next.result={id:`win:${next.attempt.id}`,attemptId:next.attempt.id,puzzleId:p.puzzleId,first,coins,xp:reward.xp,rankUps,fragments:profile.fragments-previousFragments,cardCoins,elapsedPlaying:next.attempt.elapsedPlaying,baseCoins:reward.coins,rankCoins:rankUps*config.rank.rewardCoins,
    collectionFragments:profile.fragments,rankLevel:profile.rank,workshop:{from:previousWins,to:profile.solvedIds.length},unlockedModes:modeUnlockThresholds
      .filter(([mode, threshold]) => (endlessEnabled || mode !== 'endless') && previousWins < threshold && profile.solvedIds.length >= threshold)
      .map(([mode]) => mode)};
  if (next.attempt.mode==='campaign' && profile.campaignCursor===campaign.length) {
    next.result.campaignFinished=previousCursor<campaign.length;
  }
  const dailyWasComplete=Boolean(next.attempt.dayKey&&next.meta.completedDates.includes(next.attempt.dayKey));
  settleDailyAndQuests(next,next.result,now);
  settleTrackGoal(next,next.result,activeGoal);
  next.career.modes[next.attempt.mode].completions++;
  if(next.attempt.mode==='endless'){next.result.stageScore=settleStage(next);next.result.runScore=next.career.run!.score;next.result.stageKey=`${next.attempt.runId}:${next.attempt.stageId}`;}
  next.result.badges=settleAchievements(next,now,next.result.id);
  let autoJoined=false;
  if(product.candidate&&leagueEnabled&&!next.league?.active&&!next.leagueQuarantine
    &&next.attempt.mode!=='endless'&&profile.solvedIds.length>=6&&Date.parse(now)>=Date.parse(profile.createdAt)
    &&profileDay(now,profile.timeZone)>=next.meta.effectiveDay){
    const league=joinLeague(next.league,profile.id,profile.timeZone,now);
    if(league){next.league=league;autoJoined=true;}
  }
  if(next.league?.active?.policy.version==='league-lab-4')settleLeagueExamples(next,now,dailyWasComplete,autoJoined);
  else if(leagueEnabled&&next.league?.active){
    const weekId=next.league.active.id;
    const before=leagueRows(next.league.active,Date.parse(now)).find(row=>row.id==='self')!;
    const points=recordLeagueWin(next.league,{profileId:profile.id,weekId,receiptId:next.result.id,puzzleId:p.puzzleId,
      mode:next.attempt.mode,difficulty:p.difficulty,assisted:next.attempt.assisted,at:Date.parse(now)},now);
    if(points||next.league.active.contributions[p.puzzleId]){
      const rows=leagueRows(next.league.active,Date.parse(now)),after=rows.find(row=>row.id==='self')!;
      const higher=rows.find(row=>row.place===after.place-1);
      next.result.league=points?{weekId,points,fromPoints:before.points,toPoints:after.points,fromPlace:before.place,toPlace:after.place,
        ...(autoJoined?{autoJoined:true as const}:{}),
        ...(product.candidate&&higher?{gap:Math.max(1,higher.points-after.points)}:{}),
        ...(product.candidate&&observedWeek?.id===weekId&&observedPlace!==undefined&&observedPlace<before.place?{observedPlace}:{})
      }:{weekId,points};
    }
  }
  if(next.meta.leagueSeenEquations)delete next.meta.leagueSeenEquations[p.puzzleId];
  if(product.candidate&&next.attempt.mode!=='endless'){
    const offers=discoveryKeys.filter(key=>discoveryAvailable(next,key)&&!next.meta.discovery?.seen.includes(key));
    if(offers.length)next.result.discoveryOffers=offers;
  }
  return next;
}

/** Strict root validation. Unknown future schemas/versions never reset the user's profile. */
export function decodeSave(input: unknown): Save {
  const fail=():never => { throw Error('Unsupported or corrupt Crossmath save'); };
  if (!input || typeof input !== 'object') return fail();
  const upgraded=upgradeCareer(upgradeSave(input));
  const isSchema3=(upgraded as {schemaVersion?:number})?.schemaVersion===3;
  const s=(isSchema3?structuredClone(upgraded):upgraded) as Save;
  if(isSchema3 && s.settings){
    s.schemaVersion=4;
    s.settings.timerVisible=false;
    s.ads=createAdState();
  }
  const nonnegative=(n:unknown):n is number => Number.isSafeInteger(n) && Number(n)>=0;
  if (s.schemaVersion !== 4 || !nonnegative(s.revision) || !['content-v1', 'content-v2'].includes(s.contentVersion) || s.balanceVersion !== config.configVersion) return fail();
  if (!s.profile || !s.settings || !s.attempt || !s.helpReceipts || typeof s.helpReceipts !== 'object' || Array.isArray(s.helpReceipts)) return fail();
  const p=s.profile,a=s.attempt;
  if (typeof p.id !== 'string' || !p.id || typeof p.createdAt !== 'string' || !Number.isFinite(Date.parse(p.createdAt)) || typeof p.timeZone !== 'string') return fail();
  try { new Intl.DateTimeFormat('en',{timeZone:p.timeZone}); } catch { return fail(); }
  if (![p.coins,p.hintCredits,p.xp,p.rank,p.campaignCursor,p.fragments].every(nonnegative) || p.rank<1 || p.xp>=rankThreshold(p.rank) || p.fragments>48) return fail();
  if (!Array.isArray(p.solvedIds) || new Set(p.solvedIds).size!==p.solvedIds.length || !Array.isArray(p.paidCardIds) || new Set(p.paidCardIds).size!==p.paidCardIds.length || p.paidCardIds.some(id=>!config.cards.some(c=>c.id===id))) return fail();
  if(!s.meta?.assignments||typeof s.meta.assignments!=='object'||Array.isArray(s.meta.assignments))return fail();
  for(const [day,assignment] of Object.entries(s.meta.assignments)){
    if(!isCalendarDay(day)||!assignment||typeof assignment.puzzleId!=='string')return fail();
    if(assignment.calendarVersion===generatedDailyVersion){
      if(day<generatedDailyStart)return fail();
      if(assignment.recipe!==undefined)registerDailyRecipe(day,assignment);
      else if(assignment.puzzleId!==generatedDailyFallback(day))return fail();
    }else{
      if(assignment.recipe!==undefined||![routes.version,'calendar-v2','calendar-v3'].includes(assignment.calendarVersion))return fail();
      const puzzle=getPuzzle(assignment.puzzleId);
      if(assignment.calendarVersion!==routes.version?puzzle.bucket!=='daily'||puzzle.contentVersion===5:puzzle.contentVersion!==1)return fail();
    }
  }
  const generatedIds=new Set(Object.values(s.meta.assignments).filter(a=>a.recipe!==undefined).map(a=>a.puzzleId));
  try { for (const id of p.solvedIds) if(getPuzzle(id).contentVersion===5&&!generatedIds.has(id))return fail(); } catch { return fail(); }
  if (!['light','dark'].includes(s.settings.theme) || !['ru','en'].includes(s.settings.language) || !['sound','vibration','reducedMotion','timerVisible'].every(k=>typeof s.settings[k as keyof Settings]==='boolean')) return fail();
  // Cosmetics alone may fall back; never discard a valid game or earned receipt.
  if(s.settings.avatarIndex!==undefined && (!Number.isInteger(s.settings.avatarIndex)||s.settings.avatarIndex<0||s.settings.avatarIndex>15))delete s.settings.avatarIndex;
  validateMeta(s);
  if(s.meta.leagueSeenEquations!==undefined){
    const journal=s.meta.leagueSeenEquations;
    if(!journal||typeof journal!=='object'||Array.isArray(journal))return fail();
    for(const [id,indexes] of Object.entries(journal)){
      if(!id||!Array.isArray(indexes)||!indexes.length||indexes.some((index,at)=>!nonnegative(index)||(at>0&&index<=indexes[at-1]!)))return fail();
    }
  }
  validateRace(s);
  if(!validateCampaignPlan(s)||!validExpansion(s,previousCampaignRoute(s))||p.campaignCursor>campaignRoute(s).length)return fail();
  if(s.meta.freeProgress && ![s.meta.freeProgress.relax,s.meta.freeProgress.challenge].every(nonnegative)) return fail();
  validateFreeIssuance(s.meta);
  if(!validateTierJournal(s.meta))return fail();
  validateCareer(s);
  validateAdState(s);
  if(s.leagueQuarantine!==undefined&&(!s.leagueQuarantine||s.leagueQuarantine.version!==1||!('raw' in s.leagueQuarantine)||s.league!==undefined))fail();
  if(s.league!==undefined){
    try{
      validateLeague(s.league,s.profile);
      const week=s.league.active;
      if(week){
        for(const [id,c] of Object.entries(week.contributions))if(!s.profile.solvedIds.includes(id)||getPuzzle(id).difficulty!==c.difficulty)throw Error('Unmatched league contribution');
        for(const [id,count] of Object.entries(week.equationPoints??{}))if(count>getPuzzle(id).equations.length)throw Error('Invalid League equation total');
        for(const day of Object.keys(week.dailyPoints??{}))if(!s.meta.completedDates.includes(day))throw Error('Unmatched League Daily bonus');
      }
    }
    catch{ s.leagueQuarantine={version:1,raw:structuredClone(s.league)};delete s.league; }
  }
  if(s.leagueReceiptQuarantine!==undefined&&(!s.leagueReceiptQuarantine||typeof s.leagueReceiptQuarantine!=='object'||Array.isArray(s.leagueReceiptQuarantine))){s.leagueReceiptQuarantine={legacy:structuredClone(s.leagueReceiptQuarantine)};}
  const isolateLeagueReceipt=(result:Completion,location:string):void=>{
    if(result.league===undefined)return;
    const value=result.league as unknown;
    let valid=false;
    if(value&&typeof value==='object'&&!Array.isArray(value)){
      const r=value as NonNullable<Completion['league']>,match=typeof r.weekId==='string'&&r.weekId.match(/^(.*):(\d{4}-\d{2}-\d{2}):league-lab-[1234]$/);
      const expected={easy:1,standard:2,hard:3,expert:4}[getPuzzle(result.puzzleId).difficulty];
      const perEquation=Boolean(match&&r.weekId.endsWith(':league-lab-4'));
      valid=!!match&&match[1]===p.id&&nonnegative(r.points)&&(perEquation
        ? nonnegative(r.equations)&&r.equations!<=getPuzzle(result.puzzleId).equations.length&&(r.dailyBonus===0||r.dailyBonus===7)&&r.points===r.equations!+r.dailyBonus
        : (r.points===0||r.points===expected)&&r.equations===undefined&&r.dailyBonus===undefined);
      const fields=[r.fromPoints,r.toPoints,r.fromPlace,r.toPlace];
      if(fields.some(v=>v!==undefined))valid=valid&&fields.every(nonnegative)&&(r.toPoints! - r.fromPoints!)===r.points&&r.fromPlace!>=1&&r.fromPlace!<=10&&r.toPlace!>=1&&r.toPlace!<=r.fromPlace!;
      valid=valid&&(r.autoJoined===undefined||r.autoJoined===true&&r.points>0)
        &&(r.gap===undefined||nonnegative(r.gap)&&r.gap>0&&r.toPlace!==undefined&&r.toPlace>1)
        &&(r.observedPlace===undefined||nonnegative(r.observedPlace)&&r.observedPlace>0&&r.fromPlace!==undefined&&r.observedPlace<r.fromPlace);
      const active=s.league?.active;
      if(active&&active.id===r.weekId){
        if(perEquation)valid=valid&&r.equations!<=(active.equationPoints?.[result.puzzleId]??0)&&(!r.dailyBonus||Object.values(active.dailyPoints??{}).includes(result.id));
        else {const c=active.contributions[result.puzzleId];valid=valid&&!!c&&(r.points===0||c.receiptId===result.id&&c.points===r.points);}
      }
      else valid=valid&&(!!s.leagueQuarantine||!!s.league?.history.some(week=>week.id===r.weekId));
      if(location==='endless'||r.dailyBonus&&!/^(daily|archive):/.test(location))valid=false;
    }
    if(!valid){(s.leagueReceiptQuarantine??={})[`${location}:${result.id}`]={location,resultId:result.id,raw:structuredClone(value)};delete result.league;}
  };
  const validateReceipt=(result:Completion,location:string):void=>{
    if (![result.coins,result.xp,result.rankUps,result.fragments,result.cardCoins].every(nonnegative) || typeof result.first!=='boolean' || !Number.isFinite(result.elapsedPlaying) || result.elapsedPlaying<0) fail();
    isolateLeagueReceipt(result,location);
    if(result.discoveryOffers!==undefined&&(!Array.isArray(result.discoveryOffers)||result.discoveryOffers.length>discoveryKeys.length
      ||new Set(result.discoveryOffers).size!==result.discoveryOffers.length||result.discoveryOffers.some(key=>!discoveryKeys.includes(key))))fail();
    if (result.interstitialRequested !== undefined && result.interstitialRequested !== true) fail();
    if (result.dailyStreakCount!==undefined&&(!nonnegative(result.dailyStreakCount)||result.dailyStreakCount===0))fail();
    if (result.workshop !== undefined) {
      const {workshop, collectionFragments: total, fragments} = result;
      if (!workshop || !nonnegative(workshop.from) || !nonnegative(workshop.to) ||
        workshop.from > workshop.to || workshop.to > p.solvedIds.length || !nonnegative(total) ||
        total > config.collection.fragmentWinThresholds.length || fragments > total) fail();
    }
    if (result.badges&&(!Array.isArray(result.badges)||result.badges.some(id=>!config.achievements.some(b=>b.id===id)))) fail();
  };
  const validateDailyTrophyReceipt=(result:Completion,day:string):void=>{
    if (result.dailyTrophyMonth !== undefined && (day.slice(0,7) !== result.dailyTrophyMonth ||
      !s.meta.monthlyTrophies?.[result.dailyTrophyMonth]?.earnedAt || result.dailyCoins !== config.dailyBonusCoins)) fail();
  };
  const validateAttempt=(a:Attempt,result:Completion|null,slot:string):void=>{
  const puzzle=getPuzzle(a.puzzleId);
  if (a.freeTrack !== undefined) {
    if (a.mode !== 'free' || !isFreeTrack(a.freeTrack)) return fail();
    const cursor = s.meta.freeProgress?.[a.freeTrack] ?? 0;
    if (!nonnegative(a.freeIndex) || a.freeIndex < cursor-1 || a.freeIndex > cursor-Number(a.status === 'won')) return fail();
    const matchesAssignment = a.freeAssignmentVersion === undefined
      ? freeTrackPuzzle(a.freeTrack, a.freeIndex).puzzleId === a.puzzleId
      : a.freeAssignmentVersion === freeAssignmentVersion && puzzle.bucket === bucketTurn(a.freeTrack, a.freeIndex).bucket;
    if (!matchesAssignment) return fail();
  } else if (a.freeIndex !== undefined || a.freeAssignmentVersion !== undefined || a.mode === 'free' && puzzle.contentVersion === 2&&a.freeTierPolicy===undefined) return fail();
  if(!validateTierAttempt(s.meta,a))return fail();
  if(a.mode==='endless'?typeof a.runId!=='string'||!nonnegative(a.stageId):a.runId!==undefined||a.stageId!==undefined)fail();
  if(slot!==(a.mode==='daily'?`daily:${a.dayKey}`:a.mode)||a.mode==='daily'&&(!isCalendarDay(a.dayKey)||s.meta.assignments[a.dayKey]?.puzzleId!==a.puzzleId)||a.mode!=='daily'&&a.dayKey!==undefined)fail();
  if(a.leagueDailyPromise!==undefined&&(a.leagueDailyPromise!==true||a.mode!=='daily'||a.dayKey!>s.meta.effectiveDay))return fail();
  if (typeof a.id !== 'string' || !a.id || a.contentVersion!==puzzle.contentVersion || a.rulesetVersion!==puzzle.rulesetVersion || !['campaign','free','daily','endless'].includes(a.mode) || !['playing','won','out-of-lives'].includes(a.status)) return fail();
  if (![a.boardRevision,a.hintsUsed,a.lives].every(nonnegative) || a.lives>3 || !Number.isFinite(a.elapsedPlaying) || a.elapsedPlaying<0 || typeof a.assisted!=='boolean' || typeof a.userPaused!=='boolean' || !(a.lastRejectedSignature===null || typeof a.lastRejectedSignature==='string')) return fail();
  if (!Array.isArray(a.history) || !Array.isArray(a.commandIds) || a.commandIds.some(id=>typeof id!=='string') || new Set(a.commandIds).size!==a.commandIds.length) return fail();
  assertInventory(puzzle,a); for (const layout of a.history) assertInventory(puzzle,layout);
  if (a.status==='won' && (!isSolved(puzzle,a) || !result || result.attemptId!==a.id || result.puzzleId!==a.puzzleId || result.id!==`win:${a.id}` || !p.solvedIds.includes(a.puzzleId))) return fail();
  if (a.status!=='won' && result!==null) return fail();
  if (result) validateReceipt(result,slot);
  if(result?.campaignFinished!==undefined){
    const route=campaignRoute(s),previous=previousCampaignRoute(s);
    const currentEnd=p.campaignCursor===route.length&&(!result.campaignFinished||route.at(-1)===a.puzzleId);
    // A completed legacy campaign can retain its result while the expanded route continues.
    const previousEnd=s.campaignExpansion?.frozenPrefix===previous.length&&p.campaignCursor>=previous.length
      &&(result.campaignFinished?previous.at(-1)===a.puzzleId:previous.includes(a.puzzleId));
    if(typeof result.campaignFinished!=='boolean'||a.mode!=='campaign'||!currentEnd&&!previousEnd)fail();
  }
  if (result?.dailyTrophyMonth !== undefined) {
    if (a.mode !== 'daily' || !a.dayKey) return fail();
    validateDailyTrophyReceipt(result,a.dayKey);
  }
  if (result?.relaxGoalProgress !== undefined && (a.mode !== 'free' || a.freeTrack !== 'relax' ||
    !nonnegative(result.relaxGoalProgress) || result.relaxGoalProgress > (s.meta.relaxGoalIds?.length ?? 0))) fail();
  if (result?.trackGoal !== undefined && (result.relaxGoalProgress !== undefined || !validTrackGoalReceipt(s,a,result.trackGoal))) fail();
  };
  validateAttempt(a,s.result,s.meta.activeSlot);
  const attempts=new Set([a.id]);
  for(const [key,slot] of Object.entries(s.meta.inactive)){if(!slot||attempts.has(slot.attempt?.id))return fail();attempts.add(slot.attempt.id);validateAttempt(slot.attempt,slot.result,key);}
  const archive=s.meta.archivedDailyResults;
  if (archive !== undefined) {
    if (!archive || typeof archive!=='object' || Array.isArray(archive)) return fail();
    const first=dailyResultRetentionStart(s.meta.effectiveDay);
    const completed=new Set(s.meta.completedDates);
    const solved=new Set(p.solvedIds);
    for (const [day,receipt] of Object.entries(archive)) {
      const slot=`daily:${day}`;
      if (!receipt || day>=first || !completed.has(day) || s.meta.assignments[day]?.puzzleId!==receipt.puzzleId || !solved.has(receipt.puzzleId) ||
        slot===s.meta.activeSlot || Object.hasOwn(s.meta.inactive,slot) || typeof receipt.attemptId!=='string' || !receipt.attemptId ||
        attempts.has(receipt.attemptId) || receipt.id!==`win:${receipt.attemptId}` || receipt.campaignFinished!==undefined ||
        receipt.relaxGoalProgress!==undefined || receipt.trackGoal!==undefined) return fail();
      attempts.add(receipt.attemptId);
      validateReceipt(receipt,`archive:${day}`);
      validateDailyTrophyReceipt(receipt,day);
    }
  }
  for (const receipt of Object.values(s.helpReceipts)) if (!receipt || !['applied','no_step','stale_snapshot','busy','already_solved','insufficient_resource','invalid_proof'].includes(receipt.outcome) || !['explain','reveal'].includes(receipt.kind) || !nonnegative(receipt.costCoins) || !nonnegative(receipt.costCredits)) return fail();
  return structuredClone(s);
}
