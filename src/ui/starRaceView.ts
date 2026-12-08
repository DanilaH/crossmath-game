import {OwnedDomMotion} from '@danilah/mini-games-kit/feel';
import type {GameSession} from '../app/session';
import type {Save} from '../app/model';
import {getPuzzle} from '../content/catalog';
import {equationWeights,prepareRace,raceAdmission,raceFrame,racePrice,raceUnlocked} from '../meta/starRace';
import type {RaceGain,RaceMatch,RaceResult,RaceSource} from '../meta/starRace';
import {raceOrder,racePrizes,raceTarget} from '../meta/starRaceClock';
import type {RaceBoard,RaceOpponent,RaceStrength} from '../meta/starRaceClock';
import {hudNumber} from './hudVisual';
import {leagueAvatar} from './leagueView';
import {localize} from './locale';
import {navigationFocus} from './navigationFocus';
import {menuIcon} from './icons';

const node=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id) as T;
const element=<K extends keyof HTMLElementTagNameMap>(tag:K,classes='',text=''):HTMLElementTagNameMap[K]=>{
  const item=document.createElement(tag);
  item.className=classes;
  item.textContent=text;
  return item;
};
interface Actions {
  start:(match:RaceMatch,source:RaceSource)=>void;
  forfeit:()=>void;
  modes:(source:RaceSource)=>void;
  block:(value:boolean)=>void;
  busy:()=>boolean;
  animated:()=>boolean;
  cue:(kind:'match'|'star'|'lead'|'drop'|'win'|'loss')=>void;
}

export function raceResultLabel(save:Save,result:RaceResult):string {
  const t=(ru:string,en:string)=>localize(save.settings.language,ru,en);
  if (result.reason==='technical') return t('Гонка отменена · взнос возвращён','Race cancelled · entry refunded');
  if (result.place===null) return t('Вы вышли из гонки','Race abandoned');
  return t(`${result.place}-е место · ${result.scores[0]}★`,`Place ${result.place} · ${result.scores[0]}★`);
}
export function raceProfileSummary(save:Save):HTMLElement|undefined {
  const state=save.meta.starRace;
  if (!state?.last) return;
  const t=(ru:string,en:string)=>localize(save.settings.language,ru,en);
  const section=element('section','hub-panel race-stats');
  section.append(element('h2','',t('Гонка звёзд','Star Race')));
  const [first,second,third]=state.totals.places;
  section.append(element('p','',t(`1-е · ${first}  /  2-е · ${second}  /  3-е · ${third}`,`1st · ${first}  /  2nd · ${second}  /  3rd · ${third}`)));
  if (state.totals.forfeits || state.totals.voids)
    section.append(element('p','muted',t(`Выходы · ${state.totals.forfeits}  /  Отмены · ${state.totals.voids}`,`Withdrawals · ${state.totals.forfeits}  /  Voids · ${state.totals.voids}`)));
  section.append(element('p','muted',raceResultLabel(save,state.last)));
  return section;
}
export function raceTile(save:Save,id:string,open:()=>void,disabled:boolean):HTMLButtonElement {
  const button=element('button','hub-button race-tile');
  const t=(ru:string,en:string)=>localize(save.settings.language,ru,en);
  const race=save.meta.starRace;
  const copy=element('span','race-tile-copy');
  const star=element('span','race-star','★');
  star.setAttribute('aria-hidden','true');
  copy.append(element('strong','',t('Гонка звёзд','Star Race')),element('small','',race?.active
    ? `${race.active.board.scores[0]}/${raceTarget}★` : id==='home-race-open'?t('Заезд до 30 звёзд','Race to 30 stars')
      : race?.last ? raceResultLabel(save,race.last) : t('Первый вход бесплатный','First entry free')));
  button.append(star,copy);
  button.id=id;
  button.type='button';
  button.setAttribute('aria-haspopup','dialog');
  button.disabled=disabled;
  button.onclick=open;
  return button;
}

export class StarRaceView {
  private readonly dialog=node<HTMLDialogElement>('race-dialog');
  private readonly content=node('race-dialog-content');
  private readonly chip=node<HTMLButtonElement>('race-strip');
  private readonly notice=node('race-notice');
  private readonly motion=new OwnedDomMotion();
  private source:RaceSource='board';
  private origin:HTMLElement|undefined;
  private mode:'entry'|'matching'|'details'|'forfeit'='entry';
  private match:RaceMatch|undefined;
  private revealed=0;
  private timers:ReturnType<typeof setTimeout>[]=[];
  private noticeTimer:ReturnType<typeof setTimeout>|undefined;
  private finishReceipt:string|undefined;
  private motionAttempt:string|undefined;
  private heldPrize=0;
  private prizeOrigin:DOMRect|undefined;
  private ordinaryReceipt:string|undefined;
  private confirmedWallet:number|undefined;
  private holdScore:number|undefined;
  private pending=0;
  private viewKey='';
  private lastRank:number|undefined;
  private hadLead=false;
  private nearSelf=false;
  private nearBot=false;
  private noticePriority=0;
  private deferredNotice:{key:'lead'|'drop'|'near';message:string}|undefined;
  private eligible=false;
  private readonly entryCheckedAttempts=new Set<string>();
  private markedAttempt?:string;
  private markedActive=false;
  private markers=new Map<number,HTMLElement>();
  private shownFinish?:string;
  private inlineFinish?:string;
  private readonly finishDialog=node<HTMLDialogElement>('race-finish-dialog');

  constructor(private readonly session:GameSession,private readonly actions:Actions) {
    this.chip.onclick=()=>this.open('board',this.chip);
    node('race-close').onclick=()=>this.close();
    this.dialog.oncancel=event=>{event.preventDefault();this.close();};
    node('race-finish-continue').onclick=()=>this.closeFinish();
    this.finishDialog.oncancel=event=>{event.preventDefault();this.closeFinish();};
  }
  private get save():Save{return this.session.state;}
  private t(ru:string,en:string):string{return localize(this.save.settings.language,ru,en);}
  private button(label:string,id:string,action:()=>void,primary=false):HTMLButtonElement {
    const b=element('button',primary?'primary':'hub-button',label);
    b.id=id;b.type='button';b.onclick=action;b.disabled=this.actions.busy();
    return b;
  }
  private clearTimers():void {
    for(const timer of this.timers)clearTimeout(timer);
    this.timers=[];
  }
  open(source:RaceSource,origin?:HTMLElement,afterModeChoice=false):void {
    if(!raceUnlocked(this.save)||this.actions.busy()||this.dialog.open||document.querySelector('dialog[open]'))return;
    this.source=source;
    this.origin=origin;
    const state=this.save.meta.starRace;
    this.mode=state?.active||(!afterModeChoice&&state?.last&&(source==='home'||source==='modes'||state.last.attemptId===this.save.attempt.id))?'details':'entry';
    this.viewKey='';
    delete this.chip.dataset.entryAura;
    this.dialog.showModal();
    this.actions.block(true);
    this.drawDialog();
    navigationFocus(node('race-close'));
    this.session.measurements.raceOffer(this.save,source);
    if(afterModeChoice&&raceAdmission(this.save)==='ready')this.beginMatching();
  }
  close(force=false):boolean {
    if(!this.dialog.open)return this.closeFinish();
    if(!force&&this.actions.busy())return true;
    if(!force&&this.mode==='forfeit'){this.mode='details';this.drawDialog();navigationFocus(node('race-forfeit'));return true;}
    this.clearTimers();
    this.dialog.close();
    this.actions.block(false);
    const origin=this.origin;
    if(origin)navigationFocus(origin.isConnected?origin:node(origin.id));
    this.origin=undefined;
    return true;
  }
  private beginMatching():void {
    if(raceAdmission(this.save)!=='ready'||this.actions.busy())return;
    this.match=prepareRace(this.save);
    this.mode='matching';
    this.revealed=0;
    this.drawDialog();
    const seed=this.match.seed;
    const first=this.actions.animated()?430+(seed>>>1)%500:0;
    const gap=this.actions.animated()?[95,360,720,1250][(seed>>>8)%4]!:0;
    const firstSlot=seed%2;
    [first,first+gap].forEach((delay,index)=>{
      this.timers.push(setTimeout(()=>{
        if(!this.dialog.open||this.mode!=='matching'||document.hidden){this.close(true);return;}
        this.revealed|=1<<(index===0?firstSlot:1-firstSlot);
        this.actions.cue('match');
        this.drawDialog();
      },delay));
    });
  }
  private prizeRow():HTMLElement {
    const podium=element('div','race-podium');
    racePrizes.forEach((prize,index)=>{
      const col=element('div','race-podium-place');
      col.append(element('span','',this.t(`${index+1}-е место`,[`1st place`,`2nd place`,`3rd place`][index]!)),
        element('strong','',`${prize} ◉`));
      podium.append(col);
    });
    return podium;
  }
  private strength(value:RaceStrength):string {
    const names={easy:this.t('Спокойный','Relaxed'),comparable:this.t('Равный','Comparable'),
      strong:this.t('Сильный','Strong'),overwhelming:this.t('Почти непобедимый','Almost unbeatable')};
    return names[value];
  }
  private drawDialog(frame?:RaceBoard):void {
    if(!this.dialog.open)return;
    const save=this.save,state=save.meta.starRace;
    const active=state?.active;
    const result=state?.last;
    const scores=active?frame??active.board:result;
    const key=JSON.stringify([this.mode,this.revealed,save.settings.language,save.profile.coins,save.attempt.id,this.actions.busy(),
      state?.entry?.id,result?.id,scores?.scores]);
    if(key===this.viewKey)return;
    this.viewKey=key;
    const focused=document.activeElement?.id;
    const rulesOpen=this.content.querySelector<HTMLDetailsElement>('#race-rules')?.open??false;
    const body=document.createDocumentFragment();
    const confirming=this.mode==='forfeit'&&Boolean(active);
    node('race-dialog-title').textContent=confirming?this.t('Выйти из гонки?','Leave the race?'):this.t('Гонка звёзд','Star Race');
    node('race-close').hidden=confirming;
    const computed=()=>raceAdmission(save);
    const surrender=()=>{
      this.mode='forfeit';
      this.drawDialog();
      navigationFocus(node('race-keep'));
    };
    const rematch=()=>{
      this.source='rematch';
      this.session.measurements.raceOffer(save,'rematch');
      this.mode='entry';
      this.drawDialog();
    };
    if(this.mode==='matching'){
      body.append(element('p','',this.t('Подбор соперников','Finding opponents')));
      const slots=element('div','race-match');
      slots.append(this.contestant(undefined,0));
      this.match?.opponents.forEach((bot,index)=>{
        const slot=this.contestant(this.revealed&(1<<index)?bot:undefined,index+1);
        if(!(this.revealed&(1<<index)))slot.classList.add('race-match-placeholder');
        slot.dataset.matchFound=String(Boolean(this.revealed&(1<<index)));
        slots.append(slot);
      });
      body.append(slots);
      if(this.match){
        const fee=racePrice(save);
        const start=this.button(this.t('Старт','Start'),'race-start',()=>{
          if(this.match&&!document.hidden&&raceAdmission(this.save)==='ready')this.actions.start(this.match,this.source);
        },true);
        if(fee){start.append(document.createTextNode(' · '+fee),menuIcon('coin'));start.setAttribute('aria-label',this.t(`Старт · ${fee} монет`,`Start · ${fee} coins`));}
        start.disabled||=this.revealed!==3||computed()!=='ready';
        start.style.visibility=this.revealed!==3?'hidden':'visible';
        // Keep the same start hitbox as opponent slots update.
        const previous=this.content.querySelector<HTMLButtonElement>('#race-start');
        if(previous){
          const roster=this.content.querySelector('.race-match');
          roster?.replaceChildren(...slots.childNodes);
          if(previous.getAttribute('aria-label')!==start.getAttribute('aria-label')||previous.textContent!==start.textContent){
            previous.replaceChildren(...start.childNodes);
            if(fee)previous.setAttribute('aria-label',start.getAttribute('aria-label')!);else previous.removeAttribute('aria-label');
          }
          previous.disabled=start.disabled;previous.style.visibility=start.style.visibility;
          return;
        }
        body.append(start);
      }
    } else if(this.mode==='forfeit'&&active){
      if((state?.entry?.fee??0)>0)body.append(element('p','',this.t('Взнос не вернётся','Entry fee won’t be refunded')));
      body.append(this.button(this.t('Остаться','Stay'),'race-keep',()=>{this.mode='details';this.drawDialog();},true),
        this.button(this.t('Выйти','Leave'),'race-abandon',this.actions.forfeit));
    } else if(this.mode==='details'&&scores&&(active||result)){
      const roster=active?.opponents??result!.opponents;
      body.append(element('p','race-detail-info',active?this.t('До 30 звёзд · соперники продолжают игру без вас','First to 30 · opponents keep playing while you’re away')
        :raceResultLabel(save,result!)));
      const rows=element('ol','race-rows');
      for(const index of raceOrder(scores)){
        const row=element('li','race-runner');
        row.dataset.runner=String(index);
        row.append(this.contestant(index?roster[index-1]:undefined,index),
          element('strong','',`${scores.scores[index]}/${raceTarget}★`));
        rows.append(row);
      }
      body.append(rows,this.prizeRow());
      if(active){
        if(save.attempt.mode!=='campaign'&&save.attempt.mode!=='free'||save.profile.solvedIds.includes(save.attempt.puzzleId))
          body.append(element('p','muted',this.t('Звёзды дают новые поля Кампании и Свободной игры.','New Campaign and Free Play boards earn stars.')));
        body.append(this.button(this.t('Выйти из гонки','Leave race'),'race-forfeit',surrender));
      } else {
        body.append(element('p','',this.t(`Приз · ${result!.prize} монет`,`Prize · ${result!.prize} coins`)),
          this.button(this.t('Ещё гонка','Race again'),'race-rematch',rematch,true));
      }
    } else {
      const fee=racePrice(save),admission=computed();
      body.append(element('h3','race-entry-target',this.t('Цель · 30 ★','Target · 30 ★')),
        this.prizeRow(),
        element('p','race-entry-cost',fee?this.t(`Вход · ${fee} монет. У вас ${save.profile.coins}.`,`Entry · ${fee} coins. You have ${save.profile.coins}.`)
          :this.t(`Первый вход бесплатный. У вас ${save.profile.coins} монет.`,`First entry is free. You have ${save.profile.coins} coins.`)));
      if(admission==='funds')body.append(element('p','muted',this.t('Для входа нужно 20 монет.','You need 20 coins to enter.')));
      if(admission==='exhausted')body.append(element('p','muted',this.t('Осталось мало новых полей для гонки. Можно продолжить обычную игру.','There aren’t enough new boards left for a race. You can keep playing.')));
      if(admission==='board') {
        body.append(element('p','muted',this.t('Откройте новое или начатое нерешённое поле Кампании или Свободной игры.','Open a new or unfinished Campaign or Free Play board.')),
          this.button(this.t('Выбрать подходящее поле','Choose a board'),'race-modes',()=>{this.close();this.actions.modes(this.source);},true));
      } else if(admission==='ready') {
        body.append(this.button(this.t('Подобрать соперников','Find opponents'),'race-match',()=>this.beginMatching(),true));
      }
      const rules=element('details','race-rules');rules.id='race-rules';rules.open=rulesOpen;
      rules.append(element('summary','',this.t('Правила гонки','Race rules')),
        element('p','race-weights',this.t('Два соперника. В верном примере: 1, 2 или 3 пустые клетки → столько же звёзд.','Two opponents. A correct equation earns one star per original blank cell.')),
        element('p','',this.t('Соперники продолжают игру, пока вас нет.','Opponents keep playing while you’re away.')));
      body.append(rules);
    }
    this.content.replaceChildren(body);
    if(focused&&focused!=='race-close')this.content.querySelector<HTMLButtonElement>(`#${CSS.escape(focused)}:enabled`)?.focus({preventScroll:true});
  }
  private contestant(bot:RaceOpponent|undefined,index:number):HTMLElement {
    const row=element('div','race-contestant');
    const info=element('span','race-person');
    info.append(element('strong','',bot?.alias??this.t('Вы','You')));
    if(bot)info.append(element('small','',this.strength(bot.strength)));
    row.append(leagueAvatar(index?'portrait':'self',bot?.avatar??this.save.settings.avatarIndex??0),info);
    return row;
  }
  render(gameplay:boolean,eligible:boolean):void {
    const unlocked=raceUnlocked(this.save);
    this.eligible=eligible&&unlocked&&gameplay;
    this.chip.hidden=!unlocked||!gameplay;
    this.chip.disabled=this.actions.busy();
    const attempt=this.save.attempt;
    if(!gameplay || this.save.meta.starRace?.active || this.dialog.open) {
      delete this.chip.dataset.entryAura;
    } else if(this.eligible && !this.chip.disabled && !attempt.userPaused && !this.entryCheckedAttempts.has(attempt.id)) {
      this.entryCheckedAttempts.add(attempt.id);
      if(raceAdmission(this.save)==='ready') {
        this.chip.dataset.entryAura=this.actions.animated()?'glow':'still';
      } else delete this.chip.dataset.entryAura;
    }
    if(this.motionAttempt!==undefined&&this.motionAttempt!==this.save.attempt.id)this.clearVisuals();
    if(this.confirmedWallet!==undefined&&this.eligible)node('wallet-value').textContent=hudNumber(this.confirmedWallet,this.save.settings.language);
    this.renderMarkers(this.eligible||gameplay);
    this.renderFinish(eligible);
    this.update();
  }
  private renderMarkers(gameplay:boolean):void {
    const {attempt,meta,profile}=this.save;
    const active=Boolean(gameplay&&meta.starRace?.active&&(attempt.mode==='campaign'||attempt.mode==='free')&&!profile.solvedIds.includes(attempt.puzzleId));
    const board=node('board');
    if(this.markedAttempt!==attempt.id||this.markedActive!==active){
      for(const mark of this.markers.values())mark.remove();
      this.markers.clear();
      if(this.markedAttempt!==attempt.id||active)board.classList.toggle('race-marked',active);
      this.markedAttempt=attempt.id;
      this.markedActive=active;
      if(!active)return;
      const puzzle=getPuzzle(attempt.puzzleId);
      const weights=equationWeights(puzzle);
      puzzle.equations.forEach((equation,index)=>{
        if(!weights[index])return;
        const first=puzzle.cells.find(cell=>cell.id===equation.cells[0])!;
        const last=puzzle.cells.find(cell=>cell.id===equation.cells.at(-1))!;
        const row=first.y===last.y;
        const mark=element('span','race-equation','★'.repeat(weights[index]!));
        mark.dataset.axis=row?'row':'column';
        mark.dataset.raceEquation=String(index);
        mark.style.setProperty('--race-x',String(Math.min(first.x,last.x)));
        mark.style.setProperty('--race-y',String(Math.min(first.y,last.y)));
        mark.setAttribute('aria-hidden','true');
        board.append(mark);
        this.markers.set(index,mark);
      });
    }
    if(!active)return;
    for(const index of meta.starRace?.consumed[attempt.puzzleId]??[]){
      this.markers.get(index)?.remove();
      this.markers.delete(index);
    }
  }
  private finishPodium(target:HTMLElement,result:RaceResult):void {
    const roster=element('ol','race-finish-roster');
    for(const [place,index] of raceOrder(result).entries()){
      const row=element('li','race-finish-place');
      row.dataset.runner=String(index);
      const person=this.contestant(index?result.opponents[index-1]:undefined,index);
      person.querySelector('.race-person small')?.remove();
      row.append(element('strong','race-finish-rank',String(place+1)),person,element('span','race-finish-score',`${result.scores[index]}★`));
      roster.append(row);
    }
    const summary=element('p','race-finish-summary');
    summary.append(element('strong','',raceResultLabel(this.save,result)),
      element('span','',this.t(`Приз · ${result.prize} монет`,`Prize · ${result.prize} coins`)));
    target.replaceChildren(roster,summary);
  }
  private renderFinish(eligible:boolean):void {
    const save=this.save,result=save.meta.starRace?.last;
    const inline=node('result-race-podium');
    const joint=result?.reason==='finish'&&save.result?.attemptId===result.attemptId&&save.attempt.id===result.attemptId;
    inline.hidden=!joint;
    if(joint&&this.inlineFinish!==result.id){
      this.inlineFinish=result.id;
      this.finishPodium(inline,result);
      this.markFinishSeen(result.id);
    }
    if(joint||!eligible||this.actions.busy()||result?.reason!=='finish'||this.pending||document.querySelector('dialog[open]'))return;
    if(this.shownFinish===result.id||this.finishSeen(result.id))return;
    this.finishPodium(node('race-finish-body'),result);
    node('race-finish-title').textContent=this.t('Финиш гонки','Race finished');
    node('race-finish-continue').textContent=this.t('Продолжить поле','Continue board');
    this.markFinishSeen(result.id);
    this.finishDialog.showModal();
    this.actions.block(true);
  }
  private finishSeen(id:string):boolean {
    try{return localStorage.getItem('crossmath-race-finish:'+this.save.profile.id)===id;}
    catch{return false;}
  }
  private markFinishSeen(id:string):void {
    this.shownFinish=id;
    try{localStorage.setItem('crossmath-race-finish:'+this.save.profile.id,id);}catch{/* The saved result remains available in race details. */}
  }
  closeFinish():boolean {
    if(!this.finishDialog.open)return false;
    this.finishDialog.close();
    this.actions.block(false);
    navigationFocus(this.chip);
    return true;
  }
  update():void {
    const state=this.save.meta.starRace;
    const frame=state?.active?raceFrame(this.save,this.session.raceTime()):undefined;
    const result=state?.last;
    if(this.dialog.open){
      if(this.mode==='matching' && (document.hidden || state?.active)) this.close(true);
      else this.drawDialog(frame);
    }
    this.renderFinish(this.eligible);
    if(this.chip.hidden)return;
    const sameBoard=result?.attemptId===this.save.attempt.id;
    const score=this.holdScore??state?.active?.board.scores[0]??(sameBoard?result?.scores[0]:undefined);
    const flag=state?.active||this.pending?'live':sameBoard?result?.place===1?'won':'lost':'idle';
    this.chip.dataset.status=flag;
    const label=flag==='live'?`${score??0}/${raceTarget}`:sameBoard&&result
      ? result.place===null?this.t('Итог','Result'):this.t(`${result.place}-е место`,`Place ${result.place}`)
      :racePrice(this.save)?this.t('Вход · 20','Enter · 20'):this.t('Бесплатно','Free');
    if(node('race-score').textContent!==label)node('race-score').textContent=label;
    this.chip.style.setProperty('--race-progress',`${100*(score??0)/raceTarget}%`);
    if(!this.eligible){this.lastRank=undefined;return;}
    if(result?.id!==this.finishReceipt&&!state?.active&&result){
      this.finishReceipt=result.id;
      if(sameBoard&&this.lastRank!==undefined&&this.pending===0)this.finishVisual(result);
      this.lastRank=undefined;
    }
    if(!frame||frame.scores.includes(raceTarget))return;
    const rank=raceOrder(frame).indexOf(0)+1;
    const own=frame.scores[0],leading=own>Math.max(frame.scores[1],frame.scores[2]);
    if(this.lastRank!==undefined&&rank>this.lastRank&&own>0)this.nextNotice('drop',this.t('Вас обогнали','You were overtaken'));
    else if(leading&&(!this.hadLead||this.lastRank!==undefined&&rank<this.lastRank)){
      this.nextNotice('lead',this.hadLead?this.t('Снова первые!','Back in first!'):this.t('Вы первые!','You’re first!'));
      this.hadLead=true;
    } else if(this.lastRank!==undefined&&rank<this.lastRank&&own>0)this.nextNotice('lead',this.t('Вы обогнали!','You moved ahead!'));
    else if(own>=27&&own<30&&!this.nearSelf){this.nearSelf=true;this.nextNotice('near',this.t('До цели 3★ или меньше','Up to 3★ to go'));}
    else if(Math.max(frame.scores[1],frame.scores[2])>=25&&!this.nearBot){this.nearBot=true;this.nextNotice('near',this.t('Соперник близко к цели','A rival is close'));}
    this.lastRank=rank;
  }
  private nextNotice(key:'lead'|'drop'|'near',message:string):void {
    if(this.pending && key!=='drop') {if(key==='lead'||!this.deferredNotice)this.deferredNotice={key,message};return;}
    this.showNotice(key,message);
  }
  private showNotice(key:'lead'|'drop'|'near'|'win'|'loss',message:string):void {
    const priority=key==='win'||key==='loss'?3:key==='near'?1:2;
    if(priority<this.noticePriority)return;
    clearTimeout(this.noticeTimer);
    this.notice.hidden=false;
    this.notice.dataset.kind=key;
    this.notice.textContent=message;
    const duration=priority===3?1800:1450;
    if(this.actions.animated()){
      this.motion.animate(this.notice,[{opacity:0,translate:'0 4px'},{opacity:1,translate:'0 0',offset:.13},
        {opacity:1,offset:.84},{opacity:0,translate:'0 -2px'}],{duration,easing:'ease-out'});
    }
    this.noticeTimer=setTimeout(()=>{this.notice.hidden=true;this.noticePriority=0;},duration);
    this.noticePriority=priority;
    if(key!=='near')this.actions.cue(key);
  }
  private finishVisual(result:RaceResult):void {
    if(result.reason!=='finish')return;
    this.showNotice(result.place===1?'win':'loss',raceResultLabel(this.save,result));
    if(!result.prize||!this.actions.animated()){this.confirmedWallet=undefined;return;}
    this.ordinaryReceipt=this.save.result?.id;
    this.heldPrize=result.prize;
    if(!this.ordinaryReceipt){
      this.confirmedWallet=this.save.profile.coins-result.prize;
      node('wallet-value').textContent=hudNumber(this.confirmedWallet,this.save.settings.language);
    }
    const from=this.prizeOrigin??this.chip.getBoundingClientRect();
    this.prizeOrigin=undefined;
    this.fly(`+${result.prize} ◉`,from.x+from.width/2,from.y+from.height/2,node('wallet-icon'),380,0,()=>{
      if(!this.ordinaryReceipt)node('wallet-value').textContent=hudNumber(this.save.profile.coins,this.save.settings.language);
      this.heldPrize=0;
      this.confirmedWallet=this.ordinaryReceipt=undefined;
    });
  }
  accepted(gain:RaceGain,before:Save):void {
    if (!gain.stars || !this.eligible) return;
    const attempt=this.save.attempt;
    const prior=before.meta.starRace?.active?.board.scores[0]??0;
    const terminal=this.save.meta.starRace?.last;
    const result=terminal?.id!==before.meta.starRace?.last?.id?terminal:undefined;
    if(!this.actions.animated()){
      if(result){this.finishReceipt=result.id;this.finishVisual(result);}
      else this.actions.cue('star');
      return;
    }
    const puzzle=getPuzzle(attempt.puzzleId);
    const weights=equationWeights(puzzle);
    let remaining=gain.stars;
    const flights=gain.equations.flatMap(index=>{
      const stars=Math.min(remaining,weights[index]??0);
      remaining-=stars;
      if(!stars)return [];
      const from=this.markers.get(index)??node('board');
      return [{stars,rect:from.getBoundingClientRect()}];
    });
    this.motionAttempt=attempt.id;
    this.holdScore??=prior;
    this.pending++;
    if(result){
      this.finishReceipt=result.id;
      this.ordinaryReceipt=this.save.result?.id;
      this.heldPrize=result.prize;
      this.prizeOrigin=this.chip.getBoundingClientRect();
    }
    let flying=flights.length;
    for(const {stars,rect} of flights)this.fly('★'.repeat(stars),rect.x+rect.width/2,rect.y+rect.height/2,this.chip,300,0,()=>{
      if(--flying>0)return;
      this.pending--;
      this.holdScore=this.pending?Math.min(raceTarget,(this.holdScore??0)+gain.stars):undefined;
      this.actions.cue('star');
      this.motion.animate(this.chip.querySelector('.race-star'),[{scale:'1'},{scale:'1.23',offset:.5},{scale:'1'}],{duration:175});
      if(result)this.finishVisual(result);
      else if(!this.pending&&this.deferredNotice){
        const {key,message}=this.deferredNotice;
        this.deferredNotice=undefined;
        this.showNotice(key,message);
      }
      this.update();
    });
  }
  private fly(label:string,x:number,y:number,to:HTMLElement,duration:number,delay:number,done:()=>void):void {
    const end=to.getBoundingClientRect();
    const flight=element('span','race-flight',label);
    flight.style.left=`${x}px`;flight.style.top=`${y}px`;
    node('race-flights').append(flight);
    const animation=this.motion.animate(flight,[{translate:'0 0',scale:'.75',opacity:0},{translate:'0 -8px',scale:'1',opacity:1,offset:.18},
      {translate:`${end.x+end.width/2-x}px ${end.y+end.height/2-y}px`,scale:'.65',opacity:1}],
      {duration,delay,easing:'cubic-bezier(.2,.65,.3,1)',fill:'backwards'},
      {onFinish:()=>{flight.remove();done();}});
    if(!animation){flight.remove();done();}
  }
  prizeHeld(receipt:string):number{return this.ordinaryReceipt===receipt?this.heldPrize:0;}
  resetRound():void {
    this.clearVisuals();
    this.finishReceipt=this.save.meta.starRace?.last?.id;
    this.lastRank=undefined;this.hadLead=false;this.nearSelf=false;this.nearBot=false;
  }
  clearVisuals():void {
    this.motion.cancelAll();
    node('race-flights').replaceChildren();
    const wallet=node('wallet-value');
    if(this.confirmedWallet!==undefined)wallet.textContent=hudNumber(this.save.profile.coins,this.save.settings.language);
    this.heldPrize=0;
    this.prizeOrigin=undefined;
    this.confirmedWallet=this.ordinaryReceipt=undefined;
    this.holdScore=undefined;this.pending=0;this.motionAttempt=undefined;this.deferredNotice=undefined;
    this.notice.hidden=true;this.noticePriority=0;clearTimeout(this.noticeTimer);
  }
  dispose():void{this.close(true);this.closeFinish();this.clearVisuals();}
}
