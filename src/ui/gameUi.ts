import {raceAdmission,raceFrame,raceInvitation} from '../meta/starRace';
import {raceTarget} from '../meta/starRaceClock';
import type {RaceSource} from '../meta/starRace';
import {StarRaceView} from './starRaceView';
import {leagueBackScreen,wonResultOrigin} from '../meta/leagueOrigin';
import {navigationFocus} from './navigationFocus';
import {ResourceSheet} from './resourceSheet';
import {discoveryKeys} from '../meta/discovery';
import type {DiscoveryKey} from '../meta/discovery';
import {product} from '../product/releaseProfile';
import {campaignLevel,campaignRoute} from '../content/campaign47';
import {difficultyLabel} from './difficultyLabel';
import {AndroidWindowPaint,androidWindowQaEnabled,traceAndroidWindow} from '../platform/androidWindow';
import {ForegroundTransition} from '../platform/foregroundTransition';
import {dateTicket,humanDate} from './dateTicket';
import {leagueAvatar,leagueTimeLeft} from './leagueView';
import {toolIcon} from './toolIcon';
import {leagueEnabled,leaguePeriod} from '../meta/league';
import { AdsController } from '../platform/ads';
import {androidReview} from '../platform/androidReview';
import {androidReminder} from '../platform/androidReminder';
import type {DailyReminderChoice,ReminderChannel} from '../meta/dailyEngagement';
import {reminderEntryAllowed} from '../meta/notifications';
import type {ReminderEntry} from '../meta/notifications';
import type {AndroidReview} from '../platform/androidReview';
import type { AdsProvider,AdTrace } from '../platform/ads';
import { winBonusCandidate, winBonusOffer } from '../platform/winBonus';
import { dailyName, localize, localizeDocument, missingCoinsLabel, quantity, trackName } from './locale';
import type { Language } from './locale';
import { config, getPuzzle } from '../content/catalog';
import { campaignResultStatus, rankThreshold } from '../app/model';
import { BoardView, equationText } from './board';
import { Feedback } from './feedback';
import {ButtonFeel} from './buttonFeel';
import { acceptedFeedback, victoryFeedback } from './playFeedback';
import type { MoveFeedback, VictoryFeedback } from './playFeedback';
import { RewardReadout } from './rewardReadout';
import {ResultPresentation} from './resultPresentation';
import {writeHudVisual} from './hudVisual';
import type { GameSession, OpenOutcome } from '../app/session';
import { hintPayment, storedSlot } from '../app/session';
import { MetaView } from './metaView';
import { menuIcon } from './icons';
import { rootScreens } from '../meta/types';
import type { MetaScreen, NewGameChoice, Offer, RootScreen } from '../meta/types';
import { RecoveryRequired } from '../app/saveRepository';
import type { FreeTrack } from '../content/rotation';
import type { Difficulty, Mode, Puzzle } from '../core/types';
import type { BoardAction } from '../core/types';
import { evaluate } from '../core/types';
import type { ExplainPreparation, HintPlan } from '../help/logic';
import type { Save, Settings } from '../app/model';
const $=<T extends HTMLElement=HTMLElement>(id:string):T=>document.getElementById(id) as T;
const text=(node:Element,value:string):void=>{if(node.textContent!==value)node.textContent=value;};
const attr=(node:Element,key:string,value:string):void=>{if(node.getAttribute(key)!==value)node.setAttribute(key,value);};
type OpenOperation = (replace: boolean, elapsed: number) => Promise<OpenOutcome>;
interface Replacement { operation: OpenOperation; triggerId: string; recovery: boolean; restoreModes?: ((save: Save) => void) | undefined; resume?: (()=>void)|undefined; raceSource:RaceSource|undefined }
// releaseCheck-only observation. Buffer finite fixed enums and elapsed bands;
// one bridge message AFTER a terminal/early refusal avoids perturbing admission.
function rewardQaTrace():(event:AdTrace)=>void {
  let start:number|undefined,emissions=0,stages:[string,number][]=[];
  const preparationStages=['web-empty','web-cancelled','web-expired','native-window','closed-listener-ready','opened-listener-ready','dispatch-cancelled','dispatch-expired','native-dispatch','adapter-error'];
  const terminalStages=['shown','unavailable','failed','cancelled','sdk-dismissed','sdk-failed-before-shown','sdk-failed-after-shown'];
  return event=>{
    // One trace per controller is sufficient for the focused user-entry gate.
    // A very late reply from an obsolete attempt cannot enter a second buffer.
    if(!androidWindowQaEnabled()||event.format!=='rewarded'||emissions>=1)return;
    if(event.phase==='intent'){start=performance.now();stages=[];}
    if(start===undefined)return;
    let stage:string|undefined,flush=false;
    if(event.phase==='intent')stage='intent';
    else if(event.phase==='eligibility'){stage=event.outcome==='eligible'?'eligible':'ineligible';flush=stage==='ineligible';}
    else if(event.phase==='reserved'||event.phase==='provider-call'||event.phase==='opened')stage=event.phase;
    else if(event.phase==='preparation'&&event.outcome&&preparationStages.includes(event.outcome)){
      stage=event.outcome;flush=['web-empty','web-cancelled','web-expired'].includes(stage);
    }else if(event.phase==='terminal'){stage='terminal-'+(event.outcome&&terminalStages.includes(event.outcome)?event.outcome:'unknown');flush=true;}
    if(stage&&stages.length<16){
      const ms=Math.max(0,performance.now()-start);
      // 0..6: <1s, <2s, <3s, <4s, <5s, <6s, >=6s.
      stages.push([stage,Math.min(6,Math.floor(ms/1000))]);
    }
    if(flush){emissions++;start=undefined;traceAndroidWindow('rewardPreparation',{stages});stages=[];}
  };
}
export class GameUi {
  private disposed=false;
  private readonly ads:AdsController|undefined;
  private readonly review:AndroidReview|undefined;
  private readonly reminders=androidReminder();
  private detachReminder:()=>void=()=>{};
  private pendingReminder:ReminderEntry|'legacy-daily'|undefined;
  private externalReviewAt=-Infinity;
  private notice:'recovered'|'unavailable'|undefined;
  private replacement: Replacement | undefined;
  private raceBoardChoice:RaceSource|undefined;
  private renderedLanguage?: Language;
  private themeWritePending=false;
  private renderedDark:boolean|undefined;
  private readonly windowPaint=new AndroidWindowPaint();
  private activityReasons:readonly string[]=[];
  private readonly nextTransition=new ForegroundTransition<string,(allowed:boolean)=>void>();
  private cancelWaitingNext:(()=>void)|undefined;
  private bannerObserver:MutationObserver|undefined;
  private moveFeedback: MoveFeedback | undefined;
  private freshRewardId: string | undefined;
  private victory: VictoryFeedback | undefined;
  private pendingStart: string | undefined;
  private startFrame: number | undefined;
  private readonly scoreReadout = new RewardReadout($('run-status'));
  private readonly resultPresentation:ResultPresentation;
  private readonly tabScroll=new Map<RootScreen,number>();
  private get language(): Language { return this.session.state.settings.language; }
  private t(ru: string, en: string): string { return localize(this.language, ru, en); }
  readonly board:BoardView;
  private readonly feedback:Feedback;
  private readonly race:StarRaceView|undefined;
  private raceInviteResult:string|undefined;
  private readonly buttonFeel:ButtonFeel;
  private readonly resources:ResourceSheet|undefined;
  private resourceIntent:{opener:HTMLElement;screen:MetaScreen;attempt:string}|undefined;
  private readonly resourceEvents=new AbortController();
  private readonly meta:MetaView;private navigationBlocked=false;
  private busy=false;private ready=false;private blocked=false;private saveFailed=false;
  private wasActive=false;private lastTime=performance.now();private elapsed=0;
  private explanation:ExplainPreparation|null=null;
  private revealPlan:HintPlan|null=null;
  private helpSnapshot:ExplainPreparation['snapshot']|undefined;
  private helpTarget:number|undefined;
  private helpWorker:Worker|undefined;
  private helpProofTimeout:ReturnType<typeof setTimeout>|undefined;
  private helpProofFailed=false;
  private helpTouchController=new AbortController();
  private helpPointer:number|undefined;
  private helpTouchTimer:ReturnType<typeof setTimeout>|undefined;
  private helpProofPublish:(()=>void)|undefined;
  private helpError='';
  private clock:ReturnType<typeof setInterval>;private timer:ReturnType<typeof setInterval>;private retryAction:(()=>void)|null=null;
  constructor(readonly session:GameSession,private readonly blocker:(reason:string,blocked:boolean)=>void,private readonly repaint:()=>void,adsProvider?:AdsProvider){
    this.review=androidReview(session,()=>this.reviewSafe(),value=>{this.blocker('review',value);$('shell').inert=value;});
    this.ads=adsProvider?new AdsController(session,adsProvider,value=>this.blocker('ad',value),scope=>{if(scope==='availability')this.renderAds();else if(scope==='geometry')this.board.resize();else this.render();},rewardQaTrace()):undefined;
    this.bannerObserver=new MutationObserver(records=>{
      if(records.some(record=>record.target instanceof HTMLDialogElement)){
        this.refreshForeground();
        this.syncResourceEntry();
      }
      this.windowPaint.mutations(records);
    });
    this.bannerObserver.observe(document.body,{subtree:true,attributes:true,attributeOldValue:true,attributeFilter:['open','hidden','data-stage']});
    if(product.adCommerce&&this.ads)document.addEventListener('visibilitychange',this.refreshForeground);
    this.feedback=new Feedback(()=>session.state.settings);
    this.buttonFeel=new ButtonFeel(()=>this.reduced(),()=>this.feedback.uiTap(),()=>this.ready&&!this.busy&&!session.writing&&!this.saveFailed);
    if(product.adCommerce){
      this.resources=new ResourceSheet(this.ads,()=>this.session.state,()=>this.language,
        ()=>this.busy||this.session.writing||this.saveFailed||document.hidden,
        value=>this.blocker('resources',value),kind=>{if(this.ads)this.run(time=>this.ads!.reward(kind,time));});
      const wallet=$('wallet'),settings=document.createElement('button');
      wallet.setAttribute('role','button');wallet.tabIndex=0;wallet.setAttribute('aria-haspopup','dialog');
      settings.id='settings-resources';settings.className='hub-button';settings.type='button';
      settings.setAttribute('aria-haspopup','dialog');$('settings-options').after(settings);
      for(const node of [wallet,settings])node.onclick=()=>this.requestResources(node);
      wallet.onkeydown=event=>{if(event.key===' '||event.key==='Enter'){event.preventDefault();wallet.click();}};
      const {signal}=this.resourceEvents;
      document.addEventListener('visibilitychange',this.syncResourceEntry,{signal});
      for(const type of ['pointerdown','click'] as const)document.addEventListener(type,event=>{
        if(!androidWindowQaEnabled())return;
        const node=event.target instanceof Element?event.target:undefined;
        traceAndroidWindow('resourceInput',{type,target:node?.closest('[id]')?.id,control:node?.closest('button,[role=button]')?.id,
          x:event.clientX,y:event.clientY,...this.resourceState()});
      },{capture:true,signal});
    }
    this.board=new BoardView($('board'),$('tray'),$('note'),this.feedback,()=>this.busy||session.writing||this.blocked||this.saveFailed||!this.ready,()=>this.reduced(),(action,metadata)=>this.command(action,metadata),()=>this.language);
    this.resultPresentation=new ResultPresentation(()=>session.state,
      (key,generation,landing)=>this.feedback.resultCue(key,generation,landing),active=>this.feedback.cancelPresentation(active),
      {lift:ordinary=>this.board.beginVictory(ordinary),land:()=>this.board.landVictory(),clear:()=>this.board.finishVictory()},receipt=>this.race?.prizeHeld(receipt)??0);
    this.race=product.fullGame?new StarRaceView(session,{
      start:(match,source)=>this.run(async time=>({committed:await session.beginStarRace(match,source,time)}),
        ()=>{if(session.state.meta.starRace?.active){this.race?.close(true);this.race?.resetRound();}}),
      forfeit:()=>this.run(async time=>({committed:await session.updateStarRace(time,true)}),
        ()=>{this.race?.clearVisuals();this.race?.close(true);}),
      modes:source=>this.navigate('modes',false,false,source),
      block:value=>this.blocker('modal',value),
      busy:()=>!this.ready||this.busy||session.writing||this.saveFailed||document.hidden
        ||this.activityReasons.some(reason=>reason!=='modal'&&reason!=='navigation'),
      animated:()=>!this.reduced(),
      cue:kind=>this.feedback.raceCue(kind),
    }):undefined;
    this.meta=new MetaView($('hub'),{
      cancelChoice:()=>{this.raceBoardChoice=undefined;},
      openResultLeague:()=>this.openResultLeague(),
      ...(this.race?{
        race:(source,button)=>this.race?.open(source,button),
        raceInvite:()=>!!session.state.result&&(this.raceInviteResult===session.state.result.id||raceInvitation(session.state,session.raceSession)),
        dismissRaceInvite:()=>{this.raceInviteResult=undefined;this.run(async()=>({committed:await session.recordRaceInvitation(true)}),undefined,undefined,false);},
      }:{}),
      ...(this.reminders?{reminderChoice:choice=>this.chooseReminder('daily',choice)}:{}),
      joinLeague:()=>{this.run(async()=>({committed:await session.enterLeague()}));},
      navigate:(screen,history,today)=>this.navigate(screen,history,today),campaign:()=>this.open((_,time)=>session.openCampaign(time),'campaign'),
      trophy:(month,focus)=>this.run(async time=>({committed:await session.navigate('calendar',time,month)}),()=>{this.leaveModal();window.scrollTo(0,0);this.focusCalendar(focus,$('month-trophy'));}),
      newGame:choice=>this.chooseNewGame(choice),selectDay:(day,focus)=>this.selectDay(day,focus),discover:()=>this.saveVisibleDiscoveries(),
      free:track=>this.openFree(track),freeTier:tier=>this.openFreeTier(tier),resumeFree:()=>this.resumeFree(),daily:day=>this.open((_,time)=>session.openDaily(day,time),'daily'),
      endless:()=>this.open((_,time)=>session.openEndless(time),'endless'),offer:(offer,repeat)=>this.openOffer(offer,repeat),
      quest:index=>{
        const offer=session.questOffer(index);
        if (offer) this.open((replace,time)=>session.openQuest(index,replace,time),offer.mode);
      },
      questStartsNewRun:index=>session.questStartsNewRun(index),blocking:value=>this.blocker('modal',value),
    });
    const settingsIcon = menuIcon('settings');
    settingsIcon.classList.add('hub-settings');
    $('pause').querySelector('.hub-settings')?.replaceWith(settingsIcon);
    const tabIcons={home:'campaign',calendar:'calendar',modes:'modes',profile:'profile'};
    for (const screen of rootScreens) {
      const tab=$(`tab-${screen}`);
      tab.prepend(menuIcon(tabIcons[screen]));
      tab.onclick=()=>{
        if(screen==='home'){
          this.tabScroll.delete('home');
          if(session.state.meta.screen==='home')$('hub').scrollTop=0;
        }
        this.navigate(screen);
      };
    }
    for (const [id,name] of [['undo','undo'],['sort','sort'],['return','return-to-tray'],['help','hint']] as const) {
      $(id).querySelector('svg')?.replaceWith(name==='hint'?menuIcon(name):toolIcon(name));
    }
    $('wallet-icon').append(menuIcon('coin'));$('rank-icon').append(menuIcon('rank'));
    $('avatar-open').onclick=()=>this.openAvatar();
    $('avatar-close').onclick=()=>this.closeAvatar();
    $<HTMLDialogElement>('avatar-dialog').oncancel=e=>{e.preventDefault();this.closeAvatar();};

    $('submit').onclick=()=>this.command({type:'SubmitEndless'});
    $('end-run').onclick=()=>this.requestEndRun();
    $('finish-run').onclick=$('end-run-yes').onclick=()=>this.finishEndless();
    const endDialog=$<HTMLDialogElement>('end-run-dialog');
    $('end-run-no').onclick=()=>this.keepPlayingEndless();
    endDialog.addEventListener('cancel',event=>{event.preventDefault();this.keepPlayingEndless();});
    document.addEventListener('keydown',this.leagueKeyboardBack);
    $('home').onclick=()=>this.session.state.meta.screen==='album' ? this.leaveWorkshop() : this.session.state.meta.screen==='league'?this.leaveLeague():this.navigate('home');
    $('home-from-pause').onclick=()=>this.navigate('home');
    $('result-main').onclick=()=>this.navigate('home');
    $('result-home').onclick=()=>campaignResultStatus(session.state)==='finish' ? this.navigate('home') : this.navigate('modes',true);
    $('defeat-calendar').onclick = () => this.navigate('calendar',false,false,undefined,this.session.state.attempt.dayKey);
    $('instrument-reward').onclick = () => {const wasOpen=$<HTMLDialogElement>('card-dialog').open;this.meta.openInstrumentReward(session.state);if(!wasOpen&&$<HTMLDialogElement>('card-dialog').open)session.measurements.resultAction(session.state,'detail');};
    $('play-goals').prepend(menuIcon('calendar'));
    $('play-goals').onclick=()=>{if(!this.busy&&!session.writing)this.meta.openGoals(session.state,'play-goals');};
    $('rank').onclick=()=>{if(!this.busy&&!this.saveFailed)this.meta.openRank(session.state);};
    for(const id of ['retry-daily','result-replay'])$(id).onclick=()=>this.run(async()=>({committed:await session.restart()}),()=>{this.board.clearSelection();window.scrollTo(0,0);});
    $('undo').onclick=()=>this.command({type:'Undo'});$('sort').onclick=()=>this.command({type:'SortTray'});$('return').onclick=()=>this.board.returnSelected();
    $('pause').onclick=()=>this.openPause();$('resume').onclick=()=>this.resume();$('help').onclick=()=>this.openHelp();$('close-help').onclick=()=>this.closeHelp();
    $('apply-help').onclick=()=>this.applyHelp(false);$('reveal').onclick=()=>this.applyHelp(true);$('explain-manually').onclick=()=>this.applyHelp(false,true);
    for(const [id,icon] of [['help-coins','coin'],['help-credits','hint'],['help-price','coin'],['reveal-price','coin'],['explain-price','coin']] as const){
      const value=document.createElement('span');
      value.dataset.amount='';
      $(id).append(menuIcon(icon),value);
    }
    $('ad-hint').onclick=()=>this.run(time=>this.ads!.reward('hint',time));
    $('ad-continue').onclick=()=>this.run(time=>this.ads!.reward('continue',time));
    if(winBonusCandidate){
      const bonus=document.createElement('button');bonus.id='win-rv-bonus';bonus.type='button';bonus.className='hub-button';bonus.hidden=true;
      const video=document.createElementNS('http://www.w3.org/2000/svg','svg');
      video.setAttribute('viewBox','0 0 20 20');video.setAttribute('width','18');video.setAttribute('height','18');video.setAttribute('aria-hidden','true');video.style.flex='none';
      const frame=document.createElementNS(video.namespaceURI,'rect');frame.setAttribute('x','1');frame.setAttribute('y','2');frame.setAttribute('width','18');frame.setAttribute('height','16');frame.setAttribute('rx','3');frame.setAttribute('fill','none');frame.setAttribute('stroke','currentColor');frame.setAttribute('stroke-width','1.5');
      const play=document.createElementNS(video.namespaceURI,'path');play.setAttribute('d','M8 6L14 10L8 14Z');play.setAttribute('fill','currentColor');video.append(frame,play);
      const caption=document.createElement('span');caption.dataset.bonusCaption='';bonus.append(video,caption);
      bonus.onclick=()=>this.run(time=>this.ads!.reward('win-bonus',time));
      $('result-actions').append(bonus);
      $('result').addEventListener('crossmath-result-end',this.refreshResultAds);
    }
    $('next').onclick=()=>{
      const discoveries=this.visibleDiscoveries();
      this.finishReadouts();
      this.run(async()=>{
        await this.writeDiscoveries(discoveries);
        if(product.adCommerce&&this.ads){
          if(!await this.nextWhenForeground())return {committed:false};
        }else await this.ads?.beforeNext();
        await session.waitForWrite();
        if(this.disposed)return {committed:false};
        return {committed:await session.next()};
      },()=>{
        this.board.clearSelection();window.scrollTo(0,0);
        requestAnimationFrame(()=>{
          if(session.state.meta.calendarTrophyMonth)document.getElementById('month-trophy')?.focus();
          else navigationFocus($('level'));
        });
      });
    };
    $('restart').onclick=()=>{
      $('restart-confirm').hidden=false;
      $('pause-dialog').dataset.confirming='restart';
      $('pause-title').textContent=session.state.attempt.mode==='endless'?this.t('Начать новый забег?','Start a new run?'):this.t('Начать заново?','Restart?');
      $('pause-dialog').scrollTop=0;
      navigationFocus($('restart-no'));
    };$('restart-no').onclick=()=>this.cancelRestart();
    $('restart-yes').onclick=()=>this.run(async()=>({committed:await session.restart()}),()=>{$<HTMLDialogElement>('pause-dialog').close();this.blocker('user',false);$('restart-confirm').hidden=true;window.scrollTo(0,0);});
    $<HTMLDialogElement>('pause-dialog').addEventListener('cancel',e=>{e.preventDefault();if(!$('restart-confirm').hidden)this.cancelRestart();else this.resume();});
    const helpDialog=$<HTMLDialogElement>('help-dialog');
    const signal=this.helpTouchController.signal;
    helpDialog.addEventListener('pointerdown',event=>{
      if(!event.isPrimary)return;
      clearTimeout(this.helpTouchTimer);this.helpPointer=event.pointerId;
    },{capture:true,signal});
    const release=(event:PointerEvent)=>{
      if(this.helpPointer!==event.pointerId)return;
      clearTimeout(this.helpTouchTimer);
      this.helpTouchTimer=setTimeout(()=>this.releaseHelpTouch(),event.type==='pointercancel'?0:450);
    };
    document.addEventListener('pointerup',release,{capture:true,signal});
    document.addEventListener('pointercancel',release,{capture:true,signal});
    helpDialog.addEventListener('click',()=>queueMicrotask(()=>this.releaseHelpTouch()),{signal});
    helpDialog.addEventListener('cancel',e=>{e.preventDefault();this.closeHelp();});
    helpDialog.addEventListener('close',()=>{
      if (!helpDialog.open) {
        this.cancelHelpPreparation();
        this.releaseHelpTouch(false);
        this.helpSnapshot=undefined;
        this.revealPlan=null;
      }
    });
    for(const [id,key] of [['sound','sound'],['vibration','vibration'],['theme','theme'],['reduced','reducedMotion'],['timer-visible','timerVisible']] as const){$<HTMLInputElement>(id).onchange=()=>{if(this.busy||session.writing){this.render();return;}const input=$<HTMLInputElement>(id);if(key==='theme'){this.changeTheme(input.checked?'dark':'light');return;}const value=input.checked;if(key==='sound'||key==='vibration')this.feedback.pendingSetting(key,!value);this.run(async time=>{try{await session.update({[key]:value} as Partial<Settings>,session.state.attempt.userPaused,time);return {committed:true};}finally{if(key==='sound'||key==='vibration')this.feedback.pendingSetting(key,false);}});};}
    $<HTMLSelectElement>('language').onchange=()=>{
      const language:Language=$<HTMLSelectElement>('language').value==='en'?'en':'ru';
      this.run(async time=>{
        await session.update({language},session.state.attempt.userPaused,time);
        return {committed:true};
      });
    };
    const replaceDialog = $<HTMLDialogElement>('replace-dialog');
    replaceDialog.addEventListener('cancel', event => {event.preventDefault();this.cancelReplacement();});
    replaceDialog.addEventListener('close', () => this.finishReplacement(true));
    $('keep-board').onclick = () => {
      const resume=this.replacement?.resume;
      if(!resume||this.replacement?.recovery||this.busy){this.cancelReplacement();return;}
      this.finishReplacement(false);resume();
    };
    $('replace-board').onclick = () => this.confirmReplacement();
    $('replace-reload').onclick = () => location.reload();
    $('retry').onclick=()=>this.retryAction?.();$('reload').onclick=()=>location.reload();
    this.clock=setInterval(()=>{
      this.tick();this.renderTime();
      if(this.race&&!document.hidden){this.updateRaceClock();this.race.update();}
    },200);
    this.timer=setInterval(()=>{
      this.tick();
      if(this.ready)this.ads?.refresh();
      if(this.board.hasGesture)return;
      this.trackRaceInvite();
      if(!this.busy&&this.ready&&!this.saveFailed&&(session.hasDayChange()||session.hasLeagueUpdate())){
        this.run(async()=>({committed:await session.refreshDay()}),undefined,undefined,false,'calendar');
      }else if(this.elapsed>=10&&(!this.board.hasSelection||this.elapsed>=40))this.checkpoint();
    },2000);this.render();
  }
  private closeAvatar():boolean {
    const dialog=$<HTMLDialogElement>('avatar-dialog');if(!dialog.open)return false;
    dialog.close();this.blocker('modal',false);navigationFocus($('avatar-open'));return true;
  }
  private resourceState(){
    return {ready:this.ready,busy:this.busy,writing:this.session.writing,saveFailed:this.saveFailed,
      screen:this.session.state.meta.screen,dialog:document.querySelector('dialog:modal')?.id??null};
  }
  private resourceAvailable(opener:HTMLElement):boolean {
    if(!this.ready||this.disposed||this.saveFailed||document.hidden||$('shell').inert)return false;
    if(this.activityReasons.some(reason=>reason!=='navigation'&&reason!=='user'))return false;
    const dialogs=document.querySelectorAll('dialog:modal');
    return opener.id==='settings-resources'
      ?dialogs.length===1&&dialogs[0]?.id==='pause-dialog'
      :dialogs.length===0;
  }
  private requestResources(opener:HTMLElement):void {
    if(!this.resourceAvailable(opener)||this.resourceIntent)return;
    const {meta,attempt}=this.session.state;
    this.resourceIntent={opener,screen:meta.screen,attempt:attempt.id};
    traceAndroidWindow('resourcesRequested',{opener:opener.id,...this.resourceState()});
    if(this.session.writing)void this.session.waitForWrite().then(this.syncResourceEntry);
    this.syncResourceEntry();
  }
  private readonly syncResourceEntry=():void=>{
    if(!this.resources)return;
    const wallet=$('wallet'),settings=$<HTMLButtonElement>('settings-resources');
    attr(wallet,'aria-disabled',String(!this.resourceAvailable(wallet)));
    wallet.tabIndex=this.resourceAvailable(wallet)?0:-1;
    settings.disabled=!this.resourceAvailable(settings);
    const pending=this.resourceIntent;
    if(!pending)return;
    const {meta,attempt}=this.session.state;
    if(!this.resourceAvailable(pending.opener)||pending.screen!==meta.screen||pending.attempt!==attempt.id){
      this.resourceIntent=undefined;
    }else if(!this.busy&&!this.session.writing){
      this.resourceIntent=undefined;
      this.resources.open(pending.opener);
      traceAndroidWindow('resourcesOpened',{opener:pending.opener.id,...this.resourceState()});
    }
  };
  private openAvatar():void {
    if(this.busy||this.saveFailed)return;const grid=$('avatar-grid');grid.replaceChildren();
    for(let i=0;i<16;i++){
      const button=document.createElement('button');button.type='button';button.dataset.avatar=String(i);
      button.setAttribute('aria-label',this.t(`Аватар ${i+1}`,`Avatar ${i+1}`));button.setAttribute('aria-pressed',String(i===(this.session.state.settings.avatarIndex??0)));
      button.append(leagueAvatar('portrait',i));button.onclick=()=>{
        if(this.busy||this.session.writing)return;
        this.run(async time=>{await this.session.update({avatarIndex:i},this.session.state.attempt.userPaused,time);return {committed:true};},()=>{this.closeAvatar();},()=>{const error=$('avatar-error');error.hidden=false;error.textContent=this.t('Не удалось сохранить. Повторите выбор.','Could not save. Choose again to retry.');});
      };grid.append(button);
    }
    $('avatar-error').hidden=true;this.blocker('modal',true);$<HTMLDialogElement>('avatar-dialog').showModal();
    navigationFocus(grid.querySelector<HTMLButtonElement>('[aria-pressed="true"]'));
  }
  private leaveModal():void{for(const id of ['end-run-dialog','pause-dialog','help-dialog']){const dialog=$<HTMLDialogElement>(id);if(dialog.open)dialog.close();}this.blocker('user',false);this.blocker('modal',false);$('restart-confirm').hidden=true;this.finishReadouts();this.board.clearSelection();window.scrollTo(0,0);}

  private requestEndRun():void {
    if (this.busy || this.saveFailed) return;
    const run=this.session.state.career.run;
    if (!run || run.status!=='active') { this.finishEndless(); return; }
    const score=quantity(this.language,run.score,'point');
    $('end-run-title').textContent=this.t(`Завершить забег с ${run.score} ${run.score%10===1&&run.score%100!==11?'очком':'очками'}?`, `End the run with ${score}?`);
    const dialog=$<HTMLDialogElement>('end-run-dialog');
    if (!dialog.open) dialog.showModal();
  }

  private keepPlayingEndless():void {
    if (this.busy) return;
    $<HTMLDialogElement>('end-run-dialog').close();
    this.resume();
  }

  private finishEndless():void {
    this.run(async time=>({committed:await this.session.endRun(time)}),()=>this.leaveModal());
  }
  private leaveWorkshop():void { this.navigate(this.session.state.meta.albumOrigin??'home'); }
  private leaveLeague():void { this.navigate(leagueBackScreen(this.session.state)); }
  private leagueGainTimer:ReturnType<typeof setTimeout>|undefined;
  private readonly leagueKeyboardBack=(event:KeyboardEvent):void=>{
    if(event.key!=='Escape'||event.defaultPrevented||this.session.state.meta.screen!=='league'||document.querySelector('dialog[open]'))return;
    if(this.onBack())event.preventDefault();
  };
  private openResultLeague():void {
    const save=this.session.state,origin=wonResultOrigin(save);
    if(!origin||save.meta.screen!=='play'||this.busy||this.blocked||this.session.writing||this.saveFailed)return;
    const seen=this.visibleDiscoveries()?.keys.includes('league')??false;
    this.run(async()=>({committed:await this.session.openLeagueFromResult(origin,seen)}),()=>{
      if(this.session.state.meta.screen!=='league')return;
      this.leaveModal();
      requestAnimationFrame(()=>navigationFocus($('deep-title')));
    });
  }
  private navigate(screen: MetaScreen, campaignHistory = false, today = false, raceSource?:RaceSource, calendarDay?:string): void {
    const from=this.session.state.meta.screen;
    if(this.busy||this.session.writing||this.saveFailed)return;
    if(from===screen){
      if(raceSource&&screen==='modes')this.raceBoardChoice=raceSource;
      return;
    }
    this.raceBoardChoice=undefined;
    if(from!=='play'&&from!=='album'&&from!=='league')this.tabScroll.set(from,$('hub').scrollTop);
    const discoveries=this.visibleDiscoveries();
    this.run(async time=>{
      await this.writeDiscoveries(discoveries);
      return {committed:await this.session.navigate(screen,time,undefined,today,'home',undefined,calendarDay)};
    },()=>{
      this.leaveModal();
      if(screen==='modes')this.raceBoardChoice=raceSource;
      requestAnimationFrame(()=>{
        if (campaignHistory) this.meta.openCampaignHistory();
        else if(screen==='play'){
          if(from==='league'&&this.session.state.result){
            $('result-body').scrollTop=0;
            const row=$('result-league-open');
            navigationFocus(row.hidden?$('result-title'):row);
          }else navigationFocus($('level'));
        }
        else if (screen==='album'||screen==='league') navigationFocus($('deep-title'));
        else {
          const back=(from==='album'||from==='league')&&(screen==='home'||screen==='profile');
          const focus=back ? $(leagueEnabled&&from==='league'?(screen==='home'?'home-league-open':'league-open'):(screen==='home'?'album-open':'profile-workshop')) : $(`tab-${screen}`);
          navigationFocus(focus);
        }
      });
    });
  }
  private visibleDiscoveries():{id:string;keys:DiscoveryKey[]}|undefined{
    const receipt=this.session.state.result;
    if(!receipt||$('result').hidden||document.hidden)return;
    const awards=$<HTMLDialogElement>('result-awards');
    const visibleRoot=awards.open?awards:$('result-body');
    const body=visibleRoot.getBoundingClientRect();
    const keys:DiscoveryKey[]=[];
    for(const node of visibleRoot.querySelectorAll<HTMLElement>('[data-discovery]')){
      const discovery=node.dataset.discovery as DiscoveryKey;
      if(!discoveryKeys.includes(discovery)||node.closest('[inert]')||!node.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))continue;
      const rect=node.getBoundingClientRect();
      if(rect.top>=Math.max(0,body.top)&&rect.bottom<=Math.min(innerHeight,body.bottom)+1)keys.push(discovery);
    }
    return keys.length?{id:receipt.id,keys}:undefined;
  }
  private async writeDiscoveries(discoveries:ReturnType<GameUi['visibleDiscoveries']>):Promise<void>{
    if(discoveries)await this.session.acknowledgeDiscovery(discoveries.id,discoveries.keys);
  }
  private saveVisibleDiscoveries():Promise<void>{return this.writeDiscoveries(this.visibleDiscoveries());}
  private focusCalendar(id?:string,fallback?:HTMLElement):void {
    requestAnimationFrame(()=>{
      if(this.session.state.meta.screen!=='calendar')return;
      const target=id?document.getElementById(id):fallback??document.getElementById('daily-play');
      const usable=target&&!(target instanceof HTMLButtonElement&&target.disabled);
      navigationFocus(usable?target:id?$('calendar-month'):$('tab-calendar'),{preventScroll:!!id||!usable});
    });
  }
  private selectDay(day:string,focus?:string):void {
    this.run(async()=>({committed:await this.session.selectDailyDay(day)}),()=>this.focusCalendar(focus));
  }
  private chooseNewGame(choice:NewGameChoice):void {
    if (this.busy||this.session.writing||this.saveFailed) return;
    const mode:Mode=choice==='campaign'||choice==='endless'?choice:'free';
    const save=this.session.state;
    const operation:OpenOperation=(replace,elapsed)=>this.session.newGame(choice,replace,elapsed);
    if(product.fullGame&&mode==='campaign'){
      this.open(operation,mode,true,()=>this.open((_,time)=>this.session.openCampaign(time),'campaign'));
      return;
    }
    const replacing=mode==='endless'?save.career.run?.status==='active':storedSlot(save,mode)?.attempt.status==='playing';
    if (!replacing&&save.attempt.status==='playing'&&save.meta.activeSlot!==mode) {
      this.requestReplacement(operation,mode,document.activeElement?.id||'new-game','park');
    } else this.open(operation,mode,true);
  }
  private openFreeTier(tier:Difficulty):void {
    this.open((replace,time)=>this.session.openFreeTier(tier,replace,time),'free',true,()=>this.resumeFree());
  }
  private resumeFree():void {
    this.open((_,time)=>this.session.resumeFree(time),'free');
  }
  private openFree(track: FreeTrack): void {
    this.open((replace,time) => this.session.openFreeTrack(track,replace,time), 'free');
  }
  private openOffer(offer: Offer, repeatCompleted = false): void {
    this.open((replace,time) => this.session.openOffer(offer,replace,time,repeatCompleted), offer.mode);
  }
  private takeRaceBoardChoice():RaceSource|undefined {
    const source=this.session.state.meta.screen==='modes'?this.raceBoardChoice:undefined;
    this.raceBoardChoice=undefined;
    return source;
  }
  private resumeRaceChoice(source:RaceSource|undefined):void {
    if(!source)return;
    const id=this.session.state.attempt.id;
    requestAnimationFrame(()=>{
      const save=this.session.state;
      if(!this.disposed&&save.meta.screen==='play'&&save.attempt.id===id&&raceAdmission(save)==='ready')
        this.race?.open(source,$('level'),true);
    });
  }
  private open(operation: OpenOperation, mode: Mode, newGame=false,resume?:()=>void): void {
    if(this.busy||this.session.writing||this.saveFailed)return;
    const raceSource=this.takeRaceBoardChoice();
    const triggerId = document.activeElement?.id || 'tab-modes';
    let result: OpenOutcome;
    this.run(async time => {
      result = await operation(false,time);
      return {committed: result === 'opened'};
    }, () => {
      if (result === 'confirm_replace') this.requestReplacement(operation,mode,triggerId,newGame?'new':'replace',resume,raceSource);
      else if (result === 'opened') { this.meta.closeChoice();this.leaveModal();this.resumeRaceChoice(raceSource); }
      else this.notice = 'unavailable';
    });
  }
  private requestReplacement(operation: OpenOperation, mode: Mode, triggerId: string, kind:'replace'|'park'|'new'='replace',resume?:()=>void,raceSource=this.takeRaceBoardChoice()): void {
    this.replacement = {operation, triggerId, recovery:false, restoreModes:this.meta.suspendChoice(),resume,raceSource};
    const score=this.session.state.career.run?.score ?? 0;
    const copy = kind==='park' ? [
      this.t('Открыть другую игру?','Open another game?'),
      this.t('Текущая партия останется в сохранении.','Your current board will stay saved.'),
    ] : mode==='endless' && kind==='new' ? [
      this.t('Начать новый забег?','Start a new run?'),
      this.t(`Текущий забег завершится. В рекорд пойдёт ${quantity(this.language,score,'point')}.`,
        `Your current run will end. Its ${quantity(this.language,score,'point')} will count toward the record.`),
    ] : [
      this.t('Начать новое поле?', 'Start a new board?'),
      this.t('Текущие ходы сбросятся', 'Current moves will be lost'),
    ];
    $('replace-title').textContent = copy[0]!;
    $('replace-description').textContent = copy[1]!;
    $('replace-error').hidden = $('replace-reload').hidden = true;
    $('keep-board').textContent=this.t('Оставить','Keep');
    $('replace-board').textContent = kind==='park' ? this.t('Открыть','Open')
      : mode==='endless' && kind==='new' ? this.t('Начать забег','Start run')
      : this.t('Заменить', 'Replace');
    this.blocker('replace', true);
    $<HTMLDialogElement>('replace-dialog').showModal();
    requestAnimationFrame(() => navigationFocus($('keep-board')));
  }
  private cancelReplacement(): void {
    if (this.busy || this.replacement?.recovery) return;
    this.finishReplacement(true);
  }
  private finishReplacement(restoreFocus: boolean): void {
    const replacement = this.replacement;
    if (!replacement) return;
    this.replacement = undefined;
    const dialog = $<HTMLDialogElement>('replace-dialog');
    if (dialog.open) dialog.close();
    this.blocker('replace', false);
    if (restoreFocus) {
      replacement.restoreModes?.(this.session.state);
      requestAnimationFrame(() => navigationFocus($(replacement.triggerId)??$('tab-modes')));
    }
  }
  private confirmReplacement(): void {
    const replacement = this.replacement;
    if (!replacement || replacement.recovery) return;
    let result: OpenOutcome;
    this.run(async time => {
      result = await replacement.operation(true,time);
      return {committed:result === 'opened'};
    }, () => {
      this.finishReplacement(result !== 'opened');
      if (result === 'opened') {
        this.leaveModal();
        requestAnimationFrame(() => navigationFocus($('level')));
        this.resumeRaceChoice(replacement.raceSource);
      } else this.notice = 'unavailable';
    }, error => {
      replacement.recovery = error instanceof RecoveryRequired;
      $('replace-error').hidden = false;
      $('replace-reload').hidden = !replacement.recovery;
      $('replace-board').textContent = this.t('Повторить', 'Retry');
      requestAnimationFrame(() => $(replacement.recovery ? 'replace-reload' : 'replace-board').focus());
    });
  }
  private syncNavigation():void{if(!this.ready)return;const next=this.session.state.meta.screen!=='play';if(next===this.navigationBlocked)return;this.navigationBlocked=next;this.blocker('navigation',next);}
  private nextResultKey():string{
    const {attempt,meta,result}=this.session.state;
    return meta.screen==='play'&&attempt.status==='won'&&result?JSON.stringify([attempt.id,result.id]):'';
  }
  private async nextWhenForeground():Promise<boolean>{
    const key=this.nextResultKey();
    if(!key)return false;
    return new Promise(resolve=>{
      this.cancelWaitingNext=()=>{this.nextTransition.cancel();this.cancelWaitingNext=undefined;resolve(false);};
      const ticket=this.nextTransition.request(key,resolve);
      const complete=()=>{
        if(this.nextResultKey()!==key){this.cancelWaitingNext?.();return;}
        this.nextTransition.complete(ticket);
        this.refreshForeground();
      };
      void this.ads!.beforeNext().then(complete,complete);
    });
  }
  private readonly refreshForeground=()=>{
    if(this.disposed)return;
    if(document.hidden||this.activityReasons.includes('native-background')||this.activityReasons.includes('window-blur'))this.ads?.cancelPreparingReward();
    this.syncBanner();
    const allowed=!document.hidden&&!this.saveFailed&&this.activityReasons.length===0&&!document.querySelector('dialog[open]');
    this.nextTransition.tryRun(this.nextResultKey(),allowed,resolve=>{
      this.cancelWaitingNext=undefined;resolve(true);
    });
    this.flushReminder();
  };

  private connectReminders():void {
    if(!this.reminders)return;
    const open=(entry:ReminderEntry|'legacy-daily')=>{
      if(this.disposed)return;
      this.pendingReminder=entry;
      this.flushReminder();
    };
    for(const event of ['dailyOpen','leagueOpen'] as const){
      void this.reminders.addListener(event,entry=>{
        if(entry?.kind)open(entry);
        else if(event==='dailyOpen')open('legacy-daily');
      }).then(handle=>{
        const remove=()=>{void handle.remove().catch(()=>undefined);};
        if(this.disposed)remove();
        else {const detach=this.detachReminder;this.detachReminder=()=>{detach();remove();};}
      }).catch(()=>undefined);
    }
    void this.reminders.initialEntry().then(value=>{if(value.entry)open(value.entry);else if(value.open)open('legacy-daily');}).catch(()=>undefined);
    void this.reminders.capabilities().then(value=>{
      if(value?.league&&!this.disposed){
        this.meta.leagueReminderChoice=choice=>this.chooseReminder('league',choice);
        this.render();
      }
    }).catch(()=>undefined);
  }

  private flushReminder():void {
    const entry=this.pendingReminder;
    if(!entry||!this.ready||this.disposed||this.busy||this.session.writing||this.saveFailed||document.hidden
      ||this.activityReasons.some(reason=>reason!=='navigation')||document.querySelector('dialog[open]')||this.board.hasGesture||this.board.hasPendingDrop)return;
    this.pendingReminder=undefined;
    const save=this.session.state,{meta,attempt}=save;
    const valid=()=>entry==='legacy-daily'||reminderEntryAllowed(this.session.state,entry);
    if(!valid())return;
    const league=entry!=='legacy-daily'&&entry.kind!=='daily';
    if(!league)this.session.measurements.emit(save,'reminder_open',meta.effectiveDay,{},'daily',null);
    const open=()=>{
      if(!valid())return;
      if(league){if(this.session.state.meta.screen!=='league')this.navigate('league');return;}
      if(this.session.state.meta.screen==='calendar')this.selectDay(entry==='legacy-daily'?this.session.state.meta.effectiveDay:entry.day);
      else this.navigate('calendar',false,true);
    };
    if(meta.screen==='play'&&attempt.status==='playing'&&(league||attempt.mode!=='daily'||attempt.dayKey!==meta.effectiveDay))this.meta.confirmReminderOpen(open,league);
    else open();
  }

  private chooseReminder(channel:ReminderChannel,choice:DailyReminderChoice):void {
    if(!this.reminders||this.activityReasons.some(reason=>reason!=='navigation')||document.hidden||this.saveFailed||document.querySelector('dialog[open]'))return;
    let confirmed=false;
    this.run(async()=>({committed:confirmed=await (channel==='daily'?this.session.chooseDailyReminder(choice):this.session.chooseLeagueReminder(choice))}),()=>{
      if(!confirmed||this.disposed)return;
      const save=this.session.state,day=save.meta.effectiveDay;
      if(channel==='daily')this.session.measurements.emit(save,'reminder_choice',day,{choice},'daily',null);
      if(choice!=='enabled'||document.hidden||this.activityReasons.some(reason=>reason!=='navigation'))return;
      this.blocker('notification-permission',true);
      void this.reminders!.requestPermission({channel}).then(({granted})=>{
        if(!this.disposed&&channel==='daily'&&typeof granted==='boolean')this.session.measurements.emit(save,'reminder_permission_status',day,{granted},'daily',null);
      }).catch(()=>undefined).finally(()=>{if(!this.disposed)this.blocker('notification-permission',false);});
    });
  }
  private reduced():boolean{return this.session.state.settings.reducedMotion||matchMedia('(prefers-reduced-motion: reduce)').matches;}
  private renderTime():void {
    const remaining=document.getElementById('league-remaining'),league=this.session.state.league;
    const nextWeek=document.getElementById('league-next-week-remaining');
    if(remaining||nextWeek){
      const now=Math.max(Date.now(),league?.lastSeenAt??0);
      const period=leaguePeriod(new Date(now).toISOString(),this.session.state.profile.timeZone);
      if(remaining)text(remaining,leagueTimeLeft((league?.active?.endAt??period.endAt)-now,this.language));
      if(nextWeek)text(nextWeek,leagueTimeLeft(period.endAt-now,this.language,true));
    }
    const a=this.session.state.attempt,node=$('play-time');
    const hidden=!this.session.state.settings.timerVisible||a.mode==='daily'||a.mode==='endless';
    if(node.hidden!==hidden)node.hidden=hidden;
    if(node.hidden)return;
    // Uncommitted presentation time can never subtract a confirmed checkpoint.
    const seconds=Math.floor(Math.max(a.elapsedPlaying,a.elapsedPlaying+this.elapsed));
    text(node,this.t("Время", "Time")+" "+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0"));
  }
  private tick():void{const now=performance.now();if(this.wasActive)this.elapsed+=(now-this.lastTime)/1000;this.lastTime=now;this.wasActive=this.ready&&!this.blocked&&!this.saveFailed&&this.session.state.meta.screen==='play'&&!this.session.state.attempt.userPaused&&this.session.state.attempt.status==='playing';}
  setReady():void{this.ready=true;this.feedback.prewarm();this.ads?.start();void this.review?.connect();this.syncNavigation();this.tick();this.render();this.connectReminders();if(this.session.state.meta.screen==='play'&&this.session.state.attempt.userPaused){this.showPause();}}
  feedbackReasons(reasons:readonly string[]):void{if([...reasons,...this.activityReasons].some(reason=>reason==='ad'||reason==='notification-permission'||reason==='review'))this.externalReviewAt=performance.now();this.activityReasons=reasons;this.feedback.setReasons(reasons);if(reasons.some(r=>!['user','modal','navigation','replace','resources','privacy'].includes(r))){this.raceBoardChoice=undefined;if(this.replacement)this.replacement.raceSource=undefined;this.buttonFeel.suspend();this.race?.clearVisuals();}if(product.adCommerce){this.syncResourceEntry();this.refreshForeground();}}
  private reviewSafe():boolean{
    const {meta,attempt,result}=this.session.state;
    return this.ready&&!this.disposed&&!this.blocked&&!this.busy&&!this.session.writing&&!this.saveFailed&&!document.hidden
      && meta.screen==='play'&&attempt.status==='won'&&result?.attemptId===attempt.id&&$('result').dataset.stage==='settled'
      && !document.querySelector('dialog[open]')&&performance.now()-this.externalReviewAt>=30_000;
  }
  activityChanged(blocked:boolean):void{this.tick();this.blocked=blocked;this.tick();if(blocked){this.board.suspend();this.finishReadouts();this.moveFeedback=undefined;this.freshRewardId=undefined;this.stopStart();queueMicrotask(()=>this.checkpoint());}this.render();}
  private updateRaceClock():void {
    const active=this.session.state.meta.starRace?.active;
    if(!active||!this.ready||this.busy||this.session.writing||this.saveFailed||this.board.hasGesture||this.board.hasPendingDrop)return;
    const at=this.session.raceTime();
    if(at-active.board.at<25_000&&!raceFrame(this.session.state,at)?.scores.includes(raceTarget))return;
    this.run(async time=>({committed:await this.session.updateStarRace(time)}),undefined,undefined,false,'checkpoint');
  }
  private trackRaceInvite():void {
    const save=this.session.state,result=save.result,button=document.querySelector<HTMLElement>('[data-race-invite]');
    if(!this.race||!result||!button||this.raceInviteResult===result.id||this.busy||this.session.writing||this.blocked||document.hidden
      ||$('result').dataset.stage!=='settled'||document.querySelector('dialog[open]')||!raceInvitation(save,this.session.raceSession))return;
    const rect=button.getBoundingClientRect(),body=$('result-body').getBoundingClientRect();
    if(!button.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})||rect.top<body.top||rect.bottom>Math.min(innerHeight,body.bottom)+1)return;
    this.raceInviteResult=result.id;
    this.run(async()=>({committed:await this.session.recordRaceInvitation()}),()=>{
      this.session.measurements.raceOffer(this.session.state,'result',result.id);
    },()=>{this.raceInviteResult=undefined;},false,'calendar');
  }
  private checkpoint():void{
    if(this.busy||this.board.hasGesture||!this.ready||this.saveFailed||this.elapsed<=0||this.session.state.attempt.status!=='playing')return;
    this.run(async time=>({committed:await this.session.checkpoint(time)}),undefined,undefined,false,'checkpoint');
  }
  private run(operation:(elapsed:number)=>Promise<{committed:boolean}>,after:()=>void=()=>{},onFailure?:(error:unknown)=>void,userIntent=true,background?:'checkpoint'|'calendar',placementCell?:number):void{
    if(this.busy||this.session.writing||this.activityReasons.some(reason=>reason==='review'||reason==='notification-permission'))return;
    const acknowledge=userIntent?this.buttonFeel.defer():undefined;
    const recovering=this.saveFailed;
    if(!background)this.finishReadouts();
    this.tick();const time=this.elapsed,before=this.session.state;
    this.busy=true;
    if(background&&$<HTMLDialogElement>('help-dialog').open)this.updateHelpPrice();
    if(!background){
      if(placementCell!==undefined||this.board.hasPendingDrop){
        if(placementCell!==undefined)this.board.beginPlacement(placementCell);
        for(const id of ['home','pause','help','undo','sort','return','submit','play-goals']){
          $<HTMLButtonElement>(id).disabled=true;
        }
      }else this.render();
    }
    this.retryAction=()=>this.run(operation,after,onFailure,userIntent,background,placementCell);
    void operation(time).then(result=>{
      if(result.committed){
        if(background!=='calendar')this.elapsed=Math.max(0,this.elapsed-time);
        const next=this.session.state;
        const attempt=next.attempt;
        if(next.meta.screen==='play'&&attempt.status==='playing'&&attempt.boardRevision===0&&attempt.id!==before.attempt.id
          && !Object.values(before.meta.inactive).some(slot=>slot.attempt.id===attempt.id))this.pendingStart=attempt.id;
      }
      this.saveFailed=false;$('save-error').hidden=true;this.retryAction=null;after();acknowledge?.(result.committed&&!this.pendingStart);
    }).catch(error=>{
      this.resourceIntent=undefined;
      acknowledge?.(false);
      if (onFailure) {this.retryAction=null;onFailure(error);return;}
      this.saveFailed=true;this.board.suspend();this.race?.close(true);this.race?.clearVisuals();
      for(const id of ['end-run-dialog','help-dialog','pause-dialog']){const dialog=$<HTMLDialogElement>(id);if(dialog.open)dialog.close();}
      this.blocker('modal',false);this.blocker('user',false);
      $('save-error-text').textContent=this.t("Не удалось подтвердить сохранение последнего действия.", "Could not confirm that the last action was saved.");$('save-error').hidden=false;$('save-error').scrollIntoView({block:'nearest'});
    }).finally(()=>{
      if(placementCell!==undefined)this.board.endPlacement();
      this.busy=false;this.syncNavigation();this.tick();
      if((background==='checkpoint'||background==='calendar'&&this.session.state===before)&&!recovering&&!this.saveFailed){
        this.renderTime();
        // A background save can finish while Help is open, without a full render.
        if($<HTMLDialogElement>('help-dialog').open)this.updateHelpPrice();
      }else this.render();
      if(!this.saveFailed&&this.session.state.meta.screen==='play'&&this.session.state.attempt.userPaused&&!$<HTMLDialogElement>('pause-dialog').open){this.showPause();}
      this.syncResourceEntry();if(this.blocked&&this.elapsed>0&&!this.retryAction)this.checkpoint();});
  }
  private command(action:BoardAction,metadata?:{commandId:string;expectedRevision:number}):void{
    if(this.blocked||this.busy||this.session.writing||this.saveFailed){
      if(this.board.hasPendingDrop)this.board.suspend();
      return;
    }
    this.board.cancel();
    this.board.clearSelection(false);
    const identity = metadata ?? {commandId:crypto.randomUUID(), expectedRevision:this.session.state.attempt.boardRevision};
    let committedFeedback: MoveFeedback | undefined;
    let sortUnchanged=false;
    let before = this.session.state;
    this.run(async time => {
      before = this.session.state;
      const result = await this.session.command(action, time, identity);
      sortUnchanged=action.type==='SortTray'&&result.outcome==='no_change';
      committedFeedback = acceptedFeedback(action,identity.commandId,before.attempt,this.session.state.attempt,result.outcome,result.cue);
      return {committed:result.outcome === 'applied'};
    }, () => {this.presentMove(committedFeedback,before);if(sortUnchanged)this.board.resetTrayPage();},
    undefined,true,undefined,action.type==='PlaceFromTray'?action.cellId:action.type==='MoveCell'?action.to:undefined);
  }

  private presentMove(move:MoveFeedback|undefined,before:Save):void {
    if(!move||this.disposed)return;
    if(move.cue==='win'){
      this.victory=victoryFeedback(before,this.session.state);
      const result=this.session.state.result;
      if(result&&result.id!==before.result?.id)this.review?.won(result.id);
      Object.assign(move.detail,this.victory?.detail);
      if(!this.blocked){this.freshRewardId=this.victory?.id;this.resultPresentation.prepare(before,this.session.state,this.victory?.quests??[]);}
    }
    if(!this.blocked){
      this.race?.accepted(this.session.lastRaceGain,before);
      this.moveFeedback=move;
      const points=this.session.lastLeagueGain;
      if(points&&this.session.state.attempt.status==='playing'){
        const notice=$('league-move-points');
        notice.dataset.attempt=this.session.state.attempt.id;
        notice.textContent=this.t(`Лига · +${points}`,`League · +${points}`);
        notice.hidden=false;
        clearTimeout(this.leagueGainTimer);
        this.leagueGainTimer=setTimeout(()=>notice.hidden=true,1400);
      }
    }
  }

  private finishReadouts():void {
    this.scoreReadout.finish();
    this.resultPresentation.finish();
    this.meta.finishLeagueMotion();
  }

  private stopStart():void {
    this.pendingStart=undefined;
    if(this.startFrame!==undefined)cancelAnimationFrame(this.startFrame);
    this.startFrame=undefined;
  }

  private playNewField(attemptId:string):void {
    if(this.pendingStart!==attemptId||this.busy||this.blocked||!this.ready)return;
    this.stopStart();
    this.startFrame=requestAnimationFrame(()=>{
      this.startFrame=requestAnimationFrame(()=>{
        this.startFrame=undefined;
        const {meta,attempt}=this.session.state;
        if(!this.disposed&&!this.blocked&&!this.saveFailed&&meta.screen==='play'
          &&attempt.id===attemptId&&attempt.boardRevision===0&&attempt.status==='playing')this.feedback.cue('start');
      });
    });
  }

  private cancelRestart():void {
    $('restart-confirm').hidden=true;
    delete $('pause-dialog').dataset.confirming;
    $('pause-title').textContent=this.t('Пауза','Pause');
    $('restart').focus();
  }

  private changeTheme(theme:Settings['theme']):void {
    this.run(async time=>{
      this.themeWritePending=true;
      try{
        await this.session.update({theme},this.session.state.attempt.userPaused,time);
        await this.windowPaint.prepare();
        return {committed:true};
      }finally{this.themeWritePending=false;}
    },()=>{
      this.render();
      this.windowPaint.finish();
    });
  }

  private showPause(): void {
    delete $('pause-dialog').dataset.confirming;
    const playing = this.session.state.meta.screen === 'play';
    $<HTMLDetailsElement>('settings-options').open = !playing;
    $<HTMLDetailsElement>('rules-options').open = false;
    $('rules-options').hidden = $('home-from-pause').hidden = $('restart').hidden = !playing;
    $('restart-confirm').hidden = true;
    this.blocker('user', true);
    $<HTMLDialogElement>('pause-dialog').showModal();
    $('pause-dialog').scrollTop=0;
  }

  private openPause(): void {
    if (this.busy || this.session.writing || this.saveFailed || $<HTMLDialogElement>('pause-dialog').open) return;
    this.windowPaint.coordinate(()=>{
      if (this.disposed || this.busy || this.session.writing || this.saveFailed || $<HTMLDialogElement>('pause-dialog').open) return;
      this.board.cancel();
      this.tick();
      this.showPause();
      if (this.session.state.meta.screen === 'play') {
        this.run(async time => { await this.session.update({}, true, time); return {committed:true}; });
      }
    });
  }

  private resume(): void {
    if (this.busy) return;
    const close = () => {
      $<HTMLDialogElement>('pause-dialog').close();
      this.blocker('user', false);
      $('restart-confirm').hidden = true;
    };
    if (this.session.state.meta.screen !== 'play') this.windowPaint.coordinate(close);
    else this.run(async time => { await this.session.update({}, false, time); await this.windowPaint.prepare(); return {committed:true}; }, ()=>{
      close();
      queueMicrotask(()=>this.windowPaint.finish());
    });
  }

  private openHelp(): void {
    const dialog=$<HTMLDialogElement>('help-dialog');
    if (dialog.open||this.busy||this.session.writing||this.saveFailed||this.session.state.attempt.status!=='playing') return;
    this.releaseHelpTouch(false);
    this.helpSnapshot=undefined;
    this.helpTarget=this.board.selectedCell();
    this.helpError='';
    this.board.cancel();
    this.tick();
    this.blocker('modal',true);
    dialog.showModal();
    navigationFocus($('close-help'));
    $('help-content').scrollTop=0;
    this.updateHelpPrice();
  }

  private helpMatches(snapshot:ExplainPreparation['snapshot']|undefined):boolean {
    const {attempt}=this.session.state;
    return snapshot?.attemptId===attempt.id&&snapshot.puzzleId===attempt.puzzleId&&snapshot.boardRevision===attempt.boardRevision;
  }

  private releaseHelpTouch(publish=true):void {
    clearTimeout(this.helpTouchTimer);this.helpTouchTimer=undefined;this.helpPointer=undefined;
    const pending=this.helpProofPublish;this.helpProofPublish=undefined;
    if(publish){pending?.();if($<HTMLDialogElement>('help-dialog').open)this.updateHelpPrice();}
  }

  private cancelHelpPreparation():void {
    if(this.helpProofTimeout!==undefined)clearTimeout(this.helpProofTimeout);
    this.helpProofTimeout=undefined;
    const worker=this.helpWorker;
    this.helpWorker=undefined;
    if(worker){
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      worker.terminate();
    }
  }

  private prepareHelpSheet():void {
    if(this.helpMatches(this.helpSnapshot))return;
    this.cancelHelpPreparation();
    const {id:attemptId,puzzleId,boardRevision}=this.session.state.attempt;
    const snapshot={attemptId,puzzleId,boardRevision};
    this.helpSnapshot=snapshot;
    this.revealPlan=this.session.prepareHelp('reveal',this.helpTarget);
    this.helpProofFailed=false;
    if(this.helpMatches(this.explanation?.snapshot))return;
    this.explanation=null;
    // Direct Reveal is independent. Proof search must not block Android's input thread.
    const current=()=>!this.disposed&&$<HTMLDialogElement>('help-dialog').open
      &&this.helpSnapshot===snapshot&&this.helpMatches(snapshot);
    try{
      const worker=new Worker(new URL('../help/hintProofWorker.ts',import.meta.url),{type:'module'});
      this.helpWorker=worker;
      const settle=(result:ExplainPreparation|null)=>{
        if(this.helpWorker!==worker)return;
        this.cancelHelpPreparation();
        const publish=()=>{
          if(!current())return;
          if(result&&this.helpMatches(result.snapshot))this.explanation=result;
          else this.helpProofFailed=true;
          this.updateHelpPrice();
        };
        if(this.helpPointer!==undefined)this.helpProofPublish=publish;else publish();
      };
      worker.onmessage=(event:MessageEvent<ExplainPreparation>)=>settle(event.data);
      worker.onerror=event=>{event.preventDefault();settle(null);};
      worker.onmessageerror=()=>settle(null);
      this.helpProofTimeout=setTimeout(()=>settle(null),8000);
      worker.postMessage({puzzle:getPuzzle(puzzleId),attempt:this.session.state.attempt});
    }catch{
      this.cancelHelpPreparation();
      this.helpProofFailed=true;
    }
  }

  private updateHelpPrice():void {
    if(this.helpPointer!==undefined&&!this.busy&&!this.session.writing&&!this.saveFailed)return;
    this.prepareHelpSheet();
    const {profile,attempt,career}=this.session.state;
    const {costCredits,costCoins,missingCoins}=hintPayment(profile);
    const price=costCredits||costCoins;
    const currency=costCredits?'hint':'coin';
    const priceLabel=costCredits?quantity(this.language,costCredits,'credit'):quantity(this.language,costCoins,'coin');
    for(const [id,amount,label] of [
      ['help-coins',profile.coins,quantity(this.language,profile.coins,'coin')],
      ['help-credits',profile.hintCredits,quantity(this.language,profile.hintCredits,'credit')],
      ['help-price',price,priceLabel],
      ['reveal-price',price,priceLabel],
      ['explain-price',price,priceLabel],
    ] as const){
      text($(id).querySelector('[data-amount]')!,String(amount));
      attr($(id),'aria-label',label);
    }
    for(const id of ['help-price','reveal-price','explain-price']){
      const icon=$(id).querySelector('img')!;
      if(!icon.classList.contains('icon-'+currency))icon.replaceWith(menuIcon(currency));
    }
    const shortage=$('help-shortage');
    shortage.hidden=!missingCoins;
    text(shortage,missingCoins?missingCoinsLabel(this.language,missingCoins):'');
    const impact=$('help-impact');
    impact.hidden=attempt.mode!=='endless'||career.run?.assisted===true;
    text(impact,impact.hidden?'':this.t('Забег попадёт в рекорды с помощью','This run will count toward assisted records'));

    const outcome=this.explanation?.outcome;
    const neutral=attempt.mode==='endless';
    const fallback=!neutral&&outcome!=='ready';
    const primary=$<HTMLButtonElement>('apply-help');
    const secondary=$<HTMLButtonElement>('reveal');
    const unavailable=this.busy||this.session.writing||this.saveFailed||missingCoins>0;
    primary.dataset.helpKind=fallback?'reveal':'explain';
    primary.disabled=unavailable||!(fallback?this.revealPlan:outcome==='ready');
    secondary.hidden=fallback;
    secondary.disabled=unavailable||fallback||!this.revealPlan;
    const manual=$<HTMLButtonElement>('explain-manually');
    manual.hidden=neutral||outcome!=='ready'||this.session.state.league?.active?.policy.version!=='league-lab-4';
    manual.disabled=unavailable||manual.hidden;
    attr(manual,'aria-label',this.t('Объяснить без постановки','Explain without placing')+' · '+priceLabel);
    const dialog=$<HTMLDialogElement>('help-dialog');
    dialog.classList.toggle('help-short',missingCoins>0);
    const revealLabel=this.t('Только поставить','Only place');
    const actionLabel=fallback?this.t('Поставить число','Place a number'):this.t('Поставить и объяснить','Place and explain');
    text(secondary.querySelector('span')!,revealLabel);
    text($('help-action'),actionLabel);
    attr(primary,'aria-label',actionLabel+' · '+priceLabel);
    attr(secondary,'aria-label',revealLabel+' · '+priceLabel);
    const description=this.helpError||(this.helpProofFailed?this.t('Не удалось подготовить объяснение','Could not prepare an explanation'):!outcome?this.t('Ищем ход…','Looking for a move…')
      :outcome==='ready'?''
      :neutral?this.t('Нет доступной подсказки','No hint available')
      :outcome==='incompatible_position'?this.t('Проверьте числа на поле','Check the numbers on the board')
      :this.revealPlan?this.t('Не нашли объяснение','No explanation found'):this.t('Нет доступной подсказки','No hint available'));
    $('help-description').hidden=!description;
    text($('help-description'),description);
    const count=neutral?0:this.revealPlan?.returns.length??0;
    $('help-warning').hidden=!count;
    text($('help-warning'),count?this.t(
      count===1?'При раскрытии одна фишка вернётся в лоток.':`При раскрытии фишки вернутся в лоток (${count}).`,
      count===1?'Revealing returns one tile to the tray.':`Revealing returns ${count} tiles to the tray.`,
    ):'');
  }

  private closeHelp():void {
    if(this.busy)return;
    this.cancelHelpPreparation();
    this.ads?.dismissRewardStatus('hint');
    $<HTMLDialogElement>('help-dialog').close();
    this.blocker('modal',false);
  }

  private showAppliedExplanation(puzzle:Puzzle,plan:HintPlan):void {
    const {cellId,value,evidence:assignmentEvidence}=plan.assignments[0]!;
    const evidence=assignmentEvidence.map(e=>e.equationIndex);
    if(plan.kind==='reveal'){
      this.board.explain(this.t('Число поставлено','Number placed'),[],cellId);
      return;
    }
    if(plan.proof){
      const support=plan.proof.steps.flatMap(step=>step.type==='equation'?[step.equationIndex]
        :step.type==='exclude'?step.reductions.flatMap(reduction=>reduction.type==='equation'?[reduction.equationIndex]:[]):[]);
      const rejection=[...plan.proof.steps].reverse().find(step=>step.type==='exclude');
      const inventory=[...plan.proof.steps].reverse().find(step=>step.type==='inventory');
      const contradiction=rejection?.contradiction;
      const direct=support.filter(index=>puzzle.equations[index]!.cells.includes(cellId));
      const shown=[...new Set(contradiction?.type==='equation'?[contradiction.equationIndex]:[...direct,...support.slice(-2)])].slice(0,3);
      const rejectedCell=rejection?puzzle.cells.find(cell=>cell.id===rejection.cellId):undefined;
      const details=contradiction?.type==='equation'&&rejectedCell
        ?this.t(`Если поставить ${rejection!.value} в строку ${rejectedCell.y+1}, столбец ${rejectedCell.x+1}, выделенное равенство не сойдётся.`,
          `Using ${rejection!.value} at row ${rejectedCell.y+1}, column ${rejectedCell.x+1} makes the highlighted equation impossible.`)
        :contradiction?.type==='inventory'||inventory
          ?this.t('Равенства и количество фишек исключают другие варианты.','The equations and the number of available tiles rule out the other choices.')
          :this.t('Проверка выделенных равенств исключает другие варианты.','Checking the highlighted equations rules out the other choices.');
      this.board.explain(this.t(`Здесь подходит только ${value}`,`Only ${value} fits here`),shown,cellId,details);
      return;
    }
    const message=plan.rule==='intersection'
      ? this.t(`В обоих примерах подходит только ${value}`,`Only ${value} fits both equations`)
      : equationText(puzzle,this.session.state.attempt,evidence[0]??0);
    this.board.explain(message,evidence,cellId);
  }

  private applyHelp(reveal:boolean,manual=false):void {
    if(this.busy||this.session.writing||this.saveFailed||!$<HTMLDialogElement>('help-dialog').open||!this.helpMatches(this.helpSnapshot))return;
    const action=$<HTMLButtonElement>(manual?'explain-manually':reveal?'reveal':'apply-help');
    if(action.disabled)return;
    const prepared=this.explanation;
    const plan=reveal||action.dataset.helpKind==='reveal'?this.revealPlan:prepared?.outcome==='ready'?prepared.plan:null;
    if(!plan){
      this.helpError=this.t('Нет доступной подсказки','No hint available');
      this.updateHelpPrice();
      return;
    }
    if(hintPayment(this.session.state.profile).missingCoins>0)return;
    const operation=crypto.randomUUID();
    let applied=false;
    let before=this.session.state;
    this.run(async time=>{
      before=this.session.state;
      const result=await this.session.help(plan.kind,operation,plan.boardRevision,plan,time,manual);
      applied=result.outcome==='applied';
      if(!applied)this.helpError=result.outcome==='insufficient_resource'
        ?this.t('Не хватает монет','You need more coins')
        :this.t('Ход недоступен. Проверьте поле.','This move is unavailable. Check the board.');
      return {committed:this.session.state.revision!==before.revision};
    },()=>{
      if(!applied)return;
      const attempt=this.session.state.attempt;
      const puzzle=getPuzzle(attempt.puzzleId);
      this.ads?.dismissRewardStatus('hint');
      $<HTMLDialogElement>('help-dialog').close();
      this.blocker('modal',false);
      this.showAppliedExplanation(puzzle,plan);
      if(manual)return;
      this.presentMove(acceptedFeedback({type:'Help',cellId:plan.assignments[0]!.cellId},operation,before.attempt,attempt,'applied',
        attempt.status==='won'?'win':attempt.mode==='endless'?'place':'right'),before);
    });
  }
  showRecoveryNotice():void {this.notice='recovered';this.render();}
  analyticsReady():void {this.session.measureRaceRestore();this.ads?.watchMeasurements();this.measurePresented();}
  private measurementFrame:number|undefined;
  private measurePresented():void {
    const measurement=this.session.measurements;
    if(!this.ready||!measurement.enabled||this.measurementFrame!==undefined)return;
    this.measurementFrame=requestAnimationFrame(()=>{
      this.measurementFrame=undefined;
      if(this.disposed||document.hidden||!this.ready)return;
      const save=this.session.state,surface=save.meta.screen;
      const daily=surface==='home'?document.getElementById('daily-primary'):surface==='calendar'?document.getElementById('daily-play'):null;
      if(daily&&save.profile.solvedIds.length>=config.unlockProposal.dailyAfterNewWins&&!(daily as HTMLButtonElement).disabled&&daily.checkVisibility({checkVisibilityCSS:true,checkOpacity:true})){
        const day=surface==='calendar'?document.querySelector<HTMLElement>('.daily-selection')?.dataset.day??save.meta.effectiveDay:save.meta.effectiveDay;
        measurement.dailyOffered(save,surface as 'home'|'calendar',day);
      }
      if(surface!=='play')return;
      const available=!this.busy&&!this.session.writing&&!this.blocked&&!this.saveFailed&&!this.pendingStart&&!save.attempt.userPaused&&!document.querySelector('dialog[open]');
      if(available)measurement.playable(save);
      measurement.input(save,available);
    });
  }
  private syncBanner():void {
    if(!this.ads||this.disposed)return;
    const {attempt,meta}=this.session.state;
    const visible=product.adCommerce
      ? !document.hidden&&this.activityReasons.every(reason=>reason==='navigation')&&!document.querySelector('dialog[open]')
      : !this.blocked&&meta.screen==='play'&&attempt.status==='playing';
    this.ads.updateBanner(this.ready&&!this.saveFailed&&visible);
  }
  private readonly refreshResultAds=()=>{this.renderAds();this.review?.consider();};
  private renderAds():void {
    if(this.disposed)return;const s=this.session.state,a=s.attempt;
    this.resources?.render();
    this.syncBanner();
    for(const [id,kind,ru,en] of [
      ['ad-hint','hint','+1 подсказка за видео','+1 hint for watching'],
      ['ad-continue','continue','Ещё одна жизнь за видео','Watch for one extra life'],
    ] as const){
      const button=$<HTMLButtonElement>(id);
      const label=kind==='hint'?$('ad-hint-label'):button;
      text(label,this.t(ru,en));
      const eligible=s.meta.screen==='play'&&(kind==='hint'?a.status==='playing':a.mode==='daily'&&a.status==='out-of-lives'&&!s.ads.continued[a.id]);
      const available=this.ads?.rewardAvailable(kind)??false;
      button.hidden=!available&&!(product.adCommerce&&eligible&&this.ads?.supportsReward(kind));
      button.disabled=!available||this.busy||this.session.writing||this.saveFailed;
      if(product.adCommerce&&eligible&&!available)text(label,this.t(ru+' · недоступно',en+' · unavailable'));
    }
    if($<HTMLDialogElement>('help-dialog').open)this.updateHelpPrice();
    const adStatus=$('ad-hint-status'),rewardStatus=this.ads?.rewardStatus('hint');
    adStatus.hidden=!rewardStatus;
    adStatus.textContent=rewardStatus==='earned'?this.t('Подсказка получена.','Hint received.')
      :rewardStatus==='pending'?this.t('Проверяем награду.','Checking your reward.')
      :rewardStatus==='cancelled'?this.t('Видео закрыто без награды.','The video closed without a reward.')
      :rewardStatus?this.t('Видео недоступно.','Video is unavailable.'):'';
    if(winBonusCandidate){
      const button=$<HTMLButtonElement>('win-rv-bonus'),offer=winBonusOffer(s);
      const claimed=product.adCommerce&&Object.values(s.ads.requests).find(entry=>entry.settlement==='earned'&&entry.request.win?.resultId===s.result?.id&&entry.request.win);
      const available=this.ads?.rewardAvailable('win-bonus')??false;
      const showOffer=offer&&(available||product.adCommerce&&this.ads?.supportsReward('win-bonus'));
      button.hidden=!showOffer&&!claimed;
      button.disabled=!available||!!claimed||this.busy||this.session.writing||this.saveFailed||this.blocked||
        !this.reduced()&&this.resultPresentation.ownsVisuals(s,this.language);
      const caption=button.querySelector<HTMLElement>('[data-bonus-caption]')!;
      if(claimed)text(caption,this.t('Бонус получен','Bonus claimed'));
      else if(!available)text(caption,this.t('Видео пока недоступно','Video unavailable'));
      else if(offer)text(caption,this.t(`Видео · +${quantity(this.language,offer.delta,'coin')}`,`Video · +${quantity(this.language,offer.delta,'coin')}`));
    }
  }
  render():void{if(this.disposed)return;this.measurePresented();
    const s=this.session.state,a=s.attempt,p=getPuzzle(a.puzzleId),settings=s.settings;
    if(this.renderedLanguage!==this.language){
      this.renderedLanguage=this.language;
      localizeDocument(this.language);
      $('return').setAttribute('aria-label',this.t('Вернуть выбранное число в лоток','Return the selected number to the tray'));
      this.board.clearSelection();
    }
    const language=$<HTMLSelectElement>('language');if(!this.busy)language.value=this.language;language.disabled=this.busy;
    this.renderTime();
    $('storage-note').textContent=this.notice==='recovered'
      ?this.t('Восстановлено последнее исправное сохранение.','Restored the last good save.')
      :this.notice==='unavailable'
        ?this.t('Это поле сейчас недоступно. Выберите открытый режим или дату.','This board is unavailable. Choose an unlocked mode or date.')
        :'';
    this.renderAds();
    const workshop = settings.theme === 'dark';
    const themeChanged=!this.themeWritePending&&this.renderedDark!==workshop;
    if(themeChanged){
      this.renderedDark=workshop;
      document.body.classList.toggle('dark', workshop);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', workshop ? '#263143' : '#ffffff');
    }
    document.body.classList.toggle('calm',this.reduced());
    if(!this.resultPresentation.ownsVisuals(s,this.language))writeHudVisual(s.profile,this.language);
    const walletBalance=quantity(this.language,s.profile.coins,'coin');
    attr($('wallet'),'aria-label',product.adCommerce?this.t('Ресурсы · ','Resources · ')+walletBalance:walletBalance);
    const resources=document.getElementById('settings-resources');
    if(resources)text(resources,this.t('Ресурсы','Resources'));
    attr($('rank'),'aria-label',this.t(`Ранг ${s.profile.rank}. ${s.profile.xp} из ${rankThreshold(s.profile.rank)} опыта`,`Rank ${s.profile.rank}. ${s.profile.xp} of ${rankThreshold(s.profile.rank)} XP`));
    const threshold=rankThreshold(s.profile.rank),xp=$('xp');
    attr(xp,'aria-valuemin','0');attr(xp,'aria-valuemax',String(threshold));attr(xp,'aria-valuenow',String(s.profile.xp));attr(xp,'aria-valuetext',this.t(`${s.profile.xp} из ${threshold} опыта`,`${s.profile.xp} of ${threshold} XP`));
    const avatar=$('avatar-current');if(avatar.dataset.index!==String(settings.avatarIndex??0)){avatar.dataset.index=String(settings.avatarIndex??0);avatar.replaceChildren(leagueAvatar('self',settings.avatarIndex??0));}
    const playing = s.meta.screen === 'play';
    document.body.classList.toggle('in-play', playing);
    document.body.classList.toggle('in-hub', !playing);
    $('play-screen').hidden = !playing;
    $('play-screen').classList.toggle('is-solving', playing && (a.status === 'playing'||a.status === 'won') && !this.saveFailed);
    $('level').hidden = !playing;
    const hub=$('hub'),previousScreen=hub.dataset.screen;
    const previousScroll=hub.scrollTop;
    this.meta.render(s, this.busy || this.session.writing || this.saveFailed);
    if(!playing){
      const screen=s.meta.screen;
      const position=previousScreen===screen?previousScroll:screen==='league'||screen==='album'?0:this.tabScroll.get(screen as RootScreen)??0;
      if(hub.scrollTop!==position)hub.scrollTop=position;
    }
    if(this.ready&&!this.busy&&!document.hidden&&!document.querySelector('dialog[open]')&&s.meta.screen==='league'){const medal=this.session.takeLeagueMedalReveal();if(medal)this.meta.revealLeagueMedal(medal);}
    const insideAlbum=s.meta.screen==='album',insideLeague=s.meta.screen==='league';
    const deepTitle=$('deep-title');
    deepTitle.hidden=!insideAlbum&&!insideLeague;
    deepTitle.textContent=insideLeague?this.t('Лига','League'):insideAlbum?this.t('Мастерская','Workshop'):'';
    $('home').setAttribute('aria-label',playing||insideAlbum||insideLeague?this.t('Назад','Back'):this.t('Crossmath — на главную','Crossmath — Home'));
    const tabBar=$('root-tabs');
    tabBar.hidden=playing||s.meta.screen==='album';
    for(const screen of rootScreens) {
      const tab=$<HTMLButtonElement>(`tab-${screen}`);
      tab.disabled=this.busy||this.session.writing||this.saveFailed;
      if (s.meta.screen===screen||insideLeague&&screen==='profile') tab.setAttribute('aria-current','page');
      else tab.removeAttribute('aria-current');
    }
    const pauseLabel = playing ? this.t('Пауза', 'Pause') : this.t('Настройки', 'Settings');
    $('pause-title').textContent = $('pause-dialog').dataset.confirming==='restart'?(a.mode==='endless'?this.t('Начать новый забег?','Start a new run?'):this.t('Начать заново?','Restart?')):pauseLabel;
    $('resume').textContent = playing ? this.t('Продолжить', 'Continue') : this.t('Готово', 'Done');
    $('pause-label').textContent = pauseLabel;
    $('pause').setAttribute('aria-label', pauseLabel);
    const band=difficultyLabel(p.difficulty,this.language);
    const level=campaignLevel(s,p.puzzleId);
    const planned=!!s.campaignExpansion||s.campaignPlan&&'ids' in s.campaignPlan;
    const run = s.career.run;
    $('level').textContent = a.mode === 'daily' ? dailyName(this.language)
      : a.mode === 'free' ? a.freeTrack&&!product.fullGame ? trackName(this.language, a.freeTrack) : this.t('Свободная игра', 'Free Play')
      : a.mode === 'endless' ? this.t(`Этап ${(a.stageId ?? 0) + 1}`, `Stage ${(a.stageId ?? 0) + 1}`)
      : this.t(`Поле ${level}`, `Board ${level}`);
    $('level').setAttribute('aria-description', a.mode === 'daily' ? a.dayKey ?? '' : band);
    const formattedDate=a.mode==='daily'&&a.dayKey?humanDate(a.dayKey,this.language):undefined;
    for (const id of ['pause-date','help-date']) {
      const node=$(id);node.hidden=a.mode!=='daily'||!a.dayKey||!playing;
      if(!node.hidden&&node.dataset.day!==`${a.dayKey}:${this.language}`){node.replaceChildren(dateTicket(a.dayKey!,this.language,true));node.dataset.day=`${a.dayKey}:${this.language}`;}
    }
    const context=$('play-context');context.hidden=a.mode!=='daily'&&a.mode!=='free'&&!(planned&&a.mode==='campaign');
    if(a.mode==='campaign'&&planned)context.dataset.difficulty=p.difficulty;else delete context.dataset.difficulty;
    if(a.mode==='daily'&&a.dayKey){
      const key=`${a.dayKey}:${this.language}`;
      if(context.dataset.ticket!==key){context.replaceChildren(dateTicket(a.dayKey,this.language,true));context.dataset.ticket=key;}
    }else{delete context.dataset.ticket;text(context,band);}
    const move = this.busy || this.blocked ? undefined : this.moveFeedback;
    if(move)this.moveFeedback=undefined;
    this.board.update(p, a, move);
    const goalChip=$<HTMLButtonElement>('play-goals');
    goalChip.hidden=!product.fullGame||!playing||a.status!=='playing'||!s.meta.quests;
    goalChip.disabled=this.busy||this.session.writing||this.blocked||this.saveFailed;
    if(!goalChip.hidden){
      const paid=s.meta.quests!.slots.filter(slot=>slot.paid).length;
      text($('play-goals-progress'),this.t(`Зад. ${paid}/3`,`Goals ${paid}/3`));
      attr(goalChip,'aria-label',this.t(`Задания дня · ${paid} из 3`,`Daily goals · ${paid} of 3`));
    }
    $('lives').hidden = a.mode !== 'daily' && a.mode !== 'endless';
    const icons = $('life-icons');
    if (icons.dataset.lives !== String(a.lives)) {
      const remaining = document.createElement('span');
      remaining.textContent = '♡'.repeat(config.dailyLives - a.lives);
      icons.replaceChildren(...Array.from({length:a.lives}, () => menuIcon('life-full')),remaining);
      icons.dataset.lives = String(a.lives);
    }
    $('life-count').textContent = this.t(`Жизни ${a.lives}/3`, `Lives ${a.lives}/3`);
    $('run-status').hidden = a.mode !== 'endless';
    const leagueGain=$('league-move-points');
    if(!playing||a.status!=='playing'||leagueGain.dataset.attempt!==a.id)leagueGain.hidden=true;
    const freshReward = s.result?.id !== undefined && this.freshRewardId === s.result.id && !this.busy && !this.blocked;
    const score = (value:number) => `${this.t('Очки', 'Score')} ${value}`;
    this.scoreReadout.update(`${this.language}:${run?.id}:${run?.score}`,run ? score(run.score) : '',
      undefined);
    $('run-kind').hidden = a.mode !== 'endless' || !run?.assisted;
    $('run-kind').textContent = this.t('С помощью', 'Assisted');
    $('submit').hidden=a.mode!=='endless'||a.status!=='playing';$<HTMLButtonElement>('submit').disabled=this.busy||this.blocked||this.saveFailed||Object.keys(a.placements).length!==p.tray.length||run?.status!=='active';
    const canRetry = this.session.canRestart();
    $('defeat').hidden=a.status!=='out-of-lives';$('defeat-detail').textContent=canRetry?this.t("Можно бесплатно начать эту дату заново.", "Retry this date for free."):this.t("Эта дата вышла из архива. Выберите другую дату в календаре.", "This date is outside the archive. Choose another date in the calendar.");
    if (formattedDate && a.status==='out-of-lives') $('defeat-detail').prepend(dateTicket(a.dayKey!,this.language,true));
    $('retry-daily').hidden = !canRetry;
    $<HTMLButtonElement>('retry-daily').disabled = this.busy || this.saveFailed;
    $('defeat-calendar').hidden = a.mode!=='daily';
    $<HTMLButtonElement>('defeat-calendar').disabled = this.busy || this.saveFailed;
    if(a.mode==='endless')$('defeat-detail').textContent=this.t(`В забеге ${run?.score??0} очков. Сохраните итог или начните новый забег бесплатно.`, `Run score: ${run?.score??0}. Save your result or start a new run for free.`);$('retry-daily').textContent=a.mode==='endless'?this.t("Новый забег · бесплатно", "New run · free"):this.t("Начать заново · бесплатно", "Restart · free");$('finish-run').hidden=a.mode!=='endless';$<HTMLButtonElement>('finish-run').disabled=this.busy||this.saveFailed;
    const unavailable=this.busy||this.session.writing||this.blocked||this.saveFailed||a.status!=='playing';for(const id of ['help','sort'])$<HTMLButtonElement>(id).disabled=unavailable;$<HTMLButtonElement>('undo').disabled=unavailable||!a.history.length;
    const result = $('result');
    const showResult = playing && !!s.result && !this.saveFailed && (!this.busy || !result.hidden);
    result.hidden = !showResult;
    const dailyBonus=$('result-league-daily-bonus');
    dailyBonus.hidden=!showResult||!s.result?.league?.dailyBonus;
    if(!dailyBonus.hidden){
      const total=s.result?.league?.points;
      text(dailyBonus,this.t(`Лига · +7 за сегодняшнюю задачу · всего +${total}`,`League · +7 for Today’s Daily · +${total} total`));
    }
    if (!showResult) { this.meta.hideResultAwards(); }
    if (showResult && s.result) {
      const reward = s.result;
      const endless = a.mode === 'endless';
      const campaignStatus = campaignResultStatus(s);
      const campaignClosed = campaignStatus !== null;
      const finished = campaignStatus === 'finish';
      const next = $<HTMLButtonElement>('next');
      const resultHome = $<HTMLButtonElement>('result-home');
      const resultMain=$<HTMLButtonElement>('result-main');
      const replay = $<HTMLButtonElement>('result-replay');
      $('result-title').textContent=finished?this.t('Маршрут пройден','Campaign complete'):this.t('Отлично!','Well done!');
      $('result-subtitle').textContent=campaignStatus==='complete'?this.t('Кампания завершена','Campaign completed')
        :campaignStatus==='replay'?this.t(`Поле ${level} решено повторно`,`Board ${level} solved again`)
        :endless?this.t('Этап пройден','Stage cleared')
        :a.mode==='daily'?(s.result?.dailyStreakCount?this.t(`Задача дня · серия ${quantity(this.language,s.result.dailyStreakCount,'day')}`,`Daily · ${s.result.dailyStreakCount}-day streak`):(formattedDate??this.t('Задача дня решена','Daily challenge solved')))
        :a.mode==='campaign'?this.t(`Поле ${level} пройдено`,`Board ${level} complete`):product.fullGame&&a.mode==='free'?`${this.t('Поле решено','Board solved')} · ${band}`:this.t('Поле решено','Board solved');
      const previous=a.history.at(-1);
      const lastEquation=previous?evaluate(p,previous).findIndex(state=>state!=='valid'):-1;
      text($('result-equation'),equationText(p,a,Math.max(0,lastEquation)));
      const nextPosition=s.profile.campaignCursor+1;
      const nextLabel = a.mode === 'daily' ? this.t('В календарь', 'Back to calendar')
        : endless ? this.t('Следующий этап', 'Next stage')
        : a.mode==='campaign' && !campaignClosed && nextPosition>level+1
          ? this.t(`Продолжить кампанию · Поле ${nextPosition}`,`Continue campaign · Board ${nextPosition}`)
          : this.t('Следующее поле', 'Next board');
      const nextId=a.mode==='campaign'&&!campaignClosed&&planned?campaignRoute(s)[nextPosition-1]:undefined;
      const nextDetail=$('next-board-detail');
      nextDetail.hidden=!nextId;
      if(nextId){
        const tier=getPuzzle(nextId).difficulty;
        next.dataset.nextDifficulty=tier;
        text(nextDetail,this.t(`Поле ${nextPosition}`,`Board ${nextPosition}`)+` · ${difficultyLabel(tier,this.language)}`);
      }else{
        delete next.dataset.nextDifficulty;
        text(nextDetail,'');
      }
      text($('next-label'),nextId?this.t('Следующее поле','Next board'):nextLabel);
      attr(next,'aria-label',$('next-label').textContent!);
      next.hidden = campaignClosed;
      next.disabled = this.busy || this.blocked || this.session.writing || a.userPaused || (endless && run?.status !== 'active');
      resultHome.textContent = finished ? this.t('На главную', 'Home') : this.t('Пройденные поля', 'Completed boards');
      resultHome.hidden = !campaignClosed;
      resultMain.hidden=finished;
      resultMain.disabled=this.busy;
      resultHome.disabled = this.busy;
      replay.disabled = this.busy || !this.session.canRestart();
      replay.hidden = endless;
      if(freshReward)this.freshRewardId=undefined;
      this.meta.renderResult(s,this.busy||this.blocked||this.saveFailed);
    }
    // Keep the native input's pending intent while persistence owns the writer.
    // The settled render adopts durable state, including reverting a failed change.
    for(const [id,key] of [['sound','sound'],['vibration','vibration'],['theme','theme'],['reduced','reducedMotion'],['timer-visible','timerVisible']] as const){const input=$<HTMLInputElement>(id);if(!this.busy)input.checked=key==='theme'?settings.theme==='dark':settings[key];input.disabled=this.busy;}
    for(const id of ['resume','restart','restart-yes','restart-no','close-help','end-run-no','end-run-yes','avatar-close'])$<HTMLButtonElement>(id).disabled=this.busy;
    $<HTMLButtonElement>('restart').disabled=this.busy||s.meta.screen!=='play'||!this.session.canRestart();for(const id of ['home','home-from-pause','pause'])$<HTMLButtonElement>(id).disabled=this.busy||this.saveFailed;
    for (const id of ['keep-board','replace-board']) $<HTMLButtonElement>(id).disabled = this.busy || !!this.replacement?.recovery;
    for(const choice of $('avatar-grid').querySelectorAll<HTMLButtonElement>('button'))choice.disabled=this.busy||this.session.writing;
    if($<HTMLDialogElement>('help-dialog').open)this.updateHelpPrice();
    if(this.reduced())this.scoreReadout.finish();
    this.feedback.sync();this.repaint();
    if(playing)this.playNewField(a.id);
    $('restart').textContent=a.mode==='endless'?this.t("Новый забег", "New run"):this.t("Начать заново", "Restart");$('restart-warning').textContent=a.mode==='endless'?this.t("Завершить текущий забег и начать новый? Текущий итог будет сохранён в соответствующих рекордах.", "End this run and start a new one? Your current result will count toward your record."):this.t("Текущие ходы сбросятся", "Current moves will be lost");$('end-run').hidden=a.mode!=='endless'||run?.status==='ended'||s.meta.screen!=='play';$<HTMLButtonElement>('end-run').disabled=this.busy||this.saveFailed;
    $('mode-rules').textContent=a.mode==='endless'?this.t("Три жизни на весь забег. До кнопки «Проверить» оценка скрыта. Неверная изменённая полная раскладка снимает одну жизнь. Помощь переводит весь забег в отдельный рекорд.", "Three lives for the entire run. Select Check to submit a full board. A different incorrect layout costs a life. Using help counts toward the assisted record."):a.mode==='daily'?this.t("Три жизни на попытку. Новая ошибка снимает максимум одну жизнь за ход. Отмена, возврат и помощь жизнь не снимают. Повтор бесплатный.", "Three lives per attempt. A new error costs at most one life per move. Undo, returning numbers and help cost no lives. Retrying is free."):this.t("Числа сохранены. Ошибки не ограничены, правильные строки можно менять. Коснитесь числа и клетки в любом порядке или перетащите фишку.", "Your board is saved. There is no penalty for mistakes, and correct equations remain editable. Tap a number and a cell in either order, or drag a piece.");
    this.race?.render(playing&&a.status==='playing',playing&&!this.blocked&&this.ready&&!document.hidden&&!this.saveFailed);
    // Measure after lives, labels, dialogs and native banner acknowledgement have settled.
    if(playing)this.board.resize();
    this.resultPresentation.sync(s,this.language,this.reduced(),this.ready&&!this.blocked&&!this.saveFailed&&!a.userPaused);
    this.review?.consider();
    if(themeChanged)this.windowPaint.flush();else this.windowPaint.request();
    this.syncResourceEntry();
    if(this.pendingReminder)queueMicrotask(()=>this.flushReminder());
  }
  onBack():boolean{if(this.ads?.cancelPreparingReward())return true;if(this.resultPresentation.skipOpening())return true;if(this.resources?.close())return true;if(this.race?.close())return true;if($<HTMLDialogElement>('replace-dialog').open){this.cancelReplacement();return true;}if(this.busy||this.session.writing||this.saveFailed)return true;if(this.closeAvatar()||this.meta.closeGoals()||this.meta.closeCard()||this.meta.closeResultAwards()||this.meta.cancelChoice())return true;if($<HTMLDialogElement>('end-run-dialog').open)this.keepPlayingEndless();else if($<HTMLDialogElement>('help-dialog').open)this.closeHelp();else if($<HTMLDialogElement>('pause-dialog').open){if(!$('restart-confirm').hidden)this.cancelRestart();else this.resume();}else if(this.session.state.meta.screen==='home')return false;else if(this.session.state.meta.screen==='album')this.leaveWorkshop();else if(this.session.state.meta.screen==='league')this.leaveLeague();else if(this.session.state.meta.screen!=='play')this.navigate('home');else this.openPause();return true;}
  dispose():void{this.disposed=true;this.resourceEvents.abort();this.resourceIntent=undefined;clearTimeout(this.leagueGainTimer);this.race?.dispose();this.review?.dispose();this.detachReminder();$('shell').inert=false;this.cancelHelpPreparation();this.releaseHelpTouch(false);this.helpTouchController.abort();document.removeEventListener('keydown',this.leagueKeyboardBack);$('result').removeEventListener('crossmath-result-end',this.refreshResultAds);this.cancelWaitingNext?.();this.bannerObserver?.disconnect();this.windowPaint.dispose();document.removeEventListener('visibilitychange',this.refreshForeground);if(this.measurementFrame!==undefined)cancelAnimationFrame(this.measurementFrame);this.ads?.dispose();clearInterval(this.timer);clearInterval(this.clock);this.stopStart();this.finishReadouts();this.resultPresentation.dispose();this.board.dispose();this.meta.dispose();this.resources?.dispose();this.buttonFeel.dispose();this.feedback.dispose();}
}
