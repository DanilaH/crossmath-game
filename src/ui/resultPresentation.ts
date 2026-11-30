import {OwnedDomMotion} from '@danilah/mini-games-kit/feel';
import {valueAfterVisualArrival,valueTransferEmissionDelay} from '@danilah/mini-games-kit/core';
import type {Save} from '../app/model';
import {config} from '../content/catalog';
import {goals} from '../meta/missions';
import {leagueAvatar} from './leagueView';
import {humanDate} from './dateTicket';
import {menuIcon} from './icons';
import {quantity} from './locale';
import type {Language} from './locale';
import type {GoalProgress} from './playFeedback';
import {RewardReadout} from './rewardReadout';
import {writeHudVisual} from './hudVisual';
import {resultPlan,resultProjection,xpProjection} from './resultPlan';
import type {ResultCue,ResultProjection,ResultStage} from './resultPlan';

const $=(id:string)=>document.getElementById(id)!;
const easeOut='cubic-bezier(.16,1,.3,1)';
const node=(tag:string,cls:string,text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;};
type Plan=ReturnType<typeof resultPlan>;
interface Flight {element:HTMLElement;index:number;start:number;end:number;from:{x:number;y:number};to:{x:number;y:number};arrived:boolean}
interface Active {projection:ResultProjection;language:Language;plan:Plan;began:number;stage:ResultStage|undefined;events:Set<ResultCue>;flights:Flight[];coinsStarted:boolean;coins:number;rank:number;targets:DOMRect[];focused:boolean;bodyScroll:number}

/** Owns only disposable visual projections. The model has already paid the receipt. */
export class ResultPresentation {
  private readonly motion=new OwnedDomMotion();
  private readonly coins=new RewardReadout($('result-coins-value'));
  private readonly xp=new RewardReadout($('result-xp-value'));
  private pending:ResultProjection|undefined;
  private recorded:ResultProjection|undefined;
  private active:Active|undefined;
  private frame:number|undefined;
  private built:string|undefined;
  private admitted:string|undefined;
  private focused:string|undefined;
  private generation=0;
  private disposed=false;
  private readonly masked=new Map<HTMLElement,{inert:boolean;aria:string|null}>();
  private readonly reserved=new Map<HTMLElement,string>();
  private language:Language='ru';
  constructor(private readonly state:()=>Save,private readonly cue:(key:ResultCue,generation:number)=>void,private readonly cancelCue:(active:boolean)=>void){
    window.addEventListener('resize',this.resize);
    document.addEventListener('scroll',this.scroll,true);
  }
  prepare(before:Save,after:Save,quests:readonly GoalProgress[]):void {
    const p=resultProjection(before,after,quests);
    if(!p||p.id===this.admitted)return;
    this.finish();this.pending=p;this.recorded=p;this.language=after.settings.language;
  }
  private matches(p:ResultProjection,s:Save,language:Language):boolean {
    return s.meta.screen==='play'&&s.result?.id===p.id&&s.attempt.id===p.attemptId&&JSON.stringify(s.profile)===p.profileKey&&JSON.stringify(s.result)===JSON.stringify(p.receipt)&&language===this.language;
  }
  ownsVisuals(s:Save,language:Language):boolean {
    const p=this.active?.projection??this.pending;return !!p&&this.matches(p,s,language);
  }
  trackChanged():boolean {const p=this.recorded;return !!p&&p.id===this.state().result?.id&&p.trackChanged;}
  private layout():void {const r=$('screen-header').getBoundingClientRect();$('result').style.setProperty('--result-top',`${Math.max(0,r.bottom)+8}px`);}
  private readonly resize=()=>{this.layout();this.finish();};
  private readonly scroll=(event:Event)=>{if(this.active&&event.target instanceof Element&&event.target.closest('.result-body')&&Math.abs($('result-body').scrollTop-this.active.bodyScroll)>.5)this.finish();};
  private focus(id:string):void {
    if(this.focused===id)return;this.focused=id;$('result-title').focus({preventScroll:true});
  }
  private targetBounds():DOMRect[]|undefined {
    const nodes=[document.getElementById('wallet'),document.getElementById('xp')];
    if(nodes.some(e=>!e||!e.checkVisibility()))return;
    const bounds=nodes.map(e=>e!.getBoundingClientRect());
    return bounds.some(r=>r.width<=0||r.height<=0||r.top<0||r.bottom>innerHeight+1)?undefined:bounds;
  }
  private render(s:Save,language:Language):void {
    const r=s.result!;
    const projection=this.recorded?.id===r.id?this.recorded:undefined;
    const key=JSON.stringify([r,language,s.settings.avatarIndex??0,!!s.leagueQuarantine,!!s.leagueReceiptQuarantine?.[r.id],projection?.goalDetails,projection?.quests]);
    if(this.built===key)return;
    this.built=key;
    const t=(ru:string,en:string)=>language==='ru'?ru:en;
    const score=r.stageScore??0,showCoins=r.coins>0,showScore=!showCoins&&score>0;
    $('result-coins-tile').hidden=!showCoins&&!showScore;
    $('result-xp-tile').hidden=r.xp<=0;
    $('result-no-reward').hidden=showCoins||showScore||r.xp>0;
    $('result-no-reward').textContent=t('Новые монеты и опыт не начислены.','No new coins or XP.');
    $('result-coins-label').textContent=showScore?t('Очки за этап','Stage points'):t('Монеты','Coins');
    $('result-coins-icon').replaceChildren(menuIcon(showScore?'rank':'coin'));
    $('result-xp-icon').replaceChildren(menuIcon('rank'));
    this.coins.update(key,`+${showScore?score:r.coins}`);
    this.xp.update(key,`+${r.xp}`);
    $('result-announcement').textContent=[showCoins?`+${quantity(language,r.coins,'coin')}`:'',r.xp?`+${r.xp} XP`:'',showScore?`+${quantity(language,score,'point')}`:''].filter(Boolean).join('. ')||$('result-no-reward').textContent;
    $('result-rank').hidden=!r.rankUps;
    this.rankText(r.rankLevel??s.profile.rank,r,language);
    const details=projection?.goalDetails??[],progress=projection?.quests??[];
    const paid=r.taskCoins===undefined?undefined:r.taskCoins/config.taskRewardCoins;
    const paidText=paid!==undefined&&Number.isInteger(paid)&&paid>0?t(`Оплачено целей: ${paid}`,`Goals paid: ${paid}`):'';
    const rows=details.length?details.map(q=>{
      const goal=goals.get(q.id);return `${goal?t(goal.ru,goal.en):t('Цель','Goal')}: ${q.from} → ${q.to} / ${q.target}${q.paid?' ✓':''}`;
    }):progress.map(q=>t(`Цель: ${q.from} → ${q.to} / ${q.target}`,`Goal: ${q.from} → ${q.to} / ${q.target}`));
    if(r.setCoins)rows.push(t('План дня выполнен','Daily goals complete'));
    if(paidText)rows.push(paidText);
    const quests=$('quest-progress-result');quests.hidden=!rows.length;quests.textContent=rows.join('\n');quests.dataset.complete=String(!!(r.setCoins||progress.some(q=>q.to>=q.target)));
    const league=$('league-result'),receipt=r.league;
    league.hidden=!receipt||!!s.leagueQuarantine||!!s.leagueReceiptQuarantine?.[r.id];
    if(!league.hidden&&receipt){
      const portrait=leagueAvatar('self',s.settings.avatarIndex??0);
      const copy=node('div','result-league-copy');
      const top=node('strong','',receipt.points>0?t(`+${receipt.points} в Лигу`,`+${receipt.points} League points`):t('Это поле уже зачтено в Лиге','This board already counted in the League'));
      top.id='result-league-gain';
      const scoreLine=node('span','result-league-total');
      const amount=node('b','',receipt.toPoints===undefined?'':String(receipt.toPoints));amount.id='result-league-score';
      if(receipt.toPoints!==undefined)scoreLine.append(amount,document.createTextNode(t(' очков за неделю',' weekly points')));
      const place=node('span','result-league-place');place.id='result-league-place';
      const rose=receipt.fromPlace!==undefined&&receipt.toPlace!==undefined&&receipt.toPlace<receipt.fromPlace;
      place.classList.toggle('is-rise',rose);
      place.textContent=receipt.toPlace===undefined?'':rose?`${receipt.fromPlace} → ${receipt.toPlace} ${t('место','place')}`:t(`${receipt.toPlace} место`,`Place ${receipt.toPlace}`);
      const day=receipt.weekId.match(/:(\d{4}-\d{2}-\d{2}):league-lab-[123]$/)?.[1];
      const period=node('small','result-league-period');
      if(day){const end=new Date(day+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+6);period.textContent=`${humanDate(day,language)} — ${humanDate(end.toISOString().slice(0,10),language)}`;}
      copy.append(top,scoreLine,place,period);
      if(receipt.gap!==undefined)copy.append(node('small','result-league-delta',t(`До следующего места: ${quantity('ru',receipt.gap,'point')}`,`To the next place: ${quantity('en',receipt.gap,'point')}`)));
      if(receipt.observedPlace!==undefined)copy.append(node('small','result-league-delta',
        t(`Позиция изменилась до победы: ${receipt.observedPlace} → ${receipt.fromPlace}`,`Position changed before the win: ${receipt.observedPlace} → ${receipt.fromPlace}`)));
      league.replaceChildren(portrait,copy);
    }
    const summaries=['result-rank','league-result','quest-progress-result','relax-goal-result','instrument-reward','result-badges','daily-trophy-result','result-detail'].map(id=>$(id)).filter(e=>!e.hidden&&e.textContent?.trim()).map(e=>e.textContent!.trim());
    $('result-announcement').textContent+=[...summaries].map(s=>'. '+s).join('');
  }
  private rankText(rank:number,r:ResultProjection['receipt'],language:Language):void {
    const coins=r.rankCoins??r.rankUps*config.rank.rewardCoins;
    const text=r.rankUps?(language==='ru'?`Новый ранг ${rank} · +${coins} монет (учтено выше)`:`New rank ${rank} · +${coins} coins (included above)`):'';
    if($('result-rank').textContent!==text)$('result-rank').textContent=text;
  }
  private conceal(e:HTMLElement,hide:boolean,delay?:number):void {
    if(hide){if(!this.masked.has(e))this.masked.set(e,{inert:e.inert,aria:e.getAttribute('aria-hidden')});e.classList.add('result-unrevealed');e.inert=true;e.setAttribute('aria-hidden','true');}
    else{const old=this.masked.get(e);if(!old)return;
      if(delay!==undefined&&!e.hidden)this.motion.animate(e,[{opacity:0,translate:'0 6px'},{opacity:1,translate:'0 0'}],{duration:e.id==='result-rank'?260:210,delay,fill:'backwards',easing:easeOut});
      e.classList.remove('result-unrevealed');e.inert=old.inert;if(old.aria===null)e.removeAttribute('aria-hidden');else e.setAttribute('aria-hidden',old.aria);this.masked.delete(e);}
  }
  private revealFinal():void {for(const e of [...this.masked.keys()])this.conceal(e,false);}
  private reserveRows():void {
    for(const id of ['result-rank','result-league-gain','result-league-place']){
      const e=document.getElementById(id);if(!e||e.hidden)continue;
      this.reserved.set(e,e.style.minHeight);e.style.minHeight=e.getBoundingClientRect().height+'px';
    }
  }
  private staged(a:Active,t:number):void {
    const xp=a.plan.stages.find(s=>s.name==='xp'),award=a.plan.stages.find(s=>s.name==='award');
    const value=xp?xpProjection(a.projection,Math.max(0,(t-xp.start)/(xp.end-xp.start))):a.projection.after;
    this.conceal($('result-rank'),!!xp&&value.rank<=a.projection.before.rank,xp&&t<xp.end?0:undefined);
    this.rankText(value.rank,a.projection.receipt,a.language);
    // Ordinary workshop progress can have no rare-award beat. Retain the original
    // plan duration/cues and reveal that known progress at settlement, never early.
    const rareAt=award?.start??a.plan.duration;
    let visibleIndex=0;
    for(const e of [...$('result-rare').children] as HTMLElement[])if(e.id!=='result-rank'&&!e.hidden&&e.textContent?.trim()){
      const delay=award&&t<award.start+90?(e.matches('button')||e.querySelector('button')?0:Math.min(visibleIndex,2)*60):undefined;
      this.conceal(e,t<rareAt,delay);visibleIndex++;
    }
    for(const e of $('reward-breakdown').querySelectorAll<HTMLElement>('[data-reward-stage]')){
      const stage=a.plan.stages.find(s=>s.name===e.dataset.rewardStage);
      this.conceal(e,t<(stage?.start??(e.dataset.rewardStage==='award'?a.plan.duration:0)),stage&&t<stage.start+90?0:undefined);
    }
    const league=a.plan.stages.find(s=>s.name==='league'),r=a.projection.receipt.league;
    if(!league||!r||r.fromPoints===undefined||r.toPoints===undefined)return;
    const active=t>=league.start,ratio=active?Math.min(1,(t-league.start)/(league.end-league.start)):0;
    $('result-league-score').textContent=String(Math.floor(r.fromPoints+(r.toPoints-r.fromPoints)*ratio));
    $('result-league-gain').textContent=active?(a.language==='ru'?`+${r.points} в Лигу`:`+${r.points} League points`):(a.language==='ru'?'Лига':'League');
    const rose=r.fromPlace!==undefined&&r.toPlace!==undefined&&r.toPlace<r.fromPlace,place=$('result-league-place');
    place.classList.toggle('is-rise',active&&rose);
    const at=active?r.toPlace:r.fromPlace;
    place.textContent=at===undefined?'':active&&rose?`${r.fromPlace} → ${at} ${a.language==='ru'?'место':'place'}`:a.language==='ru'?`${at} место`:`Place ${at}`;
  }
  sync(s:Save,language:Language,reduced:boolean,allowed:boolean):void {
    if(this.disposed)return;
    if(s.meta.screen!=='play'||!s.result||$('result').hidden){this.finish();return;}
    this.layout();this.render(s,language);
    if(this.active){
      if(!allowed||reduced||!this.matches(this.active.projection,s,language))this.finish();
      return;
    }
    const p=this.pending;
    if(p){
      if(!allowed||!this.matches(p,s,language)){this.finish();return;}
      this.pending=undefined;this.admitted=p.id;this.language=language;
      $('result-body').scrollTop=0;
      if(reduced){
        writeHudVisual(s.profile,language);$('result').dataset.stage='settled';$('result').style.visibility='';
        ++this.generation;this.sendCue(p.receipt.rankUps?'rank-up':p.rare?'award':'board-win');this.focus(p.id);return;
      }
      const targets=this.targetBounds();
      if(!targets||p.receipt.rankUps>0&&!p.xpSegments.length){writeHudVisual(s.profile,language);this.finish();this.focus(p.id);return;}
      const a:Active={projection:p,language,plan:resultPlan(p),began:performance.now(),stage:undefined,events:new Set(),flights:[],coinsStarted:false,coins:p.coinOrigin??p.after.coins,rank:p.before.rank,targets,focused:false,bodyScroll:0};
      this.active=a;this.reserveRows();$('result-rewards').dataset.counting='true';$('result').style.visibility='hidden';
      this.motion.animate($('board'),[{filter:'brightness(1)'},{filter:'brightness(1.065)',offset:.42},{filter:'brightness(1)'}],{duration:220,easing:easeOut});
      this.step(a.began,++this.generation);return;
    }
    $('result').dataset.stage='settled';$('result').style.visibility='';
    if(allowed)this.focus(s.result.id);
  }
  private sendCue(key:ResultCue):void {
    this.cue(key,this.generation);
    $('result').dispatchEvent(new CustomEvent('crossmath-result-cue',{bubbles:true,detail:Object.freeze({key,generation:this.generation})}));
  }
  private emit(a:Active,key:ResultCue):void {if(!a.events.has(key)){a.events.add(key);this.sendCue(key);}}
  private enter(a:Active,stage:ResultStage):void {
    if(a.stage===stage)return;a.stage=stage;$('result').dataset.stage=stage;
    if(stage!=='board-win'){
      $('result').style.visibility='';
      if(!a.focused){a.focused=true;this.focus(a.projection.id);}
    }
    if(stage==='entrance'){
      this.motion.animate($('result-dim'),[{opacity:0},{opacity:1}],{duration:250,easing:easeOut});
      for(const id of ['result-surface','result-body']){
        this.motion.animate($(id),[{scale:'.96',translate:'0 8px',opacity:0},{scale:'1',translate:'0 0',opacity:1}],{duration:280,easing:easeOut});
      }
      // The footer fades without moving its hit targets.
      this.motion.animate($('result-actions'),[{opacity:0},{opacity:1}],{duration:200,easing:easeOut});
      for(const [index,id] of ['result-coins-tile','result-xp-tile'].entries()){
        const tile=$(id);
        if(!tile.hidden)this.motion.animate(tile,[{opacity:0},{opacity:1}],{duration:210,delay:60*index,fill:'backwards',easing:easeOut});
      }
    }else if(stage==='xp')this.emit(a,'xp-fill');
    else if(stage==='league'){
      const place=$('result-league-place');
      if(place.classList.contains('is-rise')){
        this.emit(a,'league-rise');
        this.motion.animate(place,[{translate:'0 6px',opacity:0},{translate:'0 0',opacity:1}],{duration:260,easing:easeOut});
      }
    }else if(stage==='award')this.emit(a,'award');
  }

  private coinFrame(a:Active,t:number):void {
    const stage=a.plan.stages.find(s=>s.name==='coins'),plan=a.plan.coins;
    if(!stage||!plan)return;
    if(t>=stage.end&&!a.coinsStarted){a.coins=a.projection.after.coins;return;}
    if(t<stage.start)return;
    if(!a.coinsStarted){
      a.coinsStarted=true;
      const from=$('result-coins-tile').getBoundingClientRect(),to=$('wallet').getBoundingClientRect();
      if(from.width<=0||from.height<=0){this.finish();return;}
      for(let i=0;i<plan.visualTokenCount;i++){
        const e=node('i','result-chip');e.setAttribute('aria-hidden','true');$('result-flights').append(e);
        const start=stage.start+valueTransferEmissionDelay(plan,i);
        a.flights.push({element:e,index:i,start,end:start+plan.flightDurationMs,from:{x:from.x+from.width/2+(i%3-1)*7,y:from.y+from.height/2},to:{x:to.x+to.width/2,y:to.y+to.height/2},arrived:false});
      }
    }
    for(const f of a.flights){
      if(f.arrived||t<f.start)continue;
      if(t>=f.end){
        f.arrived=true;f.element.remove();a.coins=a.projection.coinOrigin!+valueAfterVisualArrival(plan,f.index);this.emit(a,'coin-arrival');
        this.motion.animate($('wallet-icon'),[{scale:'1'},{scale:'1.08',offset:.45},{scale:'1'}],{duration:130,easing:'ease-out'},{fromCurrent:'replace'});
      }else{
        const elapsed=(t-f.start)/(f.end-f.start),q=elapsed*elapsed*(3-2*elapsed),x=f.from.x+(f.to.x-f.from.x)*q,y=f.from.y+(f.to.y-f.from.y)*q-45*Math.sin(q*Math.PI);
        f.element.style.transform=`translate(${x-7}px,${y-7}px) scale(${1-.25*q})`;f.element.style.opacity=String(Math.min(1,q*8));
      }
    }
  }
  private step=(now:number,generation:number):void=>{
    const a=this.active;if(!a||generation!==this.generation||this.disposed)return;
    const s=this.state();
    if(document.hidden||!this.matches(a.projection,s,s.settings.language)){this.finish();return;}
    const bounds=this.targetBounds();
    if(!bounds||bounds.some((r,i)=>(['x','y','width','height'] as const).some(k=>Math.abs(r[k]-a.targets[i]![k])>1))){this.finish();return;}
    const t=Math.max(0,now-a.began);
    if(t>=a.plan.duration){this.finish(true);return;}
    if(t>=140)this.emit(a,'board-win');
    const stage=a.plan.stages.find(s=>t>=s.start&&t<s.end)!;this.staged(a,t);this.enter(a,stage.name);this.coinFrame(a,t);
    if(this.active!==a)return;
    const xp=a.plan.stages.find(s=>s.name==='xp');
    const value=xp?xpProjection(a.projection,Math.max(0,(t-xp.start)/(xp.end-xp.start)),true):a.projection.after;
    if(xp&&t>=xp.start&&value.rank>a.rank){a.rank=value.rank;this.emit(a,'rank-up');this.motion.animate($('rank-icon'),[{scale:'1',filter:'brightness(1)'},{scale:'1.3',filter:'brightness(1.2)',offset:.35},{scale:'1',filter:'brightness(1)'}],{duration:550,easing:'ease-out'},{fromCurrent:'replace'});}
    writeHudVisual({coins:a.coins,rank:value.rank,xp:Math.floor(value.xp)},a.language,value.xp);
    this.frame=requestAnimationFrame(at=>this.step(at,generation));
  };
  finish(natural=false):void {
    const owner=this.active?.projection??this.pending,had=!!owner,endedGeneration=this.generation;
    ++this.generation;if(this.frame!==undefined)cancelAnimationFrame(this.frame);this.frame=undefined;
    this.active=undefined;this.pending=undefined;this.motion.cancelAll();this.revealFinal();this.coins.finish();this.xp.finish();
    for(const [e,value] of this.reserved)e.style.minHeight=value;this.reserved.clear();
    $('result-flights').replaceChildren();delete $('result-rewards').dataset.counting;
    $('result').style.visibility='';$('result').dataset.stage='settled';
    if(had){const s=this.state();writeHudVisual(s.profile,s.settings.language);if(s.result){this.built=undefined;this.render(s,s.settings.language);if(s.result.id===owner.id){if(natural&&!document.hidden)this.focus(s.result.id);else this.focused=s.result.id;}}}
    if(!natural)this.cancelCue(had);
    if(had)$('result').dispatchEvent(new CustomEvent('crossmath-result-end',{bubbles:true,detail:Object.freeze({generation:endedGeneration,reason:natural?'complete':'interrupted'})}));
  }
  dispose():void {this.finish();this.disposed=true;window.removeEventListener('resize',this.resize);document.removeEventListener('scroll',this.scroll,true);}
}
