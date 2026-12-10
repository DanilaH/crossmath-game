import {applyRaceProgress,forfeitRace,raceAfterCompletion,raceFrame,raceInvitation,startRace} from '../meta/starRace';
import {raceTarget} from '../meta/starRaceClock';
import type {RaceGain,RaceMatch,RaceSource} from '../meta/starRace';
import {matchesLeagueResult} from '../meta/leagueOrigin';
import {recentPlaySeconds,recordReviewSession,reviewEligible,reviewMayPrepare} from '../platform/reviewPolicy';
import type {DailyReminderChoice} from '../meta/dailyEngagement';
import {canOfferLeagueReminder} from '../meta/notifications';
import type {LeagueResultReturn} from '../meta/leagueOrigin';
import {discoveryAvailable} from '../meta/discovery';
import type {DiscoveryKey} from '../meta/discovery';
import type {Attempt} from '../core/types';
import {freeTierOffer,issueFreeTier,tierFreePolicy} from '../content/freeTiers';
import {product} from '../product/releaseProfile';
import {buildCampaignPlan,campaignRoute,plannedPuzzle,previousCampaignRoute} from '../content/campaign47';
import {buildCampaignExpansion} from '../content/campaignExpansion';
import { disabledMeasurements } from '../analytics/events';
import type { Measurements, MeasurementCause, EntrySource } from '../analytics/events';
import {joinLeague,leagueEnabled,leagueUpdateDue} from '../meta/league';
import {applyLeagueExamples,dailyLeagueOffer} from '../meta/leagueScoring';
import { challengeUnlockWins } from '../content/rotation';
import type { FreeTrack } from '../content/rotation';
import { beginInterstitial, canRequestReward, createRewardRequest, settleInterstitial, settleReward } from '../platform/adState';
import type { RewardEvent, RewardKind, RewardRequest } from '../platform/adState';
import type { InterstitialRequestOutcome } from '@danilah/mini-games-kit/platform';
import { config, dailyVersion, freeAssignmentVersion, getPuzzle, routes } from '../content/catalog';
import { applyCommand, applyHelpLayout, createAttempt } from '../core/engine';
import { prepareExplanation, verifyExplanation } from '../help/logic';
import type { ExplainPreparation } from '../help/logic';
import { materializeHelp, reveal } from '../help/reveal';
import { settleCompletion } from './model';
import type { HelpOutcome, HelpReceipt, Save, Settings } from './model';
import type { BoardAction, Command } from '../core/types';
import type { HintPlan } from '../help/logic';
import type { Transition } from '../core/engine';
import type { SaveRepository } from './saveRepository';
import { refreshDay } from '../meta/progress';
import { availableOffers, contribution, freeTrackOffer, mastered, refreshQuests } from '../meta/missions';
import { finishRun, recordTime, recordVersion } from '../meta/career';
import type { EndlessRun } from '../meta/career';
import { calendarPuzzle, canResumeDaily, dateAvailable, generatedDailyFallback, profileDay, usesGeneratedDaily } from '../meta/calendar';
import {prepareGeneratedDaily} from '../content/prepareGeneratedDaily';
import type {DailyAssignment} from '../content/generatedDailyRecord';
import type { Difficulty } from '../core/types';
import type { MetaScreen, NewGameChoice, Offer, SavedSlot } from '../meta/types';
import { endlessEnabled } from '../content/modeAvailability';
import { buildIssuancePolicy, pilotIssuancePolicy, pinFreeAssignment, preserveFreeAssignment, resolveFreeAssignment } from '../content/freeIssuance';
import type { FreeAssignment } from '../content/freeIssuance';

export function storedSlot(save:Save,key:string):SavedSlot|undefined{return save.meta.activeSlot===key?{attempt:save.attempt,result:save.result}:save.meta.inactive[key];}
export function campaignContinuation(save: Save): string | undefined {
  const saved = storedSlot(save, 'campaign');
  return saved?.attempt.status === 'playing' ? saved.attempt.puzzleId
    : campaignRoute(save)[save.profile.campaignCursor] ?? saved?.attempt.puzzleId;
}
export function meaningfulAttempt(attempt:Attempt):boolean {
  return attempt.status==='playing'&&(Object.keys(attempt.placements).length>0||attempt.history.length>0||attempt.hintsUsed>0);
}
function modeRequiresConfirmation(attempt:Attempt,offer:Offer,restart:boolean):boolean {
  return offer.freeTier===undefined&&!restart||meaningfulAttempt(attempt);
}
export function dailyDayAvailable(save: Save, day: string): boolean {
  return canResumeDaily(storedSlot(save,'daily:'+day)?.attempt)
    || Boolean(save.meta.archivedDailyResults?.[day])
    || dateAvailable(save.meta.effectiveDay,day);
}

export function selectedDailyDay(save:Save):string {
  const day=save.meta.calendarSelectedDay ?? save.attempt.dayKey;
  return day && dailyDayAvailable(save,day) ? day : save.meta.effectiveDay;
}
export type OpenOutcome='opened'|'confirm_replace'|'unavailable';

export function hintPayment({coins, hintCredits}: Save['profile']) {
  const costCredits = hintCredits > 0 ? 1 : 0;
  const costCoins = costCredits ? 0 : config.hintCostCoins;
  return { costCredits, costCoins, missingCoins: Math.max(0, costCoins - coins) };
}

export class GameSession {
  private busy=false;
  private readonly dailyJobs=new Map<string,Promise<DailyAssignment>>();

  private prepareDaily(day:string):Promise<DailyAssignment>{
    let task=this.dailyJobs.get(day);
    if(!task){
      task=prepareGeneratedDaily(day,generatedDailyFallback(day)).finally(()=>this.dailyJobs.delete(day));
      this.dailyJobs.set(day,task);
    }
    return task;
  }

  private prepareToday(save:Save,now:string):Promise<void>|undefined{
    if(!product.candidate)return;
    const observed=profileDay(now,save.profile.timeZone);
    const day=observed>save.meta.effectiveDay?observed:save.meta.effectiveDay;
    const pendingWin=save.attempt.status==='won'&&!save.profile.solvedIds.includes(save.attempt.puzzleId);
    if(!usesGeneratedDaily(day)||save.meta.assignments[day]||
      save.profile.solvedIds.length+Number(pendingWin)<config.unlockProposal.dailyAfterNewWins)return;
    return this.prepareDaily(day).then(assignment=>{save.meta.assignments[day]=assignment;});
  }
  private leagueMedalRevealId:string|undefined;
  takeLeagueMedalReveal():string|undefined{const id=this.leagueMedalRevealId;this.leagueMedalRevealId=undefined;return id;}
  private readonly writeWaiters = new Set<() => void>();

  get writing():boolean { return this.busy; }

  private finishWrite():void {
    this.busy=false;
    for(const resume of this.writeWaiters)resume();
    this.writeWaiters.clear();
  }

  async waitForWrite():Promise<void> {
    while(this.busy)await new Promise<void>(resolve=>this.writeWaiters.add(resolve));
  }

  private async receiveAdWrite(stillActive:()=>boolean, write:()=>Promise<void>):Promise<void> {
    while(this.busy)await this.waitForWrite();
    if(!stillActive())throw Error('Ad adapter disposed');
    this.busy=true;
    try{await write();}finally{this.finishWrite();}
  }

  async beginReward(kind:RewardKind,elapsed=0):Promise<RewardRequest|null> {
    if(this.busy)return null;
    this.busy=true;
    try{
      const next=structuredClone(this.state);
      refreshDay(next,this.now());
      if(!canRequestReward(next,kind))return null;
      const request=createRewardRequest(next,this.id(),kind);
      await this.persist(next,elapsed);
      return request;
    }finally{this.finishWrite();}
  }

  async acceptReward(event:RewardEvent,stillActive:()=>boolean):Promise<'applied'|'already-applied'> {
    let outcome:'applied'|'already-applied'='already-applied';
    await this.receiveAdWrite(stillActive,async()=>{
      const entry=this.state.ads.requests[event.id];
      if(!entry||event.profileId!==this.state.profile.id||!['earned','cancelled','failed'].includes(event.outcome)){
        throw Error('Unmatched ad receipt');
      }
      // A truthful earned callback may arrive after close/failure. Never undo a grant,
      // but allow earned to supersede a no-reward terminal callback once.
      if(entry.settlement==='earned'||entry.settlement==='expired'||entry.settlement&&event.outcome!=='earned')return;
      const next=structuredClone(this.state);
      refreshDay(next,this.now());
      const targetId=entry.request.target?.attemptId;
      const target=(s:Save)=>[s.attempt,...Object.values(s.meta.inactive).map(slot=>slot.attempt)].find(a=>a.id===targetId);
      const livesBefore=target(this.state)?.lives??0;
      settleReward(next,event);
      await this.persist(next,0,{type:'reward',id:event.id,coins:next.profile.coins-this.state.profile.coins,credits:next.profile.hintCredits-this.state.profile.hintCredits,lives:(target(next)?.lives??0)-livesBefore});
      outcome='applied';
    });
    return outcome;
  }

  async beginInterstitial(resultId:string, stillActive:()=>boolean):Promise<boolean> {
    let reserved=false;
    await this.receiveAdWrite(stillActive,async()=>{
      const next=structuredClone(this.state);
      // The provider does not durably confirm when the fullscreen creative became visible.
      if(next.meta.starRace?.active){
        this.measurements.emit(this.state,'race_anomaly',resultId,{reason:'forced-ad-skipped'},'system',null);
        return;
      }
      if(!beginInterstitial(next,resultId))return;
      await this.persist(next,0);
      reserved=true;
    });
    return reserved;
  }

  recordInterstitial(resultId:string,outcome:InterstitialRequestOutcome,stillActive:()=>boolean):Promise<void> {
    return this.receiveAdWrite(stillActive,async()=>{
      const next=structuredClone(this.state);
      if(settleInterstitial(next,resultId,outcome))await this.persist(next,0);
    });
  }
  constructor(public state: Save, private readonly repository: SaveRepository, private readonly id:()=>string,private readonly now:()=>string=()=>new Date().toISOString(),public measurements:Measurements=disabledMeasurements) {}
  reviewProcess:string|undefined;
  lastLeagueGain=0;
  private raceClock:{wall:number;monotonic:number}|undefined;
  lastRaceGain:RaceGain={stars:0,equations:[]};
  readonly raceSession=globalThis.crypto.randomUUID();
  private restoredRaceId:string|undefined;

  measureRaceRestore():void {
    if(!this.restoredRaceId||!this.measurements.enabled)return;
    const id=this.restoredRaceId;
    this.restoredRaceId=undefined;
    const state=this.state.meta.starRace;
    this.measurements.emit(this.state,'race_restored',id,{active:state?.entry?.id===id},'system',null);
    if(state?.last?.id===id)this.measurements.raceSettlement(this.state,state.last);
  }

  raceTime():number {
    const running=this.state.meta.starRace?.active;
    const wall=Date.parse(this.now());
    if(!running){this.raceClock=undefined;return wall;}
    const monotonic=performance.now(),previous=this.raceClock;
    const projected=previous?previous.wall+Math.floor(monotonic-previous.monotonic):running.board.at;
    const entry=this.state.meta.starRace!.entry!;
    if(wall+3000<projected)this.measurements.emit(this.state,'race_anomaly',entry.id+':rollback',{reason:'clock-rollback'},'system',null);
    if(wall>projected+120_000 && previous)this.measurements.emit(this.state,'race_anomaly',entry.id+':forward',{reason:'clock-forward'},'system',null);
    const observed=Math.max(wall,running.board.at,projected);
    if(!previous||observed>previous.wall)this.raceClock={wall:observed,monotonic};
    return observed;
  }

  async beginStarRace(match:RaceMatch,source:RaceSource,elapsed=0):Promise<boolean>{
    if(this.busy||!product.candidate)return false;
    this.busy=true;
    try{
      const next=structuredClone(this.state);
      if(!startRace(next,this.raceTime(),source,match))return false;
      next.meta.screen='play';
      await this.persist(next,elapsed);
      return true;
    }finally{this.finishWrite();}
  }

  async updateStarRace(elapsed=0,abandon=false):Promise<boolean>{
    const active=this.state.meta.starRace?.active;
    if(this.busy||!active)return false;
    const at=this.raceTime();
    const frame=raceFrame(this.state,at);
    if(!abandon&&at-active.board.at<25_000&&!frame?.scores.includes(raceTarget))return false;
    this.busy=true;
    try{await this.persist(structuredClone(this.state),elapsed,undefined,abandon);return true;}
    finally{this.finishWrite();}
  }

  async recordRaceInvitation(dismissed=false):Promise<boolean>{
    const invite=this.state.meta.starRace?.invite;
    if(this.busy||!invite||(!dismissed&&!raceInvitation(this.state,this.raceSession))
      ||dismissed&&(invite.session!==this.raceSession||invite.dismissedDay===this.state.meta.effectiveDay))return false;
    this.busy=true;
    try{
      const next=structuredClone(this.state),slot=next.meta.starRace!.invite;
      if(dismissed)slot.dismissedDay=next.meta.effectiveDay;
      else {slot.day=next.meta.effectiveDay;slot.session=this.raceSession;slot.wins=0;}
      await this.persist(next,0);
      return true;
    }finally{this.finishWrite();}
  }
  private reviewAction:{attemptId:string;at:number}|undefined;

  async chooseDailyReminder(choice:DailyReminderChoice):Promise<boolean>{
    if(this.busy||this.state.meta.screen!=='calendar'||this.state.meta.dailyStreak?.since!==this.state.meta.effectiveDay||this.state.meta.dailyReminder!==undefined)return false;
    this.busy=true;
    try{const next=structuredClone(this.state);next.meta.dailyReminder=choice;await this.persist(next,0);return true;}
    finally{this.finishWrite();}
  }

  async chooseLeagueReminder(choice:DailyReminderChoice):Promise<boolean>{
    if(this.busy||this.state.meta.screen!=='league'||!canOfferLeagueReminder(this.state))return false;
    this.busy=true;
    try{const next=structuredClone(this.state);next.meta.leagueReminder=choice;await this.persist(next,0);return true;}
    finally{this.finishWrite();}
  }

  async updateReview(resultId:string,phase:'prepare'|'launch'|'cancel'|'exists',at:number):Promise<boolean> {
    const state=this.state,progress=state.meta.review;
    if(this.busy||!this.reviewProcess||!progress)return false;
    if((phase==='prepare'||phase==='launch')&&(state.result?.id!==resultId||state.meta.screen!=='play'||state.attempt.status!=='won'))return false;
    if(phase==='prepare'&&!reviewMayPrepare(state,at)||phase==='launch'&&!reviewEligible(state,at)
       ||phase==='cancel'&&progress.launches.at(-1)!==at||phase==='exists'&&progress.done)return false;
    this.busy=true;
    try{
      const next=structuredClone(state),review=next.meta.review!;
      if(phase==='prepare')review.prepareAt=at;
      else if(phase==='launch')review.launches.push(at);
      else if(phase==='cancel')review.launches.pop();
      else review.done=true;
      await this.persist(next,0);
      return true;
    }finally{this.finishWrite();}
  }
  async restore(adoptCampaign=false,expandCampaign=false): Promise<void> {
    this.restoredRaceId??=this.state.meta.starRace?.entry?.id;
    if(adoptCampaign&&!this.state.campaignPlan||expandCampaign&&!this.state.campaignExpansion){
      const next=structuredClone(this.state);
      if(adoptCampaign&&!next.campaignPlan)next.campaignPlan=buildCampaignPlan(next);
      if(expandCampaign&&!next.campaignExpansion){
        const expanded=buildCampaignExpansion(next,previousCampaignRoute(next));
        if(expanded)next.campaignExpansion=expanded;
      }
      if(!this.state.campaignPlan&&next.campaignPlan||!this.state.campaignExpansion&&next.campaignExpansion){
        this.busy=true;
        try{await this.persist(next,0);}finally{this.finishWrite();}
        if(endlessEnabled||this.state.meta.activeSlot!=='endless'){this.measureRaceRestore();return;}
      }
    }
    if (endlessEnabled || this.state.meta.activeSlot !== 'endless') {
      const needsDaily=usesGeneratedDaily(this.state.meta.effectiveDay)&&!this.state.meta.assignments[this.state.meta.effectiveDay]
        &&this.state.profile.solvedIds.length>=config.unlockProposal.dailyAfterNewWins;
      if(!adoptCampaign||!this.state.meta.quests||needsDaily||this.hasDayChange()||this.hasLeagueUpdate())await this.refreshDay();
      await this.updateStarRace();
      this.measureRaceRestore();
      return;
    }
    const next = structuredClone(this.state);
    const {meta} = next;
    meta.inactive.endless = {attempt:next.attempt,result:next.result};
    const campaign = meta.inactive.campaign;
    if (campaign) {
      next.attempt = campaign.attempt;
      next.result = campaign.result;
      delete meta.inactive.campaign;
    } else {
      const index = Math.min(next.profile.campaignCursor,campaignRoute(next).length-1);
      next.attempt = createAttempt(plannedPuzzle(next,index),this.id());
      next.result = null;
    }
    meta.activeSlot = 'campaign';
    if (meta.screen === 'play') meta.screen = 'home';
    await this.persist(next,0);
  }

  private get suspendedAttempt(): boolean { return !endlessEnabled && this.state.attempt.mode === 'endless'; }

  private async persist(next: Save, elapsed: number, cause:MeasurementCause={type:'system'},abandonRace=false): Promise<void> {
    next.attempt.elapsedPlaying+=Math.max(0,elapsed);
    recordTime(next,this.state.attempt.mode,elapsed);
    const lastAction=this.reviewAction;
    if(this.reviewProcess&&lastAction?.attemptId===this.state.attempt.id&&this.state.attempt.status==='playing'){
      recordReviewSession(next,this.reviewProcess,recentPlaySeconds(lastAction.at,performance.now(),elapsed));
    }
    const timestamp=this.now(),raceTime=this.raceTime();
    const newDaily=this.prepareToday(next,timestamp);
    if(newDaily)await newDaily;
    const raceEvent=cause.type==='command'
      ? cause.action==='PlaceFromTray'||cause.action==='MoveCell'?'move':cause.action==='Undo'||cause.action==='ReturnToTray'?'undo':undefined
      : cause.type==='help'&&cause.receipt.outcome==='applied'?'help':undefined;
    const gain=product.candidate||next.meta.starRace?.active?applyRaceProgress(this.state,next,raceTime,elapsed,raceEvent):{stars:0,equations:[]};
    if(abandonRace)forfeitRace(next,raceTime);
    refreshDay(next,timestamp);
    if(newDaily)refreshQuests(next);
    const leagueGain=applyLeagueExamples(this.state,next,timestamp,raceEvent);
    next=settleCompletion(next,timestamp);
    raceAfterCompletion(this.state,next);
    const medal=leagueEnabled&&next.meta.screen==='league'?next.league?.history.at(-1):undefined;
    const revealId=medal?.presented===false?medal.id:undefined;
    if(revealId)medal!.presented=true;
    next.revision=this.state.revision+1;
    const before=this.state;
    this.state=await this.repository.commit(this.state,next);
    this.lastRaceGain=gain;
    this.lastLeagueGain=leagueGain;
    if(this.reviewProcess&&(cause.type==='command'||cause.type==='help'&&cause.receipt.outcome==='applied')){
      this.reviewAction={attemptId:this.state.attempt.id,at:performance.now()};
    }
    this.measurements.committed(before,this.state,cause,elapsed);
    if(revealId)this.leagueMedalRevealId=revealId;
  }
  async command(action: BoardAction, elapsed=0, metadata?: {commandId:string;expectedRevision:number}): Promise<Transition> {
    const command={...action,commandId:metadata?.commandId ?? this.id(),expectedRevision:metadata?.expectedRevision ?? this.state.attempt.boardRevision} as Command;
    if (this.busy||this.suspendedAttempt||this.state.attempt.mode==='endless'&&this.state.career.run?.status!=='active') return {state:this.state.attempt,outcome:'unavailable',cue:'none'};
    this.busy=true;
    try {
      const result=applyCommand(getPuzzle(this.state.attempt.puzzleId),this.state.attempt,command);
      if (result.outcome==='applied') {const next={...structuredClone(this.state),attempt:result.state},stats=next.career.modes[next.attempt.mode];if(result.cue==='wrong')stats.mistakes++;if(action.type==='Undo')stats.undos++;
        if(next.attempt.mode==='endless'){const run=next.career.run!;run.lives=next.attempt.lives;if(run.lives===0)run.status='failed';}
        await this.persist(next,elapsed,{type:'command',action:action.type,wrong:result.cue==='wrong',operation:command.commandId});}
      return {...result,state:this.state.attempt};
    } finally { this.finishWrite(); }
  }
  prepareHelp(kind:'explain'|'reveal', selectedCell?:number): HintPlan | null {
    if (this.suspendedAttempt) return null;
    if (kind === 'explain') {
      const result = this.prepareExplanation();
      return result.outcome === 'ready' ? result.plan : null;
    }
    const a = this.state.attempt;
    return reveal(getPuzzle(a.puzzleId),a,selectedCell);
  }
  prepareExplanation(): ExplainPreparation {
    const attempt = this.state.attempt;
    return prepareExplanation(getPuzzle(attempt.puzzleId),attempt);
  }
  async help(kind:'explain'|'reveal', operationId:string, expectedRevision:number, plan:HintPlan|null, elapsed=0,explainOnly=false): Promise<HelpReceipt> {
    const previous=this.state.helpReceipts[operationId]; if (previous) return previous;
    const quote=hintPayment(this.state.profile);this.measurements.helpRequested(this.state,kind,operationId,quote.costCoins,quote.costCredits,!!plan&&quote.missingCoins===0);
    const receipt=(outcome:HelpOutcome,costCoins=0,costCredits=0):HelpReceipt=>({outcome,kind,costCoins,costCredits});
    if (this.busy || this.suspendedAttempt || this.state.attempt.userPaused||this.state.attempt.mode==='endless'&&this.state.career.run?.status!=='active') {this.measurements.emit(this.state,'help_outcome',operationId+':attempt:busy',{kind,outcome:'busy',stage:'attempt',coinsDebited:0,creditsDebited:0},'help');return receipt('busy');}
    this.busy=true;
    try {
      const a=this.state.attempt,p=getPuzzle(a.puzzleId);
      const reject=async(outcome:HelpOutcome):Promise<HelpReceipt>=>{const result=receipt(outcome),next=structuredClone(this.state);next.helpReceipts[operationId]=result;await this.persist(next,elapsed,{type:'help',operation:operationId,receipt:result});return result;};
      if (a.status!=='playing') return await reject('already_solved');
      if (a.boardRevision!==expectedRevision) return await reject('stale_snapshot');
      if (!plan) return await reject('no_step');
      if (plan.attemptId!==a.id) return await reject('stale_snapshot');
      if(explainOnly&&(kind!=='explain'||this.state.league?.active?.policy.version!=='league-lab-4'))return await reject('invalid_proof');
      if (plan.kind!==kind || plan.boardRevision!==a.boardRevision || plan.puzzleId!==p.puzzleId || kind==='explain' && !verifyExplanation(p,a,plan)) return await reject('invalid_proof');
      const layout=materializeHelp(p,a,plan); if (!layout) return await reject('invalid_proof');
      const {costCredits,costCoins,missingCoins}=hintPayment(this.state.profile);
      if (missingCoins > 0) return await reject('insufficient_resource');
      const next=structuredClone(this.state),result=receipt('applied',costCoins,costCredits);
      next.attempt=applyHelpLayout(p,a,explainOnly?a:layout,operationId);next.profile.coins-=costCoins;next.profile.hintCredits-=costCredits;next.helpReceipts[operationId]=result;
      next.career.modes[a.mode][kind==='explain'?'explains':'reveals']++;if(a.mode==='endless')next.career.run!.assisted=true;
      await this.persist(next,elapsed,{type:'help',operation:operationId,receipt:result}); return result;
    } catch(error){this.measurements.helpError(this.state,kind,operationId);throw error;} finally { this.finishWrite(); }
  }
  async acknowledgeDiscovery(resultId:string,keys:readonly DiscoveryKey[]):Promise<void>{
    if(this.busy||this.state.result?.id!==resultId||this.state.meta.screen!=='play')return;
    const unseen=keys.filter(key=>discoveryAvailable(this.state,key)&&!this.state.meta.discovery?.seen.includes(key));
    if(!unseen.length)return;
    this.busy=true;
    try{
      const next=structuredClone(this.state),known=next.meta.discovery??={version:1,seen:[]};
      for(const key of unseen)if(!known.seen.includes(key))known.seen.push(key);
      await this.persist(next,0);
    }finally{this.finishWrite();}
  }
  async next(elapsed=0):Promise<boolean> {
    if(this.state.attempt.status!=='won')return false;
    if(this.state.attempt.mode==='daily')return this.navigate('calendar',elapsed,this.state.result?.dailyTrophyMonth,false,'next');
    if(this.state.attempt.mode==='free') {
      const track = this.state.attempt.freeTrack;
      const prior=this.state;
      const opened=(product.candidate
        ?await this.openFreeTier(getPuzzle(prior.attempt.puzzleId).difficulty,true,elapsed,'next')
        :track?await this.openFreeTrack(track,true,elapsed,false,'next')
          :await this.openFree(this.state.meta.freeDifficulty,true,elapsed,'next'))==='opened';
      if(opened)this.measurements.resultAction(prior,'next');return opened;
    }
    if(this.state.attempt.mode==='endless')return this.nextStage();
    if (this.busy || this.state.profile.campaignCursor>=campaignRoute(this.state).length) return false;
    this.busy=true;
    try { const prior=this.state,next=structuredClone(this.state);next.attempt=createAttempt(plannedPuzzle(next,next.profile.campaignCursor),this.id());next.career.modes.campaign.starts++;next.result=null;await this.persist(next,elapsed,{type:'entry',source:'next'});this.measurements.resultAction(prior,'next');return true; } finally {this.finishWrite();}
  }
  async restart():Promise<boolean> {
    if(this.state.attempt.mode==='endless')return await this.newRun(true)==='opened';
    if (this.busy) return false;this.busy=true;
    try {
      const next=structuredClone(this.state);
      refreshDay(next,this.now());
      if(!this.canRestart(next))return false;
      const old=next.attempt, attempt=createAttempt(getPuzzle(old.puzzleId),this.id(),old.mode);
      const stats=next.career.modes[old.mode];stats.starts++;stats.restarts++;
      if(old.dayKey){
        attempt.dayKey=old.dayKey;
        if(dailyLeagueOffer(next,old.dayKey))attempt.leagueDailyPromise=true;
      }
      if(old.freeTierPolicy!==undefined){attempt.freeTierPolicy=old.freeTierPolicy;attempt.freeTierIndex=old.freeTierIndex!;}
      if (old.freeTrack) {
        attempt.freeTrack=old.freeTrack;
        attempt.freeIndex=old.freeIndex!;
        if (old.freeAssignmentVersion!==undefined) attempt.freeAssignmentVersion=old.freeAssignmentVersion;
      }
      next.attempt=attempt;
      next.result=null;
      await this.persist(next,0,{type:'restart'});
      return true;
    } finally {this.finishWrite();}
  }
  async update(settings:Partial<Settings>, userPaused:boolean, elapsed=0):Promise<void> {
    if (this.busy) return;this.busy=true;
    try { const next=structuredClone(this.state);next.settings={...next.settings,...settings};next.attempt.userPaused=userPaused;await this.persist(next,elapsed); } finally {this.finishWrite();}
  }
  async checkpoint(elapsed:number):Promise<boolean> {
    if (this.busy || elapsed<=0 || this.state.attempt.status!=='playing') return false;
    this.busy=true;
    try {await this.persist(structuredClone(this.state),elapsed);return true;} finally {this.finishWrite();}
  }
  canRestart(save=this.state):boolean{return (endlessEnabled||save.attempt.mode!=='endless')&&(save.attempt.mode!=='daily'||dateAvailable(save.meta.effectiveDay,save.attempt.dayKey!));}
  hasLeagueUpdate():boolean{return leagueEnabled&&(leagueUpdateDue(this.state.league,this.now())||this.state.meta.screen==='league'&&this.state.league?.history.at(-1)?.presented===false);}
  async enterLeague():Promise<boolean>{
    if(this.busy||!leagueEnabled||this.state.leagueQuarantine)return false;
    const league=joinLeague(this.state.league,this.state.profile.id,this.state.profile.timeZone,this.now());
    if(!league)return false;
    this.busy=true;try{const next=structuredClone(this.state);next.league=league;await this.persist(next,0,{type:'join-league'});return true;}finally{this.finishWrite();}
  }
  hasDayChange():boolean{return profileDay(this.now(),this.state.profile.timeZone)>this.state.meta.effectiveDay;}
  async refreshDay():Promise<boolean>{
    if(this.busy)return false;
    this.busy=true;
    try{
      const next=structuredClone(this.state),previousSet=next.meta.quests,now=this.now();
      const newDaily=this.prepareToday(next,now);
      if(newDaily)await newDaily;
      refreshDay(next,now);
      if(newDaily||previousSet&&next.meta.quests===previousSet)refreshQuests(next);
      if(JSON.stringify(next.meta)===JSON.stringify(this.state.meta)&&!this.hasLeagueUpdate())return false;
      await this.persist(next,0);return true;
    }finally{this.finishWrite();}
  }
  openLeagueFromResult(origin:LeagueResultReturn,seen:boolean):Promise<boolean>{
    return this.navigate('league',0,undefined,false,'home',{origin,seen});
  }

  async navigate(screen:MetaScreen,elapsed=0,calendarTrophyMonth?:string,today=false,resultAction:'home'|'next'='home',leagueEntry?:{origin:LeagueResultReturn;seen:boolean},calendarDay?:string):Promise<boolean>{
    if(this.busy||screen==='league'&&!leagueEnabled||screen==='play'&&this.suspendedAttempt)return false;
    if(leagueEntry&&(screen!=='league'||this.state.meta.screen!=='play'||!matchesLeagueResult(this.state,leagueEntry.origin)))return false;
    this.busy=true;
    try{
      const next=structuredClone(this.state);next.meta.screen=screen;next.attempt.userPaused=false;
      if(screen==='calendar'&&(today||calendarDay)){refreshDay(next,this.now());next.meta.calendarSelectedDay=calendarDay&&dailyDayAvailable(next,calendarDay)?calendarDay:next.meta.effectiveDay;}
      if(screen!=='league'||this.state.meta.screen!=='league')delete next.meta.leagueResultReturn;
      if(screen==='league'&&this.state.meta.screen!=='league'){
        next.meta.leagueOrigin=this.state.meta.screen==='home'?'home':'profile';
        if(leagueEntry){
          next.meta.leagueResultReturn=leagueEntry.origin;
          if(leagueEntry.seen&&next.result?.discoveryOffers?.includes('league')&&discoveryAvailable(next,'league')){
            const discovery=next.meta.discovery??={version:1,seen:[]};
            if(!discovery.seen.includes('league'))discovery.seen.push('league');
          }
        }
      }
      if(screen==='album')next.meta.albumOrigin=this.state.meta.screen==='profile'?'profile':'home';
      delete next.meta.calendarTrophyMonth;
      if(screen==='calendar' && calendarTrophyMonth)next.meta.calendarTrophyMonth=calendarTrophyMonth;
      await this.persist(next,next.attempt.status==='playing'?elapsed:0,{type:'navigate',screen,resultAction});return true;
    }finally{this.finishWrite();}
  }
  async selectDailyDay(day:string):Promise<boolean> {
    if(this.busy||this.state.meta.screen!=='calendar'||this.state.meta.calendarSelectedDay===day&&!this.state.meta.calendarTrophyMonth)return false;
    const next=structuredClone(this.state);
    refreshDay(next,this.now());
    if(!dailyDayAvailable(next,day))return false;
    this.busy=true;
    try {
      next.meta.calendarSelectedDay=day;
      delete next.meta.calendarTrophyMonth;
      await this.persist(next,0);
      return true;
    } finally { this.finishWrite(); }
  }
  newGame(choice:NewGameChoice,replace=false,elapsed=0):Promise<OpenOutcome> {
    if(choice==='endless')return this.newRun(replace,elapsed);
    if(choice!=='campaign')return this.openFreeTrack(choice,replace,elapsed,true);
    const id=campaignRoute(this.state)[this.state.profile.campaignCursor];
    return id?this.openOffer({puzzleId:id,mode:'campaign'},replace,elapsed,false,true):Promise.resolve('unavailable');
  }
  openCampaign(elapsed=0):Promise<OpenOutcome>{
    const id = campaignContinuation(this.state);
    return id?this.openOffer({puzzleId:id,mode:'campaign'},false,elapsed):Promise.resolve('unavailable');
  }
  openFree(band:Difficulty,replace=false,elapsed=0,source:EntrySource='free'):Promise<OpenOutcome>{
    const saved=storedSlot(this.state,'free');
    const pool=routes.freePlayPools[band],unsolved=pool.filter(id=>!this.state.profile.solvedIds.includes(id));
    const index=saved?pool.indexOf(saved.attempt.puzzleId):-1;
    const id=saved?.attempt.status==='playing'&&getPuzzle(saved.attempt.puzzleId).difficulty===band&&!replace?saved.attempt.puzzleId:unsolved[0]??pool[(index+1)%pool.length];
    return id?this.openOffer({puzzleId:id,mode:'free'},replace,elapsed,false,false,source):Promise.resolve('unavailable');
  }
  openFreeTier(tier:Difficulty,replace=false,elapsed=0,source:EntrySource='free'):Promise<OpenOutcome>{
    const offer=freeTierOffer(this.state,tier);
    return offer?this.openOffer(offer,replace,elapsed,false,true,source):Promise.resolve('unavailable');
  }
  resumeFree(elapsed=0):Promise<OpenOutcome>{
    const attempt=storedSlot(this.state,'free')?.attempt;
    if(attempt?.status!=='playing')return Promise.resolve('unavailable');
    const tier=getPuzzle(attempt.puzzleId).difficulty;
    const offer:Offer={mode:'free',puzzleId:attempt.puzzleId,
      ...(attempt.freeTierPolicy?{freeTier:tier}:attempt.freeTrack?{freeTrack:attempt.freeTrack,freeIndex:attempt.freeIndex!}:{})};
    return this.openOffer(offer,false,elapsed);
  }
  openFreeTrack(track: FreeTrack, replace = false, elapsed = 0, restartPlaying = false, source:EntrySource='free'): Promise<OpenOutcome> {
    const offer = freeTrackOffer(this.state,track,restartPlaying);
    return offer ? this.openOffer(offer,replace,elapsed,false,restartPlaying,source) : Promise.resolve('unavailable');
  }
  async openDaily(day:string,elapsed=0):Promise<OpenOutcome>{
    const {meta,profile}=this.state;
    const current=profileDay(this.now(),profile.timeZone);
    const effectiveDay=current>meta.effectiveDay?current:meta.effectiveDay;
    if(this.busy||profile.solvedIds.length<config.unlockProposal.dailyAfterNewWins||
      !dateAvailable(effectiveDay,day)&&!canResumeDaily(storedSlot(this.state,'daily:'+day)?.attempt))return 'unavailable';
    const prepared=!meta.assignments[day]&&usesGeneratedDaily(day)?await this.prepareDaily(day):undefined;
    const puzzleId=this.state.meta.assignments[day]?.puzzleId??prepared?.puzzleId??calendarPuzzle(day);
    return this.openOffer({puzzleId,mode:'daily',dayKey:day},false,elapsed,false,false,'daily',prepared);
  }
  async openOffer(offer:Offer,replace=false,elapsed=0,repeatCompleted=false,restartPlaying=false,source:EntrySource=offer.mode==='daily'?'daily':offer.mode==='free'?'free':'campaign',preparedDaily?:DailyAssignment):Promise<OpenOutcome>{
    if(offer.mode==='endless')return this.openEndless(elapsed,repeatCompleted);
    if(this.busy)return 'unavailable';this.busy=true;
    try{
      const next=structuredClone(this.state);refreshDay(next,this.now());const puzzle=getPuzzle(offer.puzzleId),wins=next.profile.solvedIds.length;
      const key=offer.mode==='daily'?`daily:${offer.dayKey}`:offer.mode,saved=storedSlot(next,key);
      if(offer.mode==='campaign'){
        const index=campaignRoute(next).indexOf(puzzle.puzzleId);
        if(index<0||index>next.profile.campaignCursor)return 'unavailable';
      }
      const track = offer.freeTrack,tier=offer.freeTier;
      const sameBoard=saved?.attempt.puzzleId===offer.puzzleId&&saved.attempt.freeTrack===track&&
        (!track||saved.attempt.freeIndex===offer.freeIndex) && (!!saved.attempt.freeTierPolicy===(tier!==undefined));
      let assignment: FreeAssignment | undefined;
      if ((track||tier)&&(offer.mode!=='free'||!!track&&!!tier))return 'unavailable';
      if (offer.mode === 'free') {
        const minimum = track === 'challenge' ? challengeUnlockWins : config.unlockProposal.freePlayAfterNewWins;
        if (wins < minimum) return 'unavailable';
        if(tier){
          if(puzzle.difficulty!==tier)return 'unavailable';
          const resume=sameBoard&&!restartPlaying&&saved?.attempt.status==='playing';
          if(!resume&&freeTierOffer(next,tier)?.puzzleId!==puzzle.puzzleId)return 'unavailable';
        }else if (track) {
          assignment = resolveFreeAssignment(next,track,undefined,restartPlaying);
          if (!assignment || assignment.puzzleId!==puzzle.puzzleId || assignment.index!==offer.freeIndex) return 'unavailable';
        } else if ((!sameBoard||saved?.attempt.status!=='playing')&&(!mastered(next).includes(puzzle.difficulty)||!routes.freePlayPools[puzzle.difficulty].includes(puzzle.puzzleId)))return 'unavailable';
      }
      if (offer.mode === 'daily' && (wins < config.unlockProposal.dailyAfterNewWins || !offer.dayKey ||
        next.meta.archivedDailyResults?.[offer.dayKey] ||
        (!canResumeDaily(saved?.attempt) && !dateAvailable(next.meta.effectiveDay, offer.dayKey)))) return 'unavailable';
      const replacing=saved?.attempt.status==='playing'&&(!sameBoard||restartPlaying);
      if(replacing&&!replace&&(!product.candidate||modeRequiresConfirmation(saved.attempt,offer,restartPlaying)))return 'confirm_replace';
      const continuing=Boolean(sameBoard&&!replacing&&!(saved.attempt.status==='won'&&(track||tier||repeatCompleted)));
      if(offer.mode==='free'&&!track&&!tier&&!continuing&&next.profile.solvedIds.includes(offer.puzzleId)&&routes.freePlayPools[puzzle.difficulty].some(id=>!next.profile.solvedIds.includes(id)))return 'unavailable';
      if(offer.mode==='daily'){
        const assignment=next.meta.assignments[offer.dayKey!];
        const candidate=assignment??preparedDaily??(!usesGeneratedDaily(offer.dayKey!)
          ?{puzzleId:calendarPuzzle(offer.dayKey!),calendarVersion:dailyVersion}:undefined);
        if(candidate?.puzzleId!==offer.puzzleId)return 'unavailable';
        if(!assignment)next.meta.assignments[offer.dayKey!]=candidate;
        next.meta.calendarSelectedDay=offer.dayKey!;
      }
      if(next.attempt.status==='playing'){next.attempt.elapsedPlaying+=Math.max(0,elapsed);recordTime(next,next.attempt.mode,elapsed);}
      if(next.meta.activeSlot!==key)next.meta.inactive[next.meta.activeSlot]={attempt:structuredClone(next.attempt),result:next.result};
      const keepFreePin = buildIssuancePolicy()===pilotIssuancePolicy || next.meta.freeIssuance!==undefined;
      if (offer.mode==='free' && !continuing && keepFreePin) preserveFreeAssignment(next,saved?.attempt);
      const target=continuing?saved!:{attempt:createAttempt(puzzle,this.id(),offer.mode),result:null};
      if(!continuing)next.career.modes[offer.mode].starts++;
      if(replacing&&restartPlaying)next.career.modes[offer.mode].restarts++;
      next.attempt=structuredClone(target.attempt);next.result=structuredClone(target.result);next.attempt.userPaused=false;
      if(offer.mode==='daily'){
        next.attempt.dayKey=offer.dayKey!;
        if(dailyLeagueOffer(next,offer.dayKey!))next.attempt.leagueDailyPromise=true;
      }
      if (track && assignment && !continuing) {
        next.attempt.freeTrack = track;
        next.attempt.freeIndex = assignment.index;
        next.attempt.freeAssignmentVersion = freeAssignmentVersion;
        if (keepFreePin) pinFreeAssignment(next.meta,track,assignment);
      }
      if(tier&&!continuing){
        next.attempt.freeTierPolicy=tierFreePolicy;
        next.attempt.freeTierIndex=issueFreeTier(next.meta,tier,puzzle.puzzleId);
      }
      delete next.meta.inactive[key];next.meta.activeSlot=key;next.meta.screen='play';if(offer.mode==='free')next.meta.freeDifficulty=puzzle.difficulty;
      if (offer.mode === 'free' && !continuing) refreshQuests(next);
      await this.persist(next,0,{type:'entry',source,replacing,resumed:continuing});return 'opened';
    }finally{this.finishWrite();}
  }
  questOffer(index:number):Offer|null{
    const set=this.state.meta.quests,slot=set?.slots[index];if(!set||!slot||slot.paid)return null;
    const available = availableOffers(this.state);
    if (!endlessEnabled && slot.goalId==='endless') return null;
    const witness = set.witness.flatMap(offer=>{
      if (offer.mode==='endless'&&!endlessEnabled) return [];
      if(offer.freeTier)return available.some(current=>current.freeTier===offer.freeTier&&current.puzzleId===offer.puzzleId)?[offer]:[];
      if (!offer.freeTrack) return [offer];
      const current=available.find(entry=>entry.freeTrack===offer.freeTrack && entry.puzzleId===offer.puzzleId &&
        (offer.freeIndex===undefined || offer.freeIndex===entry.freeIndex));
      return current ? [current] : [];
    });
    return witness.find(o=>contribution(slot.goalId,o,set.dayKey)>0&&!this.state.meta.contributedIds.includes(o.puzzleId)&&(o.campaignPosition===undefined||o.campaignPosition<=this.state.profile.campaignCursor)&&!o.requiresSolved?.length)??witness[0]??available.find(o=>!this.state.meta.contributedIds.includes(o.puzzleId))??null;
  }
  questStartsNewRun(index: number): boolean {
    return this.state.career.run?.status === 'failed' && this.questOffer(index)?.mode === 'endless';
  }
  openQuest(index: number, replace = false, elapsed = 0): Promise<OpenOutcome> {
    const offer = this.questOffer(index);
    if (!offer) return Promise.resolve('unavailable');
    if (offer.mode === 'endless' && this.state.career.run?.status === 'failed') return this.newRun(false, elapsed);
    return this.openOffer(offer, replace, elapsed, true,false,'quest');
  }
  async openEndless(elapsed=0,advanceWon=false):Promise<OpenOutcome>{
    if(!endlessEnabled||this.busy||this.state.profile.solvedIds.length<config.unlockProposal.endlessAfterNewWins)return 'unavailable';
    const saved=storedSlot(this.state,'endless');if(!saved||this.state.career.run?.status==='ended')return this.newRun(false,elapsed);
    this.busy=true;try{const next=structuredClone(this.state);if(next.attempt.status==='playing'){next.attempt.elapsedPlaying+=Math.max(0,elapsed);recordTime(next,next.attempt.mode,elapsed);}
      if(next.meta.activeSlot!=='endless')next.meta.inactive[next.meta.activeSlot]={attempt:structuredClone(next.attempt),result:next.result};
      next.attempt=structuredClone(saved.attempt);next.result=structuredClone(saved.result);delete next.meta.inactive.endless;next.meta.activeSlot='endless';next.meta.screen='play';next.attempt.userPaused=false;
      if(advanceWon&&next.attempt.status==='won'&&next.career.run!.status==='active')this.advanceStage(next);
      await this.persist(next,0);return 'opened';
    }finally{this.finishWrite();}
  }
  async newRun(replace=false,elapsed=0):Promise<OpenOutcome>{
    if(!endlessEnabled||this.busy||this.state.profile.solvedIds.length<config.unlockProposal.endlessAfterNewWins)return 'unavailable';
    if(this.state.career.run?.status==='active'&&!replace)return 'confirm_replace';
    this.busy=true;try{const next=structuredClone(this.state);if(next.attempt.status==='playing'){next.attempt.elapsedPlaying+=Math.max(0,elapsed);recordTime(next,next.attempt.mode,elapsed);}
      finishRun(next,this.now());if(next.meta.activeSlot!=='endless')next.meta.inactive[next.meta.activeSlot]={attempt:structuredClone(next.attempt),result:next.result};
      if(next.career.run)next.career.modes.endless.restarts++;
      const run:EndlessRun={id:this.id(),version:recordVersion,stage:0,solvedStages:0,score:0,lives:config.endlessLives,assisted:false,status:'active'};next.career.run=run;
      next.attempt=createAttempt(getPuzzle(routes.endlessSequence[0]!),this.id(),'endless');next.attempt.runId=run.id;next.attempt.stageId=0;next.attempt.lives=run.lives;next.result=null;next.career.modes.endless.starts++;
      delete next.meta.inactive.endless;next.meta.activeSlot='endless';next.meta.screen='play';refreshQuests(next);await this.persist(next,0);return 'opened';
    }finally{this.finishWrite();}
  }
  private advanceStage(next:Save):void {
    const run=next.career.run!;run.stage++;next.attempt=createAttempt(getPuzzle(routes.endlessSequence[run.stage%routes.endlessSequence.length]!),this.id(),'endless');
    next.attempt.runId=run.id;next.attempt.stageId=run.stage;next.attempt.lives=run.lives;next.attempt.assisted=run.assisted;next.result=null;next.career.modes.endless.starts++;
  }
  private async nextStage():Promise<boolean>{
    if(!endlessEnabled||this.busy||this.state.attempt.mode!=='endless'||this.state.attempt.status!=='won'||this.state.career.run?.status!=='active')return false;
    this.busy=true;try{const next=structuredClone(this.state);this.advanceStage(next);refreshQuests(next);await this.persist(next,0);return true;}finally{this.finishWrite();}
  }
  async endRun(elapsed=0):Promise<boolean>{
    if(!endlessEnabled||this.busy||this.state.attempt.mode!=='endless'||!this.state.career.run||this.state.career.run.status==='ended')return false;
    this.busy=true;try{const next=structuredClone(this.state);finishRun(next,this.now());next.attempt.userPaused=false;next.meta.screen='profile';await this.persist(next,next.attempt.status==='playing'?elapsed:0);return true;}finally{this.finishWrite();}
  }
}
