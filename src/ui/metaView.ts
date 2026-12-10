import {dailyLeagueOffer} from '../meta/leagueScoring';
import {raceUnlocked} from '../meta/starRace';
import type {RaceSource} from '../meta/starRace';
import {raceProfileSummary,raceTile} from './starRaceView';
import {navigationFocus} from './navigationFocus';
import {discoveryAvailable} from '../meta/discovery';
import type {DiscoveryKey} from '../meta/discovery';
import {freeTiers} from '../content/freeTiers';
import {product} from '../product/releaseProfile';
import {campaignLevel,campaignRoute} from '../content/campaign47';
import {difficultyLabel} from './difficultyLabel';
import {dateTicket,humanDate} from './dateTicket';
import {toolIcon} from './toolIcon';
import {achievementIcon} from './achievementIcon';
import {leagueAvatar} from './leagueView';
import {leagueEnabled} from '../meta/league';
import {leagueEntry,leagueView} from './leagueView';
import {LeagueMotion} from './leagueMotion';
import { challengeUnlockWins, freeTracks } from '../content/rotation';
import type { FreeTrack } from '../content/rotation';
import { availableUnlockModes, dailyName, localize, quantity, trackName, unlockAnnouncement } from './locale';
import type { Language } from './locale';
import { config, getPuzzle } from '../content/catalog';
import { campaignContinuation, dailyDayAvailable, selectedDailyDay, storedSlot } from '../app/session';
import { goals } from '../meta/missions';
import { activeTrackGoal, trackGoalDefinitions } from '../meta/trackGoals';
import type { TrackGoalId } from '../meta/trackGoals';
import { calendarDayIndex, canResumeDaily, dailyArchiveStart, dateAvailable, dayFromIndex, profileDay } from '../meta/calendar';
import {dailyStreakView} from '../meta/dailyEngagement';
import type {DailyReminderChoice} from '../meta/dailyEngagement';
import {canOfferLeagueReminder} from '../meta/notifications';
import { trophyMonthStatus } from '../meta/monthlyTrophy';
import type { Completion, Save } from '../app/model';
import { rankThreshold } from '../app/model';
import { endlessEnabled } from '../content/modeAvailability';
import { achievementValue, recordVersion } from '../meta/career';
import { resumePreview,fitResumePreview } from './resumePreview';
import { menuIcon } from './icons';
import { workshopTarget } from '../meta/workshopProgress';
import type { MetaScreen, NewGameChoice, Offer } from '../meta/types';
import type { Difficulty, Mode } from '../core/types';

const artwork=import.meta.glob('../../docs/spec/product/meta_v08/art/*.svg',{eager:true,query:'?raw',import:'default'}) as Record<string,string>;
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,className='',text=''):HTMLElementTagNameMap[K]=>{const n=document.createElement(tag);n.className=className;n.textContent=text;return n;};
type ArtPreview = 'earned' | 'next' | 'outline';
const partCount = 4;
type GameChoice = 'new' | 'unlocked' | 'difficulty';
type CardView = 'current' | 'future' | 'assembled' | 'receipt';

function boardsLabel(count:number,language:Language):string {
  const teen=count%100>=11&&count%100<=14;
  const noun=teen?'полей':count%10===1?'поле':count%10>=2&&count%10<=4?'поля':'полей';
  return language==='ru'?`${count} ${noun}`:`${count} ${count===1?'board':'boards'}`;
}

function formatDuration(seconds: number, language: Language): string {
  const wholeSeconds = Math.floor(seconds);
  const minutes = Math.floor(wholeSeconds / 60);
  const remainder = wholeSeconds % 60;
  return localize(language, minutes ? `${minutes} мин ${remainder} с` : `${remainder} с`,
    minutes ? `${minutes}m ${remainder}s` : `${remainder}s`);
}

function partsOnShelf(total: number, index: number): number {
  return Math.min(partCount, Math.max(0, total - partCount * index));
}

function instrumentAward(result: Completion | null): {index: number; parts: number} | undefined {
  const total = result?.collectionFragments;
  if (!result || !total || (!result.fragments && !result.cardCoins)) return;
  if (total > partCount * config.cards.length) return;
  const index = Math.floor((total - 1) / partCount);
  return {index, parts: partsOnShelf(total, index)};
}

function cardArt(index: number, parts: number, language: Language, preview: ArtPreview): HTMLElement {
  const wrapper = el('span', preview==='outline'?'instrument instrument-outline':'instrument');
  const card = config.cards[index]!;
  wrapper.innerHTML = artwork[`../../docs/spec/product/meta_v08/art/${card.id}.svg`] ?? '';
  const svg = wrapper.querySelector('svg');
  if (!svg) return wrapper;
  const title = language === 'en' ? card.titleEN : card.titleRU;
  svg.setAttribute('aria-label', localize(language, `${title}, ${parts} из 4 частей`, `${title}, ${parts} of 4 parts`));
  svg.querySelector('title')!.textContent = title;
  for (let i = 1; i <= partCount; i++) {
    const layer = svg.querySelector(`[id="part-${i}"]`);
    if (!layer) continue;
    layer.setAttribute('data-part', String(i));
    layer.removeAttribute('id');
    if (i <= parts) continue;
    if (preview === 'outline' || (preview === 'next' && i === parts + 1)) layer.classList.add('unearned-part');
    else layer.setAttribute('display', 'none');
  }
  svg.querySelector('[id="plate"]')?.removeAttribute('id');
  return wrapper;
}

function partMeter(parts: number): HTMLElement {
  const meter = el('span','part-meter');
  meter.setAttribute('aria-hidden','true');
  for (let i = 0; i < partCount; i++) meter.append(el('i', i < parts ? 'fitted' : ''));
  return meter;
}
export function nextFragmentText(save:Save):string {
  if(save.profile.fragments>=48)return localize(save.settings.language,'Мастерская собрана','Workshop complete');
  const remaining=workshopTarget(save.profile.solvedIds.length,save.profile.fragments)?.remaining;
  return localize(save.settings.language,`Новых полей до детали: ${remaining??0}`,`New boards until next part: ${remaining??0}`);
}
interface Actions { cancelChoice:()=>void; race?:(source:RaceSource,button:HTMLElement)=>void; raceInvite?:()=>boolean; dismissRaceInvite?:()=>void; openResultLeague:()=>void; joinLeague:()=>void; navigate:(screen:MetaScreen,history?:boolean,today?:boolean)=>void; trophy:(month:string,focus?:string)=>void; campaign:()=>void; newGame:(choice:NewGameChoice)=>void; selectDay:(day:string,focus?:string)=>void; free:(track:FreeTrack)=>void; freeTier:(tier:Difficulty)=>void; resumeFree:()=>void; daily:(day:string)=>void; endless:()=>void; offer:(offer:Offer,repeatCompleted?:boolean)=>void; quest:(index:number)=>void; questStartsNewRun:(index:number)=>boolean; discover:()=>Promise<void>; blocking:(blocked:boolean)=>void; reminderChoice?:(choice:DailyReminderChoice)=>void }
const freeTierDescriptions:Record<Difficulty,readonly [string,string]>={
  easy:['Обычно небольшие числа','Usually smaller numbers'],
  standard:['Чаще умножение и деление','More multiplication and division'],
  hard:['Обычно больше пустых клеток','Usually more blanks to fill'],
  expert:['Больше пересечений с пропусками','More blanks at crossings'],
};
const partsEN = [
  ['Frame','Rods','Left beads','Right beads'],
  ['Tray','Units','Fives','Tens'],
  ['Case','Small weight','Medium weight','Large weight'],
  ['Stand','Beam','Left pan','Right pan'],
  ['First section','Second section','Third section','Hinges'],
  ['Left leg','Right leg','Lock','Hinge'],
  ['Base','Arc','Scale','Pointer'],
  ['Beam','Fixed jaw','Sliding jaw','Vernier scale'],
  ['Rim','Hour markings','Hour hand','Minute hand'],
  ['Base plate','Drive gear','Driven gear','Axles'],
  ['Case','Units','Tens','Hundreds'],
  ['Base','Inner arms','Outer arms','Pencil'],
];

export class MetaView {
  leagueReminderChoice:((choice:DailyReminderChoice)=>void)|undefined;
  private readonly previewSize=new ResizeObserver(()=>this.fitPreviews());
  // The short-height stack is a fallback, not a redesign of spacious Home.
  private readonly roomyHome=matchMedia('(min-width: 360px) and (min-height: 681px)');
  private homeLayout:(()=>void)|undefined;
  private readonly homeLayoutChanged=()=>this.homeLayout?.();
  private fitPreviews():void{for(const view of this.root.querySelectorAll<HTMLElement>('.resume-preview'))fitResumePreview(view);}
  private readonly leagueMotion=new LeagueMotion();
  private reduced=false;
  finishLeagueMotion():void{this.leagueMotion.finish();}
  revealLeagueMedal(id:string):void{this.leagueMotion.reveal(this.root,id,this.reduced);}
  private language:Language='ru';
  private t(ru:string,en:string):string { return localize(this.language,ru,en); }
  private art(index: number, parts: number, preview: ArtPreview = 'earned'): HTMLElement {
    return cardArt(index, parts, this.language, preview);
  }
  private partName(index:number,partIndex:number):string { return this.t(config.cards[index]!.partsRU[partIndex]!,partsEN[index]![partIndex]!); }
  private toolTitle(index:number):string { const c=config.cards[index]!;return this.t(c.titleRU,c.titleEN); }
  private readonly dialog=document.getElementById('card-dialog') as HTMLDialogElement;
  private readonly reward = document.getElementById('instrument-reward') as HTMLButtonElement;
  private returnTarget: string | undefined;
  private cardReturnScroll:number|undefined;
  private readonly resultAwards=document.getElementById('result-awards') as HTMLDialogElement;
  private readonly choiceDialog = document.getElementById('game-choice') as HTMLDialogElement;
  private readonly choiceOptions = document.getElementById('game-choice-options')!;
  private choice:GameChoice = 'new';
  private choiceTriggerId: string | undefined;
  private disabled=false;
  private previousScreen:MetaScreen | undefined;
  private readonly openPanels=new Map<MetaScreen,Set<string>>();
  private statMode:Mode='campaign';
  private statDifficulty:Difficulty|'all'='all';

  constructor(private readonly root:HTMLElement,private readonly actions:Actions) {
    this.previewSize.observe(root);
    this.roomyHome.addEventListener('change',this.homeLayoutChanged);
    document.getElementById('result-awards-close')!.onclick=()=>this.closeResultAwards();
    this.resultAwards.oncancel=event=>{event.preventDefault();this.closeResultAwards();};
    this.dialog.addEventListener('close',()=>{
      actions.blocking(false);
      if (this.returnTarget) navigationFocus(document.getElementById(this.returnTarget));
      if(this.cardReturnScroll!==undefined&&this.root.dataset.screen==='album')this.root.scrollTop=this.cardReturnScroll;
      this.cardReturnScroll=undefined;
      this.returnTarget = undefined;
    });document.getElementById('close-card')!.onclick=()=>this.dialog.close();
    document.getElementById('game-choice-close')!.onclick = () => this.cancelChoice();
    this.choiceDialog.addEventListener('cancel',event=>{event.preventDefault();this.cancelChoice();});
    this.choiceDialog.addEventListener('click',event=>{
      if(event.target!==this.choiceDialog||!this.choiceDialog.open)return;
      const rect=this.choiceDialog.getBoundingClientRect();
      if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)this.cancelChoice();
    });
    this.choiceDialog.addEventListener('close',()=>{
      if (!this.choiceDialog.open && this.choiceTriggerId) {
        const trigger=document.getElementById(this.choiceTriggerId);
        if (trigger?.getClientRects().length) navigationFocus(trigger);
      }
    });
    const finishReward = (event: AnimationEvent) => {
      if (event.animationName === 'award-drift') this.reward.classList.remove('arrived');
    };
    this.reward.addEventListener('animationend', finishReward);
    this.reward.addEventListener('animationcancel', finishReward);
  }
  openRank(save:Save, trigger = 'rank'):void {
    if(this.disabled)return;this.language=save.settings.language;
    const body=document.getElementById('card-body')!,p=save.profile,threshold=rankThreshold(p.rank);
    document.getElementById('card-title')!.textContent=this.t(`Ранг ${p.rank}`, `Rank ${p.rank}`);
    const hero=el('section','rank-detail');hero.append(menuIcon('rank'),el('strong','',`${p.xp} / ${threshold} XP`),this.progressMeter(p.xp,threshold,this.t('Опыт до нового ранга','XP towards the next rank')));
    body.replaceChildren(hero,el('p','',this.t(`До следующего ранга: ${threshold-p.xp} XP`, `${threshold-p.xp} XP to next rank`)),
      el('p','',this.t(`За повышение: +${config.rank.rewardCoins} монет`, `Rank-up reward: +${config.rank.rewardCoins} coins`)),
      el('p','muted',this.t('Опыт дают разные решённые поля. Повтор уже решённого поля не добавляет опыт.','Solve different boards to earn XP. Replaying a solved board does not add XP.')),
      el('p','muted',this.t(`Разных решённых полей: ${p.solvedIds.length}`, `Unique boards solved: ${p.solvedIds.length}`)));
    document.getElementById('close-card')!.textContent=this.t('Продолжить','Continue');this.showCard(trigger);
  }
  dispose():void{this.roomyHome.removeEventListener('change',this.homeLayoutChanged);this.homeLayout=undefined;this.previewSize.disconnect();this.closeGoals();this.closeResultAwards();}
  closeResultAwards():boolean {
    if(!this.resultAwards.open)return false;
    this.resultAwards.close();
    this.actions.blocking(false);
    return true;
  }
  closeCard():boolean{if(!this.dialog.open)return false;this.dialog.close();return true;}
  cancelChoice(): boolean {
    if (!this.closeChoice()) return false;
    this.actions.cancelChoice();
    return true;
  }

  closeChoice(): boolean {
    if (!this.choiceDialog.open) return false;
    this.choiceDialog.close();
    return true;
  }

  openCampaignHistory(): void {
    const history = this.root.querySelector<HTMLDetailsElement>('#campaign-history');
    if (!history) return;
    history.open=true;
    history.querySelector('summary')?.focus();
  }

  suspendChoice(): ((save: Save) => void) | undefined {
    if (!this.choiceDialog.open) return;
    const scroll = this.choiceDialog.scrollTop;
    this.closeChoice();
    return save => {
      this.renderChoice(save);
      this.choiceDialog.showModal();
      this.choiceDialog.scrollTop=scroll;
    };
  }

  openDifficulty(save:Save,trigger:HTMLElement|null):void {
    if(this.choiceDialog.open){
      this.choice='difficulty';
      this.renderChoice(save);
      this.choiceDialog.scrollTop=0;
      navigationFocus(this.choiceOptions.querySelector<HTMLButtonElement>('button:enabled'));
    }else this.showChoice(save,'difficulty',trigger);
  }
  private showChoice(save:Save, choice:GameChoice, trigger:HTMLElement|null): void {
    if (this.disabled || this.choiceDialog.open) return;
    this.choice=choice;
    this.choiceTriggerId=trigger?.id;
    this.renderChoice(save);
    this.choiceDialog.showModal();
    this.choiceDialog.scrollTop=0;
    navigationFocus(this.choiceOptions.querySelector<HTMLButtonElement>('button:enabled'));
  }

  private button(text:string,action:()=>void,id?:string,primary=false):HTMLButtonElement {const b=el('button',primary?'primary':'hub-button',text);b.type='button';b.disabled=this.disabled;b.onclick=action;if(id)b.id=id;return b;}
  private heading(title: string, subtitle = '', showKicker = false): void {
    const head = el('div','hub-heading');
    if (showKicker) head.append(el('p','kicker',this.t('СЧЁТНАЯ МАСТЕРСКАЯ','THE COUNTING WORKSHOP')));
    head.append(el('h1',['calendar','modes','profile'].includes(this.renderedSave?.meta.screen??'')?'sr-only':'',title));
    if (subtitle) head.append(el('p','muted',subtitle));
    this.root.append(head);
  }
  private renderedSave:Save|undefined;
  private renderedDisabled:boolean|undefined;
  private renderedReduced:boolean|undefined;
  render(save:Save,disabled:boolean):void {
    const reduced=save.settings.reducedMotion||matchMedia('(prefers-reduced-motion: reduce)').matches;
    if(this.renderedSave===save&&this.renderedDisabled===disabled&&this.renderedReduced===reduced)return;
    this.renderedSave=save;this.renderedDisabled=disabled;this.renderedReduced=reduced;
    this.language = save.settings.language;
    this.disabled=disabled;
    if(this.goalsDialog.open)this.renderGoals(save);
    this.reduced=save.settings.reducedMotion||matchMedia('(prefers-reduced-motion: reduce)').matches;
    const screen = save.meta.screen;
    const enteringLeague=screen==='league'&&this.previousScreen!=='league';
    this.disabled = disabled;
    if(this.previousScreen&&this.previousScreen!=='play') {
      this.openPanels.set(this.previousScreen,new Set([...this.root.querySelectorAll('details[id][open]')].map(panel=>panel.id)));
    }
    this.previousScreen=screen;
    this.root.hidden = screen === 'play';
    this.root.dataset.screen = screen;
    this.homeLayout=undefined;
    if(screen!=='home')delete this.root.dataset.homeLayout;
    const showingChoice=this.choiceDialog.open && (this.choice==='difficulty'&&(screen==='home'||screen==='modes'||screen==='play'&&Boolean(save.result))
      ||screen==='home'&&this.choice==='new'||screen==='play'&&this.choice==='unlocked'&&Boolean(save.result));
    if (!showingChoice) this.closeChoice();
    if (screen==='play') {
      if (showingChoice) this.renderChoice(save);
      return;
    }

    const focused = document.activeElement?.id;
    const openPanels=this.openPanels.get(screen);
    this.leagueMotion.capture(this.root);
    this.root.replaceChildren();
    if (screen === 'home') {
      this.home(save);
    } else if (screen === 'calendar') {
      this.calendar(save);
    }
    else if (screen === 'modes') this.modes(save);
    else if (screen === 'profile') this.profile(save);
    else if (screen === 'league') {
      if(leagueEnabled)this.root.append(leagueView(save,this.actions.joinLeague,disabled,new Date().toISOString(),enteringLeague));
      else {this.heading(this.t('Экспериментальная лига','Experimental league'),this.t('Доступна в сборке для плейтеста','Available in the playtest build'));}
      if(this.leagueReminderChoice&&canOfferLeagueReminder(save)){
        this.root.append(this.reminderOffer('league',this.t('Напоминать о начале недели и последнем вечере Лиги?','Get a reminder at the start and on the last evening of the League week?'),this.leagueReminderChoice,disabled));
      }
    }
    else this.album(save);

    if(showingChoice)this.renderChoice(save);
    this.fitPreviews();
    this.leagueMotion.play(this.root,this.reduced);
    for (const panel of this.root.querySelectorAll<HTMLDetailsElement>('details[id]')) panel.open=openPanels?.has(panel.id)??false;
    const control = focused && document.getElementById(focused);
    if (control && (this.root.contains(control) || this.choiceOptions.contains(control))) {
      navigationFocus(control);
    }
  }

  private home(save: Save): void {
    const { attempt, profile } = save;
    const wins = profile.solvedIds.length;
    const resume = attempt.mode === 'daily' ? canResumeDaily(attempt)
      : attempt.mode === 'endless' ? endlessEnabled && save.career.run?.status === 'active' : attempt.status === 'playing';
    const campaignId = campaignContinuation(save);
    const campaignAttempt = storedSlot(save, 'campaign')?.attempt;
    const campaignFinished = profile.campaignCursor === campaignRoute(save).length
      && campaignAttempt?.status !== 'playing';
    const previewAttempt = resume ? attempt : campaignAttempt;
    const puzzle = getPuzzle(resume ? attempt.puzzleId : campaignId ?? attempt.puzzleId);
    const mode = resume ? attempt.mode : 'campaign';
    const contexts = {
      daily: dailyName(this.language),
      free: this.t('Свободная игра', 'Free Play'),
      endless: 'Endless',
      campaign: this.t('Кампания', 'Campaign'),
    };
    const title = mode === 'campaign' ? this.t(`Поле ${campaignLevel(save,puzzle.puzzleId)}`, `Board ${campaignLevel(save,puzzle.puzzleId)}`)
      : mode === 'endless' ? this.t(`Этап ${(attempt.stageId ?? 0) + 1}`, `Stage ${(attempt.stageId ?? 0) + 1}`)
      : mode === 'daily' ? this.shortDate(attempt.dayKey!) : product.candidate&&mode==='free'?difficultyLabel(puzzle.difficulty,this.language):attempt.freeTrack
        ? trackName(this.language, attempt.freeTrack) : this.t(`Поле ${campaignLevel(save,puzzle.puzzleId)}`, `Board ${campaignLevel(save,puzzle.puzzleId)}`);

    const stage = el('section', 'resume-card');
    const completed = !resume && campaignFinished;
    const archivedDaily=resume&&mode==='daily'&&attempt.dayKey&&attempt.dayKey!==save.meta.effectiveDay;
    const primary = this.button(archivedDaily ? this.t(`Продолжить задачу за ${this.shortDate(attempt.dayKey!)}`,`Continue the ${this.shortDate(attempt.dayKey!)} Daily`)
      : completed ? this.t('Пройденные поля', 'Completed boards') : this.t('Продолжить', 'Continue'),
      resume ? () => this.actions.navigate('play') : completed ? () => this.actions.navigate('modes',true) : this.actions.campaign,
      resume ? 'continue-game' : 'campaign-primary', true);
    const play = el('span','start-mark','▸');
    play.setAttribute('aria-hidden','true');
    primary.prepend(play);
    const preview = resumePreview(puzzle, previewAttempt?.puzzleId === puzzle.puzzleId ? previewAttempt : undefined);
    if (!completed) {
      const previewButton = this.button('',()=>primary.click(),'resume-board-open');
      previewButton.className = 'resume-board-open';
      previewButton.append(preview);
      previewButton.setAttribute('aria-label',`${primary.textContent?.slice(1)} · ${preview.getAttribute('aria-label')}`);
      const heading=el('h1','',title);
      stage.append(el('p', 'resume-context', contexts[mode]),heading,previewButton);
    } else stage.append(el('p', 'resume-context', contexts[mode]),
      el('h1', '', this.t('Маршрут завершён', 'Campaign complete')));
    const newGame=this.button(this.t('Выбрать режим','Choose mode'),()=>product.candidate?this.actions.navigate('modes'):this.showChoice(save,'new',newGame),'new-game');
    newGame.prepend(menuIcon('modes'));
    if(!product.candidate){newGame.setAttribute('aria-haspopup','dialog');newGame.setAttribute('aria-controls','game-choice');}
    const actions = el('div', 'resume-actions');
    actions.append(primary, newGame);
    stage.append(actions);

    const today = el('div', 'home-quick home-today');
    const day = save.meta.effectiveDay;
    const dailyWins = config.unlockProposal.dailyAfterNewWins;
    const daily = this.button('', () => this.actions.navigate('calendar',false,true), 'daily-primary');
    daily.classList.add('quick-daily');
    const status = this.dayStatus(save, day);
    const dailyAttempt=storedSlot(save,'daily:'+day)?.attempt;
    const dayStatus = wins < dailyWins ? this.unlockText(dailyWins)
      : dailyAttempt?.status==='playing'&&dailyAttempt.lives!==undefined ? this.remainingLives(dailyAttempt.lives)
      : status === this.t('Сегодня', 'Today') ? quantity(this.language,config.dailyLives,'life') : status;
    const date = this.dateTicket(day);
    const dailyCopy = el('span', 'quick-copy');
    const dateStatus = el('span', 'quick-status');
    if (wins >= dailyWins && status === this.t('Сегодня','Today')) dateStatus.append(menuIcon('life-full'));
    dateStatus.append(dayStatus);
    const dailyTitle=dailyName(this.language),locked=wins<dailyWins;
    daily.classList.toggle('locked-entry',locked);
    dailyCopy.append(el('strong','',dailyTitle),dateStatus);
    if(locked)dailyCopy.append(el('small','locked-calendar-action',this.t('Посмотреть календарь','View calendar')));
    const leagueBonus=wins>=dailyWins&&dailyLeagueOffer(save,day);
    if(leagueBonus)dailyCopy.append(el('small','daily-league-bonus',this.t('+7 в Лигу','+7 League points')));
    const calendarIcon=el('span','quick-day-icon');calendarIcon.setAttribute('aria-hidden','true');
    calendarIcon.append(menuIcon('calendar'));
    daily.setAttribute('aria-label',`${dailyTitle} · ${this.dateLabel(day)} · ${dayStatus}${locked?this.t(' · Посмотреть календарь',' · View calendar'):''}${leagueBonus?this.t(' · +7 в Лигу',' · +7 League points'):''}`);
    daily.append(date,calendarIcon,dailyCopy);
    const secondary=el('div','home-secondary');
    const competitions=el('div',this.actions.race&&raceUnlocked(save)?'race-twins':'home-competitions');
    if(leagueEnabled){
      const entry=leagueEntry(save,()=>this.actions.navigate('league'),this.disabled);
      entry.id='home-league-open';entry.classList.add('home-league');
      competitions.append(entry);
    }
    if(this.actions.race&&raceUnlocked(save))competitions.append(this.starRaceTile(save,'home'));
    const goals=this.goalsEntry(save,'home-goals');

    const album = this.button('', () => this.actions.navigate('album'), 'album-open');
    album.classList.add('quick-workshop');
    const albumWins = config.collection.fragmentWinThresholds[0]!;
    album.disabled = disabledOrLocked(this.disabled, wins < albumWins);
    album.classList.toggle('locked-entry',wins<albumWins);
    const index = Math.min(config.cards.length - 1, Math.floor(profile.fragments / partCount));
    const parts = partsOnShelf(profile.fragments, index);
    const art = this.art(index, parts, 'next');
    art.setAttribute('aria-hidden', 'true');
    const complete = profile.fragments === config.cards.length * partCount;
    const remaining = workshopTarget(wins,profile.fragments)?.remaining ?? 0;
    const albumStatus = wins < albumWins ? this.unlockText(albumWins)
      : complete ? this.t('Все приборы собраны','All instruments collected')
        : `${this.partName(index,parts)} · ${this.t('Ещё ','')}${boardsLabel(remaining,this.language)}${this.language==='en'?' to go':''}`;
    const albumCopy = el('span','quick-copy');
    albumCopy.append(el('strong','',this.t('Мастерская','Workshop')),el('span','quick-status',albumStatus));
    const felt = el('span','instrument-felt');
    felt.append(art,el('span','home-parts-count',`${parts}/${partCount}`));
    album.append(felt,albumCopy);
    const workshop=el('div','home-quick home-workshop');
    const paired=el('div','home-quick home-paired');
    let previous:boolean|undefined;
    this.homeLayout=()=>{
      const roomy=this.roomyHome.matches;
      if(this.root.dataset.screen!=='home'||roomy===previous)return;
      const focus=document.activeElement instanceof HTMLElement&&this.root.contains(document.activeElement)?document.activeElement:undefined;
      const scroll=this.root.scrollTop;
      previous=roomy;
      this.root.dataset.homeLayout=roomy?'paired':'compact';
      // Reuse the very same controls and handlers, even when native banner
      // reservation changes the viewport. Preserve logical and visual tab order.
      if(roomy){
        if(competitions.childElementCount)stage.append(competitions);
        paired.append(daily,album);
        this.root.replaceChildren(stage,goals,paired);
      }else{
        today.append(daily);
        if(competitions.childElementCount)secondary.append(competitions);
        secondary.append(goals);
        workshop.append(album);
        this.root.replaceChildren(stage,today,secondary,workshop);
      }
      this.root.scrollTop=scroll;
      if(focus?.isConnected)navigationFocus(focus);
      this.fitPreviews();
    };
    this.homeLayout();
  }

  private dateTicket(day:string): HTMLTimeElement { return dateTicket(day,this.language); }
  private dateLabel(day:string):string { return humanDate(day,this.language); }
  private shortDate(day:string):string {
    return new Intl.DateTimeFormat(this.language,{day:'numeric',month:'long',timeZone:'UTC'})
      .format(new Date(day+'T12:00:00Z'));
  }

  private monthName(month: string, genitive = false): string {
    const parts = new Intl.DateTimeFormat(this.language, {month:'long',timeZone:'UTC',...(genitive && {day:'numeric'})})
      .formatToParts(new Date(`${month}-01T00:00:00Z`));
    return parts.find(part=>part.type==='month')!.value;
  }

  private unlockText(wins: number): string {
    const left=Math.max(0,wins-(this.renderedSave?.profile.solvedIds.length??0));
    return this.t(`Ещё ${quantity('ru',left,'win')}`,`${quantity('en',left,'win')} to go`);
  }

  private arrow(): HTMLElement {
    const mark = el('span', 'nav-arrow', '›');
    mark.setAttribute('aria-hidden', 'true');
    return mark;
  }

  private modeButton(kind: string, id: string, title: string, subtitle: string, action: () => void): HTMLButtonElement {
    const button = this.button('', action, id);
    const copy = el('span', 'quick-copy');
    copy.append(el('strong', '', title), el('span', 'quick-status', subtitle));
    button.classList.add('mode-option', 'mode-option--'+kind);
    button.append(menuIcon(kind), copy, this.arrow());
    return button;
  }

  private renderChoice(save:Save): void {
    const unlocked=this.choice==='unlocked';
    const focused=document.activeElement?.id;
    const scroll=this.choiceDialog.scrollTop;
    document.getElementById('game-choice-title')!.textContent=unlocked
      ? this.t('Новые режимы','New modes') : this.choice==='difficulty'?this.t('Сложность','Difficulty'):this.t('Выбрать режим','Choose mode');
    const games=el('div','mode-group');
    if(this.choice==='difficulty'){
      const previous=storedSlot(save,'free')?.attempt;
      const current=previous?getPuzzle(previous.puzzleId).difficulty:undefined;
      this.choiceDialog.dataset.choice='difficulty';
      for(const tier of freeTiers){
        const description=this.t(...freeTierDescriptions[tier]);
        const row=this.modeButton('relax',`free-tier-${tier}`,difficultyLabel(tier,this.language),
          tier===current?description+this.t(' · Последняя игра',' · Last played'):description,()=>this.actions.freeTier(tier));
        row.dataset.difficulty=tier;
        games.append(row);
      }
    }else if (unlocked) {
      delete this.choiceDialog.dataset.choice;
      games.append(this.freeModeOption(save,'challenge','choice-'));
      if (endlessEnabled) games.append(this.endlessModeOption(save,'choice-'));
    }
    else {
      delete this.choiceDialog.dataset.choice;
      const wins=save.profile.solvedIds.length;
      if (save.profile.campaignCursor<campaignRoute(save).length) {
        const next=save.profile.campaignCursor+1;
        const saved=storedSlot(save,'campaign')?.attempt;
        const restarts=saved?.status==='playing'&&saved.puzzleId===campaignRoute(save)[next-1];
        games.append(this.modeButton('campaign','choice-campaign',restarts?this.t('Начать поле заново','Restart this board'):this.t('Кампания','Campaign'),
          this.t(`Поле ${next}`,`Board ${next}`),()=>this.actions.newGame('campaign')));
      }
      if(product.candidate){
        const savedFree=storedSlot(save,'free')?.attempt;
        if(savedFree?.status==='playing')games.append(this.freeResumeEntry(save,savedFree,'choice-free-resume'));
        if(wins>=config.unlockProposal.freePlayAfterNewWins)games.append(this.freeChoiceEntry(save,'choice-free'));
      }else for (const track of freeTracks) {
        const threshold=track==='relax'?config.unlockProposal.freePlayAfterNewWins:challengeUnlockWins;
        if(wins>=threshold) {
          games.append(this.modeButton(track,`choice-${track}`,trackName(this.language,track),
            '',()=>this.actions.newGame(track)));
        }
      }
      if (endlessEnabled && wins>=config.unlockProposal.endlessAfterNewWins) games.append(this.modeButton('endless','choice-endless','Endless',
        this.t('Новый забег','New run'),()=>this.actions.newGame('endless')));
    }
    this.choiceOptions.replaceChildren(games);
    if (focused) this.choiceOptions.querySelector<HTMLButtonElement>(`#${CSS.escape(focused)}:enabled`)?.focus({preventScroll:true});
    this.choiceDialog.scrollTop=scroll;
  }

  private modes(save: Save): void {
    this.heading(this.t('Режимы','Modes'));
    this.campaign(save);
    const games=el('div','mode-group mode-options');
    const savedFree=storedSlot(save,'free')?.attempt;
    if(product.candidate){
      if(savedFree?.status==='playing')games.append(this.freeResumeEntry(save,savedFree,'free-resume'));
      games.append(this.freeChoiceEntry(save,'free-open'));
    }else{
      if (savedFree?.status==='playing'&&!savedFree.freeTrack) {
        games.append(this.modeButton('relax','free-resume',this.t('Свободная игра','Free Play'),
          this.t('Есть сохранение','Saved board'),()=>this.actions.offer({mode:'free',puzzleId:savedFree.puzzleId})));
      }
      for (const track of freeTracks) games.append(this.freeModeOption(save,track));
    }
    if (endlessEnabled) games.append(this.endlessModeOption(save));
    if(this.actions.race&&raceUnlocked(save))games.append(this.starRaceTile(save,'modes'));
    this.root.append(games);
  }

  private starRaceTile(save:Save,source:'home'|'modes'):HTMLButtonElement {
    const button=raceTile(save,`${source}-race-open`,()=>this.actions.race?.(source,button),this.disabled);
    return button;
  }

  private freeResumeEntry(save:Save,attempt:Save['attempt'],id:string):HTMLButtonElement {
    const tier=difficultyLabel(getPuzzle(attempt.puzzleId).difficulty,this.language);
    const elapsed=save.settings.timerVisible?` · ${formatDuration(attempt.elapsedPlaying,this.language)}`:'';
    const button=this.modeButton('relax',id,this.t('Продолжить свободную игру','Continue Free Play'),
      `${tier} · ${this.t('Есть сохранение','Saved board')}${elapsed}`,this.actions.resumeFree);
    button.classList.add('mode-option--wide');
    return button;
  }

  private freeChoiceEntry(save:Save,id:string):HTMLButtonElement {
    const locked=save.profile.solvedIds.length<config.unlockProposal.freePlayAfterNewWins;
    const resume=storedSlot(save,'free')?.attempt.status==='playing';
    const label=resume?this.t('Новая свободная игра','New Free Play'):this.t('Свободная игра','Free Play');
    const button=this.modeButton('relax',id,label,
      locked?this.unlockText(config.unlockProposal.freePlayAfterNewWins):'',()=>this.openDifficulty(save,button));
    button.classList.add('mode-option--wide');
    button.classList.toggle('locked-entry',locked);
    button.disabled=this.disabled||locked;
    button.setAttribute('aria-haspopup','dialog');
    return button;
  }

  private freeModeOption(save:Save,track:FreeTrack,prefix=''):HTMLButtonElement {
    const saved=storedSlot(save,'free')?.attempt;
    const threshold=track==='challenge'?challengeUnlockWins:config.unlockProposal.freePlayAfterNewWins;
    const locked=save.profile.solvedIds.length<threshold;
    const goal=activeTrackGoal(save,track);
    const subtitle=locked?this.unlockText(threshold)
      : goal && !goal.id.endsWith('-position-v1') ? this.trackGoalText(goal.id,goal.progress) : '';
    const open=this.modeButton(track,prefix+(track==='relax'?'free-open':'challenge-open'),trackName(this.language,track),subtitle,()=>this.actions.free(track));
    if(saved?.freeTrack===track && saved.status==='playing') {
      open.querySelector('.quick-copy')!.append(el('span','quick-status',this.t('Есть сохранение','Saved board')));
    }
    open.disabled=disabledOrLocked(this.disabled,locked);
    return open;
  }

  private endlessModeOption(save:Save,prefix=''):HTMLButtonElement {
    const {endlessAfterNewWins}=config.unlockProposal;
    const locked=save.profile.solvedIds.length<endlessAfterNewWins;
    const run = save.career.run;
    const solo = save.career.records[recordVersion].solo;
    const status = run?.status === 'active' ? this.t('Продолжить забег','Resume run')
      : run?.status === 'failed' ? this.t('Итог забега','Run result') : this.t('Начать забег','Start run');
    const endless = this.modeButton('endless', prefix+'endless-open', 'Endless',
      locked ? this.unlockText(endlessAfterNewWins) : status, this.actions.endless);
    if (!locked) {
      const record = el('span','mode-record',this.t(`Рекорд · ${solo?.score ?? '—'}`,`Solo best · ${solo?.score ?? '—'}`));
      const copy=endless.querySelector('.quick-copy')!;
      if(run?.status==='active')copy.append(el('span','quick-status',this.t(
        `Очки ${run.score} · Жизни ${run.lives}/${config.endlessLives}`,
        `Score ${run.score} · Lives ${run.lives}/${config.endlessLives}`)));
      copy.append(record);
    }
    endless.disabled = disabledOrLocked(this.disabled, locked);
    return endless;
  }

  private trackGoalText(id: TrackGoalId, progress: number): string {
    const target = trackGoalDefinitions[id].target;
    const position: [string,string,string,string] = [`Дойдите до позиции ${target}`,`Reach position ${target}`,`Позиция ${target} достигнута`,`Reached position ${target}`];
    const labels: Record<TrackGoalId,typeof position> = {
      'relax-easy-v1': [`Решите ${target} лёгких поля`, `Solve ${target} Easy boards`,'Лёгкие поля','Easy boards'],
      'relax-normal-v1': ['Решите поле средней сложности','Solve a Normal board','Поле средней сложности','Normal board'],
      'challenge-hard-v1': ['Решите сложное поле','Solve a Hard board','Сложное поле','Hard board'],
      'challenge-expert-v1': ['Решите экспертное поле','Solve an Expert board','Экспертное поле','Expert board'],
      'relax-position-v1': position,
      'challenge-position-v1': position,
    };
    const [prompt, promptEN, done, doneEN] = labels[id];
    const completed = progress === target;
    const label = completed ? this.t(done,doneEN) : this.t(prompt,promptEN);
    return `${label} · ${progress}/${target}${completed?' ✓':''}`;
  }

  private campaignPosition(save: Save): string {
    const puzzle = campaignContinuation(save);
    const size = campaignRoute(save).length;
    if (!puzzle || save.profile.campaignCursor === size && storedSlot(save,'campaign')?.attempt.status !== 'playing') {
      return this.t(`Пройдено ${size}/${size}`,`Completed ${size}/${size}`);
    }
    const position = campaignLevel(save,puzzle);
    return this.t(`Поле ${position} из ${size}`,`Board ${position} of ${size}`);
  }

  private campaignTrack(save: Save): HTMLElement {
    const sequence=campaignRoute(save);
    const completed=save.profile.campaignCursor;
    const currentId=campaignContinuation(save);
    const current=currentId ? campaignLevel(save,currentId) : sequence.length;
    const from=Math.max(0,Math.min(current-3,sequence.length-5));
    const route=el('ol','campaign-stops');
    route.setAttribute('aria-label',this.t('Поля на маршруте','Boards on the route'));
    for (const puzzleId of sequence.slice(from,from+5)) {
      const position=campaignLevel(save,puzzleId);
      const step=el('li','',String(position));
      const isCurrent=puzzleId===currentId&&(position>completed||storedSlot(save,'campaign')?.attempt.status==='playing');
      step.dataset.state=isCurrent?'current':position<=completed?'done':'ahead';
      if(isCurrent)step.setAttribute('aria-current','step');
      const state=isCurrent?this.t('Текущее поле','Current board'):position<=completed?this.t('Пройдено','Completed'):this.t('Впереди','Ahead');
      const marker=el('span','campaign-stop-mark',isCurrent?'●':position<=completed?'✓':'○');
      marker.setAttribute('aria-hidden','true');
      step.prepend(marker);
      step.setAttribute('aria-label',this.t(`Поле ${position} · ${state}`,`Board ${position} · ${state}`)+` · ${difficultyLabel(getPuzzle(puzzleId).difficulty,this.language)}`);
      route.append(step);
    }
    return route;
  }

  private campaign(save: Save): void {
    const id = campaignContinuation(save);
    const position = id && campaignLevel(save,id);
    const completed = campaignRoute(save).slice(0, save.profile.campaignCursor);
    const route = el('section','campaign-overview');
    const title=el('h2','campaign-name');
    title.append(menuIcon('campaign'),document.createTextNode(this.t('Кампания','Campaign')));
    const difficulty=id?difficultyLabel(getPuzzle(id).difficulty,this.language):'';
    route.append(title,el('p','quick-status',this.campaignPosition(save)+(difficulty?` · ${difficulty}`:'')),this.campaignTrack(save));
    this.root.append(route);
    if (completed.length < campaignRoute(save).length || storedSlot(save,'campaign')?.attempt.status === 'playing') {
      route.append(this.button(this.t(`Продолжить · Поле ${position}`, `Continue · Board ${position}`),
        this.actions.campaign, 'campaign-continue', true));
    }

    const result = storedSlot(save, 'campaign')?.result;
    if (result) {
      const board = campaignLevel(save,result.puzzleId);
      route.append(this.button(this.t(`Результат поля ${board}`, `Board ${board} result`),
        () => this.actions.offer({puzzleId:result.puzzleId,mode:'campaign'}), 'last-result'));
    }
    if (!completed.length) return;
    const details = el('details', 'campaign-history');
    details.id='campaign-history';
    const summary = el('summary', '', this.t('Пройденные поля', 'Completed boards'));
    const list = el('div', 'replay-list');
    for (const puzzleId of completed) {
      const puzzle = getPuzzle(puzzleId);
      const item = this.button(String(campaignLevel(save,puzzleId)),
        () => this.actions.offer({puzzleId, mode:'campaign'},true), `replay-${puzzleId}`);
      item.dataset.difficulty=puzzle.difficulty;
      item.setAttribute('aria-label', this.t(`Открыть поле ${campaignLevel(save,puzzle.puzzleId)}`, `Open board ${campaignLevel(save,puzzle.puzzleId)}`));
      list.append(item);
    }
    details.append(summary, list);
    route.append(details);
  }
  private readonly goalsDialog=document.getElementById('goals-dialog') as HTMLDialogElement;
  private goalsUnlockText(save:Save):string {
    const left=Math.max(0,5-save.profile.solvedIds.length);
    return this.t(`Ещё ${quantity('ru',left,'shortWin')}`,`${quantity('en',left,'shortWin')} to go`);
  }
  private goalsOrigin='home-goals';
  private goalsEntry(save:Save,id:string):HTMLButtonElement {
    const set=save.meta.quests,paid=set?.slots.filter(slot=>slot.paid).length??0;
    const row=this.button('',()=>this.openGoals(save,id),id);row.classList.add('goals-entry');
    row.setAttribute('aria-haspopup','dialog');row.setAttribute('aria-controls','goals-dialog');row.classList.toggle('locked-entry',!set&&save.profile.solvedIds.length<5);
    const copy=el('span','goals-copy');copy.append(el('strong','',this.t('Задания дня','Daily goals')));
    copy.append(el('small','',set?(paid===set.slots.length?this.t('Выполнено','Complete'):''):
      save.profile.solvedIds.length<5?this.goalsUnlockText(save):this.t('Продолжайте маршрут','Continue the campaign')));
    row.append(menuIcon('calendar'),copy);
    if(set){const progress=el('span','goal-segments');progress.setAttribute('aria-hidden','true');for(const slot of set.slots)progress.append(el('i',slot.paid?'paid':''));row.append(el('strong','',`${paid}/${set.slots.length}`),progress);}
    else {const locked=save.profile.solvedIds.length<5,mark=locked?toolIcon('lock'):el('span','','—');mark.setAttribute('aria-hidden','true');row.append(mark);}
    row.append(this.arrow());return row;
  }
  private renderGoals(save:Save):void {
    const focused=document.activeElement?.getAttribute('data-quest');
    const body=document.getElementById('goals-body')!,scroll=body.scrollTop;
    body.replaceChildren();this.quests(save,body);body.scrollTop=scroll;
    document.getElementById('goals-title')!.textContent=this.t('Задания дня','Daily goals');
    if(focused)body.querySelector<HTMLElement>(`[data-quest="${focused}"]`)?.focus({preventScroll:true});
  }
  openGoals(save:Save,origin:string):void {
    if(this.disabled)return;this.goalsOrigin=origin;this.renderGoals(save);
    this.actions.blocking(true);this.goalsDialog.showModal();
    document.getElementById('goals-close')!.onclick=()=>this.closeGoals();
    this.goalsDialog.oncancel=event=>{event.preventDefault();this.closeGoals();};
  }
  closeGoals():boolean {
    if(!this.goalsDialog.open)return false;this.goalsDialog.close();this.actions.blocking(false);
    navigationFocus(document.getElementById(this.goalsOrigin));return true;
  }
  private quests(save:Save,destination:HTMLElement=this.root):void {
    const panel = el('section', 'hub-panel');
    panel.id = 'daily-goals';
    const set = save.meta.quests;
    const paid = set?.slots.filter(slot => slot.paid).length ?? 0;
    const summary=el('div','quest-summary');
    const copy=el('span','quest-summary-copy');
    copy.append(el('strong','',this.t('Задания дня','Daily goals')));
    if(set){
      const next=set.slots.find(slot=>!slot.paid && (endlessEnabled||slot.goalId!=='endless'));
      copy.append(el('small','',next?this.t(goals.get(next.goalId)!.ru,goals.get(next.goalId)!.en):this.t('Все задания выполнены','All goals complete')));
      const count=el('span','quest-summary-count',`${paid}/${set.slots.length}`);count.setAttribute('aria-label',this.t(`Выполнено ${paid} из ${set.slots.length}`,`${paid} of ${set.slots.length} completed`));
      summary.append(copy,count);
    }else summary.append(copy);
    if(destination!==document.getElementById('goals-body'))panel.append(summary);
    if(!set){panel.append(el('p','muted',save.profile.solvedIds.length<5?this.goalsUnlockText(save):this.t("Сегодня можно продолжить маршрут.", "You can continue the campaign today.")));destination.append(panel);return;}
    for (const [i,slot] of set.slots.entries()) {
      if (!endlessEnabled && !slot.paid && slot.goalId==='endless') continue;
      const goal = goals.get(slot.goalId)!;
      const button = this.button('', () => {this.closeGoals();this.actions.quest(i);});
      button.dataset.quest = String(i);
      button.disabled = this.disabled || slot.paid;
      button.classList.add('quest');
      const copy = el('span','quest-copy');
      copy.append(el('span','',this.t(goal.ru,goal.en)));
      if (!slot.paid && this.actions.questStartsNewRun(i)) copy.append(el('small','quest-action',this.t('Начать новый забег','Start a new run')));
      button.append(copy,el('strong','',slot.paid?`✓ +${config.taskRewardCoins}`:`${slot.progress} / ${slot.target}`));
      panel.append(button);
    }
    panel.append(el('p','muted',set.slots.every(s=>s.paid)?this.t(`План выполнен · +${config.taskAllBonusCoins} монет получены`, `All goals complete · ${config.taskAllBonusCoins} coins earned`):this.t(`За задание +${config.taskRewardCoins}, за весь план ещё +${config.taskAllBonusCoins} монет.`, `Earn ${config.taskRewardCoins} coins per goal and ${config.taskAllBonusCoins} more for the full set.`)));
    if(set.replacements.length)panel.append(el('p','muted',this.t("Недоступная цель заменена. Для новой цели нужно одно действие.", "An unavailable goal was replaced. The new goal takes one action.")));destination.append(panel);
  }
  private dayStatus(save: Save, day: string): string {
    if (day > save.meta.effectiveDay) return this.t('Будет доступно', 'Upcoming');
    if (save.meta.completedDates.includes(day)) return this.t('Решено ✓', 'Solved ✓');
    const current = storedSlot(save, 'daily:' + day)?.attempt;
    if (current?.status === 'out-of-lives') return this.t('Нет жизней', 'Out of lives');
    if (current) return this.t('Партия начата', 'In progress');
    return day === save.meta.effectiveDay ? this.t('Сегодня','Today') : this.t('Доступно', 'Available');
  }

  private remainingLives(value:number):string {
    const count=quantity(this.language,value,'life');
    return this.t(`${value===1?'Осталась':'Осталось'} ${count}`,`${count} left`);
  }

  private dailyBoard(save:Save,day:string):HTMLElement {
    const current=storedSlot(save,'daily:'+day)?.attempt;
    const locked=save.profile.solvedIds.length<config.unlockProposal.dailyAfterNewWins;
    const archived=save.meta.archivedDailyResults?.[day];
    const title=(day===save.meta.effectiveDay?this.t('Сегодня, ','Today, '):'')+this.shortDate(day);
    const action=current?.status==='playing' ? this.t('Продолжить','Continue')
      : archived||current?.status==='won' ? this.t('Открыть результат','View result')
      : current?.status==='out-of-lives' ? this.t('К попытке','View attempt') : this.t('Играть','Play');
    const lifeCount=current?.lives ?? config.dailyLives;
    const caption=locked ? dailyName(this.language)
      : current?.status==='playing'&&lifeCount>0 ? this.remainingLives(lifeCount)
      : current||archived ? this.dayStatus(save,day)
      : quantity(this.language,lifeCount,'life');
    const hero=el('section','daily-selection');
    hero.dataset.day=day;
    const copy=el('div','daily-selection-copy');
    const date=el('time','',title);date.dateTime=day;date.setAttribute('aria-label',this.dateLabel(day));
    copy.append(date,el('small','',caption));
    if(!locked&&(dailyLeagueOffer(save,day)||current?.status==='playing'&&current.leagueDailyPromise))copy.append(el('small','daily-league-bonus',this.t('+7 в Лигу за завершение','+7 League points on completion')));
    const play=this.button(locked?this.unlockText(config.unlockProposal.dailyAfterNewWins):action,()=>archived?this.openArchivedDaily(day,archived):this.actions.daily(day),'daily-play',true);
    play.disabled=this.disabled||locked;
    hero.classList.toggle('locked-entry',locked);
    hero.append(copy,play);
    if(day!==save.meta.effectiveDay) {
      const today=this.button(this.t('Сегодня','Today'),()=>this.actions.selectDay(save.meta.effectiveDay),'daily-today');
      hero.append(today);
    }
    return hero;
  }

  private calendarMonthDestination(save:Save,month:string):string|undefined {
    const start=dailyArchiveStart(save.meta.effectiveDay);
    const first=month+'-01';
    const candidate=start>first?start:first;
    if(candidate.startsWith(month)&&candidate<=save.meta.effectiveDay)return candidate;
    return Object.keys(save.meta.archivedDailyResults??{}).filter(day=>day.startsWith(month)).sort().at(-1);
  }
  private calendarGoMonth(save:Save,month:string,focus:string):void {
    const day=this.calendarMonthDestination(save,month);
    if(day)this.actions.selectDay(day,focus);
    else if(save.meta.monthlyTrophies?.[month])this.actions.trophy(month,focus);
  }
  private openCalendarMonths(save:Save,viewed:string):void {
    const start=dailyArchiveStart(save.meta.effectiveDay).slice(0,7);
    const last=save.meta.effectiveDay.slice(0,7);
    const archive=[...Object.keys(save.meta.monthlyTrophies??{}),...Object.keys(save.meta.archivedDailyResults??{}).map(day=>day.slice(0,7))];
    const months=new Set(archive);
    for(let cursor=new Date(last+'-01T00:00Z');cursor.toISOString().slice(0,7)>=start;cursor.setUTCMonth(cursor.getUTCMonth()-1)){
      months.add(cursor.toISOString().slice(0,7));
    }
    const list=el('div','daily-archive-list');
    for(const month of [...months].sort().reverse()){
      const item=this.button(`${this.monthName(month)} ${month.slice(0,4)}`,()=>{
        this.closeCard();
        this.calendarGoMonth(save,month,'calendar-month-picker');
      },'calendar-pick-'+month);
      if(month===viewed)item.setAttribute('aria-current','true');
      list.append(item);
    }
    document.getElementById('card-title')!.textContent=this.t('Выбрать месяц','Choose month');
    document.getElementById('card-body')!.replaceChildren(list);
    document.getElementById('close-card')!.textContent=this.t('Готово','Done');
    this.showCard('calendar-month-picker');
  }

  private monthGrid(save:Save, viewedMonth?:string):HTMLElement {
    const day = save.meta.effectiveDay;
    const selected=selectedDailyDay(save);
    const month=viewedMonth??selected.slice(0,7);
    const first = calendarDayIndex(month+'-01');
    const [year, number] = month.split('-').map(Number);
    const end = calendarDayIndex(new Date(Date.UTC(year!,number!,1)).toISOString().slice(0,10));
    const grid = el('section','daily-month');
    const title = el('h2','');
    title.id = 'calendar-month';
    title.tabIndex=-1;
    const monthPicker=this.button(`${this.monthName(month)} ${year} ▾`,()=>this.openCalendarMonths(save,month),'calendar-month-picker');
    monthPicker.setAttribute('aria-label',this.t(`Выбрать месяц · ${this.monthName(month)} ${year}`,`Choose month · ${this.monthName(month)} ${year}`));
    monthPicker.setAttribute('aria-haspopup','dialog');
    title.append(monthPicker);
    grid.setAttribute('aria-labelledby',title.id);
    const dates = el('div','month-grid');
    const names = this.language === 'ru' ? ['Пн','Вт','Ср','Чт','Пт','Сб','Вс'] : ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
    for (const name of names) dates.append(el('abbr','month-weekday',name));
    const offset = (new Date(first*86_400_000).getUTCDay()+6)%7;
    for(let i=0;i<offset;i++) dates.append(el('span','month-padding'));
    const solved = new Set(save.meta.completedDates);
    for(let index=first;index<end;index++) {
      const date = dayFromIndex(index);
      const attempt = storedSlot(save,'daily:'+date)?.attempt;
      const available=dailyDayAvailable(save,date);
      const current = date === day;
      const status = solved.has(date) ? 'solved' : attempt?.status === 'playing' ? 'started'
        : attempt?.status === 'out-of-lives' ? 'defeat' : date > day ? 'future' : available ? 'available' : 'closed';
      const button=this.button('',()=>this.actions.selectDay(date),`month-day-${date}`);
      button.className = 'month-day';
      button.dataset.day = date;
      button.dataset.state = status;
      button.disabled = this.disabled || !available || save.profile.solvedIds.length<config.unlockProposal.dailyAfterNewWins;
      if (current) button.setAttribute('aria-current','date');
      button.setAttribute('aria-pressed',String(date===selected));
      if (date===selected) button.classList.add('selected-date');
      const spoken = status==='closed' ? this.t('Дата недоступна','Date unavailable') : this.dayStatus(save,date);
      button.setAttribute('aria-label',`${this.dateLabel(date)} · ${spoken}`);
      const numberLabel = el('span','',String(index-first+1));
      const mark = el('span','month-day-mark',status==='solved'?'✓':status==='started'?'•':status==='defeat'?'×':'');
      mark.setAttribute('aria-hidden','true');
      if(status==='closed')mark.append(toolIcon('lock'));
      button.append(numberLabel,mark);
      dates.append(button);
    }
    for(let index=offset+end-first;index<42;index++)dates.append(el('span','month-padding'));
    const navigation=el('div','month-navigation');
    const status=trophyMonthStatus(save,month);
    navigation.id='month-trophy';navigation.dataset.month=month;navigation.dataset.status=status.kind;navigation.tabIndex=-1;
    const titleBlock=el('div','calendar-month-label');
    const progress=el('span','month-trophy-progress');
    progress.append(toolIcon('trophy'),el('span','',this.t(`Решено ${status.solved} из ${status.total}`,`${status.solved} of ${status.total} solved`)));
    progress.setAttribute('aria-label',status.kind==='earned'?this.t('Трофей получен','Trophy earned'):
      status.kind==='missed'?this.t('Месяц уже нельзя завершить','This month can no longer be completed'):
      this.t(`Решено ${status.solved} из ${status.total}`,`${status.solved} of ${status.total} solved`));
    titleBlock.append(title,progress);
    for(const [shift,label] of [[-1,this.t('Предыдущий месяц','Previous month')],[1,this.t('Следующий месяц','Next month')]] as const){
      const nextMonth=new Date(Date.UTC(year!,number!-1+shift,1)).toISOString().slice(0,7);
      const availableDay=this.calendarMonthDestination(save,nextMonth);
      const earned=Boolean(save.meta.monthlyTrophies?.[nextMonth]);
      const id=shift<0?'calendar-prev-month':'calendar-next-month';
      const arrow=this.button(shift<0?'‹':'›',()=>this.calendarGoMonth(save,nextMonth,id),id);
      arrow.className='month-arrow';arrow.setAttribute('aria-label',label);arrow.disabled=this.disabled||!earned&&!availableDay;
      if(shift<0)navigation.append(arrow,titleBlock);else navigation.append(arrow);
    }
    const archive=this.calendarArchiveButton(save);
    if(archive)titleBlock.append(archive);
    grid.append(navigation,dates);
    return grid;
  }

  private openArchivedDaily(day:string,receipt:Completion):void {
    const body=document.getElementById('card-body')!;
    document.getElementById('card-title')!.textContent=this.t('Решённая задача дня','Solved daily puzzle');
    body.replaceChildren(dateTicket(day,this.language),el('p','',this.dateLabel(day)),
      el('p','',this.t(`Получено: ${receipt.coins} монет · ${receipt.xp} XP`,`Earned: ${receipt.coins} coins · ${receipt.xp} XP`)));
    document.getElementById('close-card')!.textContent=this.t('Готово','Done');
    this.showCard('daily-play');
  }

  private calendarArchiveButton(save:Save):HTMLButtonElement|undefined {
    const trophies=Object.keys(save.meta.monthlyTrophies??{}).sort().reverse();
    const old=[save.attempt,...Object.values(save.meta.inactive).map(slot=>slot.attempt)]
      .filter(attempt=>canResumeDaily(attempt)&&!dateAvailable(save.meta.effectiveDay,attempt.dayKey!));
    const archived=new Map<string,string>();
    for(const day of Object.keys(save.meta.archivedDailyResults??{}).sort().reverse()){
      const month=day.slice(0,7);if(!archived.has(month)&&!trophies.includes(month))archived.set(month,day);
    }
    if(!trophies.length&&!old.length&&!archived.size)return;
    const button=this.button(this.t('Архив','Archive'),()=>{
      const body=document.getElementById('card-body')!;
      document.getElementById('card-title')!.textContent=this.t('Архив задач дня','Daily archive');
      document.getElementById('close-card')!.textContent=this.t('Готово','Done');
      const list=el('div','daily-archive-list');
      const add=(label:string,action:()=>void)=>{const item=this.button(label,()=>{this.closeCard();action();});list.append(item);return item;};
      for(const {dayKey} of old){
        const day=dayKey!;
        add(this.t(`Продолжить · ${this.dateLabel(day)}`,`Continue · ${this.dateLabel(day)}`),()=>this.actions.selectDay(day)).id=`resume-${day}`;
      }
      for(const month of trophies){
        const item=add(`${this.monthName(month)} ${month.slice(0,4)}`,()=>this.actions.trophy(month));
        item.dataset.trophy=month;item.prepend(this.monthSeal(month));
      }
      for(const [month,day] of archived)add(`${this.monthName(month)} ${month.slice(0,4)}`,()=>this.actions.selectDay(day));
      body.replaceChildren(list);this.showCard('trophy-archive');
    },'trophy-archive');
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-label',this.t(`Архив · трофеев ${trophies.length} · незаконченных задач ${old.length}`,`Archive · ${trophies.length} trophies · ${old.length} unfinished boards`));
    return button;
  }

  private monthSeal(month:string):HTMLElement {
    const seal=el('span','month-seal');seal.setAttribute('aria-hidden','true');
    seal.append(el('b','',month.slice(5)),el('span','',month.slice(0,4)));return seal;
  }

  private progressMeter(value:number,total:number,label:string):HTMLElement {
    const bar=el('span','meta-progress');bar.setAttribute('role','progressbar');bar.setAttribute('aria-label',label);
    bar.setAttribute('aria-valuemin','0');bar.setAttribute('aria-valuemax',String(total));bar.setAttribute('aria-valuenow',String(Math.min(total,value)));
    bar.style.setProperty('--meta-progress',`${100*Math.min(1,value/total)}%`);return bar;
  }

  private calendar(save:Save):void {
    const selected=selectedDailyDay(save);
    const trophyMonth=save.meta.calendarTrophyMonth;
    if(trophyMonth){
      const back=this.button(this.t('К сегодняшней задаче','Back to today'),()=>this.actions.selectDay(save.meta.effectiveDay),'daily-today');
      this.root.append(this.monthGrid(save,trophyMonth),back);
    }else {
      this.root.append(this.dailyBoard(save,selected),this.monthGrid(save));
      const calendarProgress=el('div','calendar-progress');
      if(save.profile.solvedIds.length>=config.unlockProposal.dailyAfterNewWins)calendarProgress.append(this.streakEntry(save));
      calendarProgress.append(this.goalsEntry(save,'calendar-goals'));
      this.root.append(calendarProgress);
      if(this.actions.reminderChoice&&save.meta.dailyReminder===undefined&&save.meta.dailyStreak?.since===save.meta.effectiveDay
        && selected===save.meta.effectiveDay){
        this.root.append(this.reminderOffer('daily',this.t('Напоминать о задаче дня около 19:00, если она ещё не решена?','Get a reminder around 7 pm if the Daily is still unsolved?'),
          this.actions.reminderChoice,this.disabled));
      }

    }
  }

  private reminderOffer(channel:'daily'|'league',prompt:string,choose:(choice:DailyReminderChoice)=>void,disabled:boolean):HTMLElement {
    const offer=el('section','hub-panel daily-reminder-offer');
    const allow=this.button(this.t('Напоминать','Remind me'),()=>choose('enabled'),channel+'-reminder-allow',true);
    const decline=this.button(this.t('Не напоминать','No reminders'),()=>choose('declined'),channel+'-reminder-decline');
    allow.disabled=decline.disabled=disabled;
    offer.append(el('p','',prompt),allow,decline);
    return offer;
  }

  private streakEntry(save:Save):HTMLButtonElement {
    const streak=dailyStreakView(save),id='daily-streak';
    const dayCount=(n:number)=>quantity(this.language,n,'day');
    const button=this.button('',()=>{
      const body=document.getElementById('card-body')!,records=el('div','daily-streak-records');
      document.getElementById('card-title')!.textContent=this.t('Серия задач дня','Daily streak');
      document.getElementById('close-card')!.textContent=this.t('Готово','Done');
      for(const [label,count] of [[this.t('Сейчас','Current'),streak.count],[this.t('Рекорд','Best'),streak.best]] as const){
        const record=el('div','profile-record');record.append(el('span','',label),el('strong','',dayCount(count)));records.append(record);
      }
      body.replaceChildren(records,el('p','',this.t('Решайте задачу в её день, чтобы продолжить серию.','Solve each Daily on its date to keep the streak.')));
      if(!streak.count&&streak.best)body.append(el('p','muted',this.t('Серия прервалась. Рекорд сохранён.','Your streak ended. Your best is saved.')));
      if(save.meta.dailyStreak){
        const since=this.dateLabel(save.meta.dailyStreak.since);
        body.append(el('p','muted',this.t(`Учёт с ${since}`,`Tracking since ${since}`)));
      }
      this.showCard(id);
    },id);
    const chevron=el('span','','›');chevron.setAttribute('aria-hidden','true');
    button.append(el('span','',streak.count?this.t(`Серия · ${dayCount(streak.count)}`,`Streak · ${dayCount(streak.count)}`):this.t('Серия задач дня','Daily streak')),chevron);
    button.setAttribute('aria-haspopup','dialog');
    return button;
  }

  confirmReminderOpen(open:()=>void,league=false):void {
    const body=document.getElementById('card-body')!;
    document.getElementById('card-title')!.textContent=league?this.t('Открыть Лигу','Open League'):this.t('Вернуться к задаче дня','Return to Daily');
    document.getElementById('close-card')!.textContent=this.t('Оставить партию','Keep playing');
    body.replaceChildren(el('p','',this.t('У вас открыта другая партия.','You have another puzzle open.')),
      this.button(league?this.t('Открыть Лигу','Open League'):this.t('Открыть День','Open Daily'),()=>{this.closeCard();open();},league?'open-league-notification':'open-daily-notification'));
    this.showCard('level');
  }
  private album(save: Save): void {
    const total = save.profile.fragments;
    const assembled = Math.floor(total / partCount);
    const limit = config.cards.length;
    const summary = assembled === limit ? this.t('Мастерская собрана','Workshop complete')
      : this.t(`${assembled} из ${limit} приборов`, `${assembled} of ${limit} instruments`);
    const collection=el('section','collection-overview');
    collection.append(el('p','collection-summary',summary),el('span','collection-parts',this.t(`${total} / ${limit*partCount} деталей`,`${total} / ${limit*partCount} parts`)),
      this.progressMeter(total,limit*partCount,this.t('Коллекция мастерской','Workshop collection')));
    this.root.append(collection);
    if (assembled === limit) {
      const complete = el('div','collection-complete');
      complete.append(menuIcon('workshop'),el('strong','',this.t(`${limit} из ${limit} приборов`,`${limit} of ${limit} instruments`)),el('span','muted',this.t('Вся коллекция собрана','The collection is complete')));
      this.root.append(complete);
    }
    if (assembled < limit) {
      const parts = partsOnShelf(total, assembled);
      const bench = this.button('', () => this.openCard(assembled, parts, 'workbench','current'), 'workbench');
      bench.classList.add('workbench');
      bench.setAttribute('aria-haspopup','dialog');
      const art = this.art(assembled, parts, 'next');
      art.setAttribute('aria-hidden','true');
      const copy = el('span','workbench-copy');
      copy.append(el('strong','',this.toolTitle(assembled)),
        el('span','',this.t(`${parts} из 4 частей`, `${parts} of 4 parts`)));
      const progress = workshopTarget(save.profile.solvedIds.length,total);
      if (progress) copy.append(el('span','workbench-next',this.t(
        `До следующей детали ${boardsLabel(progress.remaining,this.language)} · ${this.partName(assembled,parts)}`,
        `${boardsLabel(progress.remaining,this.language)} to the next part · ${this.partName(assembled,parts)}`)));
      bench.append(art,copy);
      this.root.append(bench);
    }

    this.root.append(el('h2','collection-shelf-title',this.t('Полка','Shelf')));
    const grid = el('div','album-grid');
    config.cards.forEach((card, index) => {
      const parts = partsOnShelf(total,index);
      const id = `instrument-card-${card.id}`;
      const view=parts===partCount?'assembled':index===assembled?'current':'future';
      const button = this.button('', () => this.openCard(index,parts,id,view), id);
      button.dataset.card = card.id;
      button.dataset.assembly = parts === partCount ? 'complete' : index === assembled ? 'current' : 'pending';
      button.classList.add('collection-card');
      button.setAttribute('aria-haspopup','dialog');
      const art = this.art(index, parts, parts || index === assembled ? 'next' : 'outline');
      art.setAttribute('aria-hidden','true');
      button.append(art, el('strong','',this.toolTitle(index)));
      if(view==='future') button.append(el('span','muted',this.t('Позже в коллекции','Later in the collection')),
        el('span','muted',this.instrumentUnlockLabel(index)));
      else button.append(el('span','muted',view==='assembled'?this.t('✓ Собрано','✓ Assembled'):this.t('На верстаке','On the bench')));
      grid.append(button);
    });
    this.root.append(grid);
  }
  private profile(save: Save): void {
    const p = save.profile;
    const c = save.career;
    this.heading(this.t('Профиль', 'Profile'));
    const rank = this.button('', () => this.openRank(save, 'profile-rank'), 'profile-rank');
    rank.classList.add('mode-option');
    rank.setAttribute('aria-haspopup', 'dialog');
    const rankCopy = el('span', 'quick-copy');
    const xpLeft=rankThreshold(p.rank)-p.xp;
    rankCopy.append(el('strong','',this.t('Следующая цель','Next goal')),
      el('span','quick-status',this.t(`До ранга ${p.rank+1} ещё ${xpLeft} XP`,`${xpLeft} XP to rank ${p.rank+1}`)));
    rank.append(rankCopy,this.arrow());

    const latest = Object.entries(c.achievements).reduce<string | undefined>((id, [candidate, entry]) =>
      !id || entry.earnedAt >= c.achievements[id]!.earnedAt ? candidate : id, undefined);
    const achievement = config.achievements.find(badge => badge.id === latest);
    const header = el('section','profile-hero');
    const identity=el('div','profile-identity');
    identity.append(rank);
    if (achievement) {
      const recent = el('div','profile-achievement');
      const achieved = achievementIcon(achievement.id,true);
      achieved.setAttribute('aria-hidden','true');
      const caption=el('span','achievement-copy');
      caption.append(el('span','muted',this.t('Последний знак','Latest badge')),
        el('strong','',this.t(achievement.titleRU,achievement.titleEN)));
      recent.append(achieved,caption);
      identity.append(recent);
    } else {
      const first = config.achievements.find(badge=>badge.metric==='distinctWins');
      if (first) identity.append(el('p','achievement-goal',this.t('Решите первое поле','Solve your first board')));
    }
    header.append(leagueAvatar('self',save.settings.avatarIndex??0),identity);
    this.root.append(header);
    const overview = el('dl','profile-overview');
    for (const [label, value] of [
      [this.t('Кампания','Campaign'), `${p.campaignCursor}/${campaignRoute(save).length}`],
      [this.t('Головоломки дня','Daily puzzles'), String(save.meta.completedDates.length)],
      [this.t('Приборы','Instruments'), `${Math.floor(p.fragments/partCount)}/${config.cards.length}`],
    ] as const) {
      const item = el('div');
      item.append(el('dt','',label), el('dd','',value));
      overview.append(item);
    }
    const records = el('section','hub-panel profile-records');
    records.append(el('h2','',this.t('Рекорды Endless','Endless records')));
    const bank = c.records[recordVersion];
    for (const [title, record] of [[this.t('Самостоятельно','Solo'),bank.solo], [this.t('С помощью','Assisted'),bank.assisted]] as const) {
      const entry = el('div','profile-record');
      const score = record ? this.t(`${record.score} очк. · ${record.boards} пол.`, `${record.score} pts · ${record.boards} boards`) : '—';
      entry.append(el('span','',title), el('strong','',score));
      records.append(entry);
    }
    if (endlessEnabled && (!bank.solo || !bank.assisted)) records.append(el('p','muted',this.t(
      'Завершите забег Endless. Подсказки учитываются в отдельном рекорде.',
      'Finish an Endless run. Runs with hints have a separate record.')));
    if (c.run && c.run.status !== 'ended') records.append(el('p','muted',endlessEnabled ? this.t(
      `Текущий забег · ${c.run.score} очк. · ${c.run.solvedStages} пол. Итог появится после завершения.`,
      `Current run · ${c.run.score} pts · ${c.run.solvedStages} boards. Finish it to record the result.`) : this.t(
      `Сохранённый забег · ${c.run.score} очк. · ${c.run.solvedStages} пол.`,
      `Saved run · ${c.run.score} pts · ${c.run.solvedStages} boards.`)));
    const workshop=this.button('',()=>this.actions.navigate('album'),'profile-workshop');
    workshop.classList.add('profile-workshop');
    const workshopCopy=el('span','quick-copy');workshopCopy.append(el('strong','',this.t('Мастерская','Workshop')),el('span','quick-status',this.t(`${p.fragments}/48 деталей · ${Math.floor(p.fragments/4)}/${config.cards.length} приборов`,`${p.fragments}/48 parts · ${Math.floor(p.fragments/4)}/${config.cards.length} instruments`)));
    workshop.append(menuIcon('workshop'),workshopCopy);
    workshop.append(this.arrow());
    workshop.disabled=this.disabled||p.solvedIds.length<config.collection.fragmentWinThresholds[0]!;
    if(workshop.disabled&&!this.disabled){
      const remaining=this.unlockText(config.collection.fragmentWinThresholds[0]!);
      workshop.classList.add('locked-entry');workshopCopy.querySelector('.quick-status')!.textContent=remaining;
      workshop.setAttribute('aria-label',this.t('Мастерская','Workshop')+' · '+remaining);
    }
    this.root.append(overview);
    if(leagueEnabled)this.root.append(leagueEntry(save,()=>this.actions.navigate('league'),this.disabled,'profile'));
    const raceSummary=this.actions.race&&raceProfileSummary(save);
    if(raceSummary)this.root.append(raceSummary);
    if(save.profile.solvedIds.length>=config.unlockProposal.dailyAfterNewWins)this.root.append(this.streakEntry(save));
    this.root.append(workshop);
    const archive=this.calendarArchiveButton(save);if(archive)this.root.append(archive);

    const stats = el('details','hub-panel profile-details');
    stats.id = 'profile-statistics';
    stats.append(el('summary','',this.t('Статистика по режимам','Statistics by mode')),
      el('p','muted',this.t(`Разных полей ${p.solvedIds.length} · Полных планов дня ${save.meta.setReceipts.length}`,
        `Unique boards ${p.solvedIds.length} · Daily goal sets ${save.meta.setReceipts.length}`)));
    if (c.partialHistory) stats.append(el('p','muted',this.t(
      `Подробный учёт с ${this.dateLabel(profileDay(c.since,p.timeZone))}. Старые уникальные победы сохранены.`,
      `Detailed tracking since ${this.dateLabel(profileDay(c.since,p.timeZone))}. Earlier unique wins still count.`)));
    const labels={campaign:this.t('Кампания','Campaign'),free:this.t('Свободная','Free Play'),daily:this.t('День','Daily'),endless:'Endless'};
    const modeButtons=el('div','profile-filters');
    modeButtons.setAttribute('role','group');
    modeButtons.setAttribute('aria-label',this.t('Режим статистики','Statistics mode'));
    const statsBody=el('div','profile-stats-content');
    const update=()=>{
      for(const button of modeButtons.querySelectorAll('button'))button.setAttribute('aria-pressed',String(button.dataset.mode===this.statMode));
      statsBody.replaceChildren(this.profileStatistics(save,labels[this.statMode],update));
    };
    const hasEndlessHistory = Boolean(c.run || bank.solo || bank.assisted);
    for(const mode of ['campaign','free','daily','endless'] as const) {
      if (mode==='endless' && !endlessEnabled && !hasEndlessHistory) continue;
      const filter=this.button(labels[mode],()=>{this.statMode=mode;update();},`stats-filter-${mode}`);
      filter.dataset.mode=mode;
      modeButtons.append(filter);
    }
    update();
    stats.append(modeButtons,statsBody);
    this.root.append(stats);
    if (endlessEnabled || hasEndlessHistory) this.root.append(records);

    const badges = el('details','hub-panel profile-details');
    badges.id = 'profile-badges';
    const earnedCount = Object.keys(c.achievements).length;
    const shownBadges = config.achievements.filter(badge => endlessEnabled || badge.metric!=='bestBoardsInRun' || c.achievements[badge.id]);
    badges.append(el('summary','',this.t(`Достижения · ${earnedCount}/${shownBadges.length}`,
      `Achievements · ${earnedCount}/${shownBadges.length}`)));
    for (const badge of [...shownBadges.filter(badge=>!c.achievements[badge.id]),...shownBadges.filter(badge=>c.achievements[badge.id])]) {
      const earned = c.achievements[badge.id];
      const row = el('div','badge');
      row.dataset.badge = badge.id;
      row.classList.toggle('earned', !!earned);
      const value=Math.min(badge.threshold,achievementValue(save,badge.metric));
      const metric={distinctWins:this.t('Разные решённые поля','Different boards solved'),dailyDates:this.t('Решённые даты','Daily dates solved'),fullSets:this.t('Полные планы дня','Full daily goal sets'),bestBoardsInRun:this.t('Полей за один забег','Boards in one run'),completedCards:this.t('Собранные приборы','Instruments collected'),rank:this.t('Достигнутый ранг','Rank reached')}[badge.metric]??this.t('Прогресс','Progress');
      row.append(achievementIcon(badge.id,!!earned),el('strong','',!earned&&badge.id==='first'?this.t('Решите первое поле','Solve your first board'):`${earned ? '✓ ' : ''}${this.t(badge.titleRU,badge.titleEN)}`),
        el('span','muted',earned ? this.t(`Получено · ${this.dateLabel(profileDay(earned.earnedAt,p.timeZone))}`,`Earned · ${this.dateLabel(profileDay(earned.earnedAt,p.timeZone))}`)
          : `${metric} · ${value} / ${badge.threshold}`));
      if(!earned)row.append(this.progressMeter(value,badge.threshold,metric));
      badges.append(row);
    }
    this.root.append(badges);
    if(import.meta.env.MODE==='content-lab'||import.meta.env.MODE==='league-lab'||import.meta.env.MODE==='win-rv-lab'){
      const fields=el('details','hub-panel');fields.id='extra-fields';fields.append(el('summary','',this.t('Дополнительные поля','Additional boards')),this.button(this.t('Новые поля','New boards'),()=>{location.href='content-lab.html';},'content-lab-open'));this.root.append(fields);
    }
  }
  private profileStatistics(save:Save,label:string,update:()=>void):HTMLElement {
    const mode=this.statMode;
    const totals=save.career.modes[mode];
    const box=el('div','stats-mode');
    box.dataset.stats=mode;
    box.append(el('h3','',label));
    if(mode==='free')box.append(el('p','muted',this.t('Общий учёт Спокойной игры и Испытания.','Combined statistics for Relax and Challenge.')));
    if(mode==='campaign') {
      const choices=el('div','profile-filters difficulty-filters');
      choices.setAttribute('role','group');
      choices.setAttribute('aria-label',this.t('Сложность кампании','Campaign difficulty'));
      const names={all:this.t('Все','All'),easy:this.t('Легко','Easy'),standard:this.t('Обычно','Normal'),
        hard:this.t('Сложно','Hard'),expert:this.t('Эксперт','Expert')};
      for(const difficulty of ['all','easy','standard','hard','expert'] as const) {
        const id=`stats-difficulty-${difficulty}`;
        const filter=this.button(names[difficulty],()=>{
          this.statDifficulty=difficulty;
          update();
          document.getElementById(id)?.focus({preventScroll:true});
        },id);
        filter.setAttribute('aria-pressed',String(this.statDifficulty===difficulty));
        choices.append(filter);
      }
      box.append(choices);
      if(this.statDifficulty!=='all') {
        const sequence=campaignRoute(save);
        const matches=(id:string)=>getPuzzle(id).difficulty===this.statDifficulty;
        const completed=sequence.slice(0,save.profile.campaignCursor).filter(matches).length;
        const count=sequence.filter(matches).length;
        box.append(el('p','campaign-band-progress',this.t(`Пройдено по маршруту · ${completed}/${count}`,`Route completed · ${completed}/${count}`)));
        return box;
      }
    }
    const rows=el('dl','stat-rows');
    for(const [ru,en,value] of [
      ['Попытки','Attempts',totals.starts],['Завершения','Completions',totals.completions],
      ['Активное время','Time played',formatDuration(totals.seconds,this.language)],
      ['Ошибки','Mistakes',totals.mistakes],['Отмены','Undos',totals.undos],['Перезапуски','Restarts',totals.restarts],
      ['Объяснения','Explanations',totals.explains],['Раскрытия чисел','Reveals',totals.reveals],
    ] as const) {
      const row=el('div');
      row.append(el('dt','',this.t(ru,en)),el('dd','',String(value)));
      rows.append(row);
    }
    if(!totals.starts&&!totals.completions)box.append(el('p','muted',this.t('В этом режиме ещё нет записанных партий.','No recorded games in this mode yet.')));
    box.append(rows);
    return box;
  }

  openInstrumentReward(save: Save): void {
    if (this.reward.hidden || this.reward.disabled || this.dialog.open) return;
    const award = instrumentAward(save.result);
    if (!award) return;
    this.language = save.settings.language;
    this.closeResultAwards();
    this.openCard(award.index, award.parts, 'result-awards-open','receipt');
  }

  private nextPartLabel(index:number,parts:number):string {
    return this.t(`Следующая деталь · ${config.cards[index]!.partsRU[parts]}`,`Next part · ${partsEN[index]![parts]}`);
  }

  private instrumentUnlockLabel(index:number):string {
    return this.unlockText(config.collection.fragmentWinThresholds[index*partCount]!);
  }

  private openCard(index: number, parts: number, trigger: string, view:CardView): void {
    const card = config.cards[index]!;
    const body = document.getElementById('card-body')!;
    const names = this.language === 'en' ? partsEN[index]! : card.partsRU;
    document.getElementById('card-title')!.textContent = this.toolTitle(index);
    document.getElementById('close-card')!.textContent = view==='receipt'
      ? this.t('К результату','Back to result') : this.t('В мастерскую','Back to workshop');
    body.replaceChildren(this.art(index,parts,view==='future'?'outline':view==='current'?'next':'earned'));
    const status=parts===partCount?this.t('Собрано · 4/4','Assembled · 4/4')
      : view==='future'?this.t('Позже в коллекции','Later in the collection')
      : view==='receipt'?this.t(`На момент награды · ${parts}/4`,`At the time of the reward · ${parts}/4`)
      : this.t(`Собрано · ${parts}/4`,`Assembled · ${parts}/4`);
    body.append(el('p','next-part',status));
    if(view==='future')body.append(el('p','muted',this.instrumentUnlockLabel(index)));
    if(view==='current')body.append(el('p','next-part',this.nextPartLabel(index,parts)));
    const list = el('ol', 'parts-list');
    names.forEach((name, i) => list.append(el('li', i < parts ? 'earned' : '', `${i < parts ? '✓ ' : ''}${name}`)));
    body.append(list);
    this.showCard(trigger);
  }

  private showCard(trigger: string): void {
    this.returnTarget = trigger;
    this.cardReturnScroll=this.root.dataset.screen==='album'?this.root.scrollTop:undefined;
    this.actions.blocking(true);
    this.dialog.showModal();
    const title=document.getElementById('card-title')!;
    title.tabIndex=-1;
    navigationFocus(title);
    this.dialog.scrollTop=0;
    document.getElementById('card-body')!.scrollTop=0;
  }

  hideInstrumentReward(): void {
    this.reward.hidden = true;
    this.reward.classList.remove('arrived');
  }

  private renderUnlockAction(save:Save,detail:HTMLElement,disabled:boolean):void {
    const modes=availableUnlockModes(save.result?.unlockedModes);
    const double=modes.includes('endless') && (modes.includes('challenge') || challengeUnlockWins===config.unlockProposal.endlessAfterNewWins);
    const daily=modes.includes('daily');
    const label=double?this.t('Выбрать новый режим','Choose a new mode')
      : daily?this.t('Открыть задачу дня','Open Daily challenge')
      : modes.includes('challenge')?this.t('Попробовать испытание','Try Challenge')
      : modes.includes('endless')?this.t('Попробовать Endless','Try Endless')
      : product.candidate?this.t('Свободная игра','Free Play'):this.t('Попробовать спокойную игру','Try Relax');
    const action=detail.querySelector('button') ?? this.button('',()=>{},'result-unlock');
    action.className='win-unlock-action';
    if(action.textContent!==label)action.textContent=label;
    action.disabled=disabled;
    action.onclick=()=>{
      if(double) {
        this.showChoice(save,'unlocked',action);
      } else if(daily) this.actions.daily(save.meta.effectiveDay);
      else if(product.candidate&&modes.includes('free'))this.openDifficulty(save,action);
      else if(modes.includes('challenge')) this.actions.free('challenge');
      else if(modes.includes('endless')) this.actions.endless();
      else this.actions.free('relax');
    };
    if(double){action.setAttribute('aria-haspopup','dialog');action.setAttribute('aria-controls','game-choice');}
    else {action.removeAttribute('aria-haspopup');action.removeAttribute('aria-controls');}
    if(!detail.contains(action))detail.replaceChildren(action);
  }

  private resultRenderKey:string|undefined;
  hideResultAwards():void {this.resultRenderKey=undefined;this.closeResultAwards();}

  renderResult(save:Save,disabled:boolean):void {
    const r=save.result;
    if(!r)return;
    const panel=document.getElementById('result-meta')!;
    const league=document.getElementById('result-league-open') as HTMLButtonElement;
    const discoveries=document.getElementById('result-discoveries')!;
    const slot=document.getElementById('result-rare')!;
    const summary=document.getElementById('result-awards-open') as HTMLButtonElement;
    const day=save.meta.effectiveDay,done=save.meta.completedDates.includes(day),quests=save.meta.quests;
    const paid=quests?.slots.filter(q=>q.paid).length??0;
    const seen=save.meta.discovery?.seen;
    const unseen=(key:DiscoveryKey)=>Boolean(r.discoveryOffers?.includes(key)&&!seen?.includes(key));
    const candidate=product.candidate&&save.attempt.mode!=='endless';
    const free=candidate&&unseen('free')&&discoveryAvailable(save,'free');
    const daily=candidate&&discoveryAvailable(save,'daily');
    const workshop=candidate&&unseen('workshop');
    const showLeague=leagueEnabled&&discoveryAvailable(save,'league')&&!save.leagueReceiptQuarantine?.[r.id]&&!save.leagueReceiptQuarantine?.[`${save.meta.activeSlot}:${r.id}`]&&
      (!!r.league||candidate&&unseen('league'));
    const dailyResult=save.attempt.mode==='daily';
    const trophyPrimary=dailyResult&&Boolean(r.dailyTrophyMonth);
    const risePrimary=dailyResult&&!trophyPrimary&&showLeague&&r.league?.fromPlace!==undefined&&r.league.toPlace!==undefined&&r.league.toPlace<r.league.fromPlace;
    const featured=trophyPrimary||risePrimary;
    const resultBody=document.getElementById('result-body')!,rewards=document.getElementById('result-rewards')!;
    const race=save.meta.starRace;
    const raceOutcome=this.actions.race&&race?.last?.attemptId===save.attempt.id?race.last:undefined;
    const raceDiscovery=Boolean(this.actions.race&&unseen('race'));
    const raceOffer=Boolean(this.actions.raceInvite?.()&&!raceOutcome&&!raceDiscovery&&!workshop&&!free&&!(showLeague&&unseen('league'))&&!r.rankUps&&!r.dailyTrophyMonth&&!r.badges?.length&&!instrumentAward(r));
    const key=[r.id,this.language,day,done,paid,!!quests,free,daily,showLeague,workshop,raceOutcome?.id,raceDiscovery,raceOffer,seen?.join(',')].join(':');
    league.disabled=disabled;
    summary.disabled=disabled;
    this.reward.disabled=disabled&&!this.resultAwards.open;
    for(const button of panel.querySelectorAll('button'))button.disabled=disabled&&!this.resultAwards.open;
    if(this.resultRenderKey===key)return;
    this.resultRenderKey=key;

    const make=(id:string,label:string,feature:DiscoveryKey,action:(button:HTMLButtonElement)=>void)=>{
      const button=this.button(label,()=>{
        void this.actions.discover().catch(()=>{}).then(()=>{
          this.closeResultAwards();
          action(button);
        });
      },id);
      button.disabled=false;
      if(unseen(feature))button.dataset.discovery=feature;
      return button;
    };
    league.hidden=!showLeague;
    if(unseen('league'))league.dataset.discovery='league';else delete league.dataset.discovery;
    league.onclick=this.actions.openResultLeague;
    panel.replaceChildren();
    if(daily||candidate&&quests){
      const cluster=el('div','result-meta-row');
      if(daily){
        const label=unseen('daily')?this.t('Открыта задача дня','Daily unlocked')
          :done?this.t('Задача дня ✓','Daily solved ✓'):this.t('Задача дня','Daily challenge');
        const button=make('result-daily-open',label,'daily',()=>done?this.actions.navigate('calendar',false,true):this.actions.daily(day));
        button.prepend(dateTicket(day,this.language,true));cluster.append(button);
      }
      if(quests)cluster.append(make('result-goals',this.t(`Задания ${paid}/3`,`Goals ${paid}/3`),'goals',
        ()=>this.openGoals(save,'result-goals')));
      for(const button of cluster.querySelectorAll('button'))button.disabled=disabled&&!this.resultAwards.open;
      panel.append(cluster);
    }
    panel.hidden=!panel.childElementCount;
    const closeAwards=document.getElementById('result-awards-close')!;
    if(featured&&panel.parentElement!==this.resultAwards)this.resultAwards.insertBefore(panel,closeAwards);
    else if(!featured&&panel.parentElement!==resultBody)resultBody.append(panel);
    slot.classList.toggle('result-featured-trophy',trophyPrimary);
    league.classList.toggle('result-featured-league',risePrimary);
    if(trophyPrimary)resultBody.insertBefore(slot,rewards);else resultBody.append(slot);
    if(risePrimary)resultBody.insertBefore(league,rewards);else document.getElementById('result-race-podium')!.after(league);

    const labels:string[]=[];
    const direct:HTMLButtonElement[]=[];
    const trophy=document.getElementById('daily-trophy-result')!;
    trophy.hidden=!r.dailyTrophyMonth;
    trophy.replaceChildren();
    if(r.dailyTrophyMonth){
      const label=this.t(`Трофей за ${this.monthName(r.dailyTrophyMonth)}`,`${this.monthName(r.dailyTrophyMonth)} trophy`);
      trophy.append(this.monthSeal(r.dailyTrophyMonth),el('span','',label));
      labels.push(label);
    }
    const award=instrumentAward(r);
    this.reward.hidden=!award;
    if(award){
      const {index,parts}=award;
      const label=parts===partCount?this.t(`${this.toolTitle(index)} · собрано 4/4`,`${this.toolTitle(index)} · assembled 4/4`)
        :`${this.partName(index,parts-1)} · ${parts}/4`;
      const art=this.art(index,parts);
      art.querySelector(`[data-part="${parts}"]`)?.classList.add('fitted-now');
      this.reward.dataset.complete=String(parts===partCount);
      this.reward.replaceChildren(art,el('span','instrument-reward-label',label));
      labels.push(label);direct.push(this.reward);
    }
    const badges=document.getElementById('result-badges')!;
    badges.replaceChildren();
    for(const id of r.badges??[]){
      const badge=config.achievements.find(b=>b.id===id);
      if(!badge)continue;
      const label=this.t(badge.titleRU,badge.titleEN),row=el('p','result-badge');
      const copy=el('span','',label);
      if(id==='first')copy.append(el('small','badge-reason',this.t('За первое решённое поле','For solving your first board')));
      row.append(achievementIcon(id,true),copy);badges.append(row);
      labels.push(id==='first'?this.t('Знак «Первая запись»','First entry badge'):label);
    }
    badges.hidden=!badges.childElementCount;
    const goal=document.getElementById('relax-goal-result')!;
    goal.hidden=product.candidate||!r.trackGoal&&r.relaxGoalProgress===undefined;
    if(!goal.hidden){
      goal.textContent=r.trackGoal?this.trackGoalText(r.trackGoal.id,r.trackGoal.progress)
        :this.trackGoalText('relax-easy-v1',r.relaxGoalProgress!);
      labels.push(goal.textContent);
    }
    const detail=document.getElementById('result-detail')!;
    const announcement=!product.candidate&&unlockAnnouncement(this.language,r.unlockedModes);
    detail.hidden=!announcement;
    detail.replaceChildren();
    if(announcement){
      this.renderUnlockAction(save,detail,false);
      labels.push(announcement);
    }
    discoveries.replaceChildren();
    const addDiscovery=(button:HTMLButtonElement)=>{
      discoveries.append(button);labels.push(button.textContent!);direct.push(button);
    };
    if(free)addDiscovery(make('result-free',this.t('Свободная игра открыта','Free Play unlocked'),'free',
      ()=>this.openDifficulty(save,summary)));
    if(workshop)addDiscovery(make('result-workshop-open',this.t('Открыта мастерская','Workshop unlocked'),'workshop',
      ()=>this.actions.navigate('album')));
    if(raceDiscovery)addDiscovery(make('result-race-discover',this.t('Открыта гонка звёзд','Star Race unlocked'),'race',
      ()=>this.actions.race?.('result',summary)));
    if(raceOffer){
      const button=this.button(this.t('Гонка звёзд','Star Race'),
        ()=>{this.closeResultAwards();this.actions.race?.('result',summary);},'result-race-invite');
      button.disabled=false;
      addDiscovery(button);
    }
    discoveries.hidden=!discoveries.childElementCount;

    const otherRewards=trophyPrimary?Math.max(0,labels.length-1):labels.length;
    if(featured&&!panel.hidden&&!labels.length)labels.push(this.t('Календарь и задания','Calendar and goals'));
    const single=labels.length===1&&!featured?direct[0]:undefined;
    const caption=trophyPrimary?labels[0]!+(otherRewards?this.t(` · ещё ${otherRewards}`,` · +${otherRewards}`):''):labels.length<=1?labels[0]??'':this.t(`Новые награды · ${labels.length}`,`New rewards · ${labels.length}`);
    slot.hidden=!labels.length;
    slot.dataset.labels=JSON.stringify(labels);
    summary.dataset.caption=caption;
    summary.textContent=caption;
    if(single?.dataset.discovery)summary.dataset.discovery=single.dataset.discovery;else delete summary.dataset.discovery;
    if(raceOffer&&single?.id==='result-race-invite'){
      summary.dataset.raceInvite='true';
      const dismiss=this.button(this.t('Не сейчас','Not now'),()=>this.actions.dismissRaceInvite?.(),'result-race-dismiss');
      slot.querySelector('#result-race-dismiss')?.remove();
      slot.append(dismiss);
    }else{
      delete summary.dataset.raceInvite;
      slot.querySelector('#result-race-dismiss')?.remove();
    }
    const controls=single===this.reward?'card-dialog':single?.id==='result-free'?'game-choice':single?undefined:'result-awards';
    if(controls){
      summary.setAttribute('aria-controls',controls);
      summary.setAttribute('aria-haspopup','dialog');
    }else{
      summary.removeAttribute('aria-controls');
      summary.removeAttribute('aria-haspopup');
    }
    summary.onclick=()=>{
      if(single){single.click();return;}
      this.resultAwards.showModal();
      this.actions.blocking(true);
    };
  }
}
function disabledOrLocked(disabled:boolean,locked:boolean):boolean{return disabled||locked;}
