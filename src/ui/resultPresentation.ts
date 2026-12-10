import {OwnedDomMotion} from '@danilah/mini-games-kit/feel';
import {valueAfterVisualArrival,valueTransferEmissionDelay} from '@danilah/mini-games-kit/core';
import type {ValueTransferPlan} from '@danilah/mini-games-kit/core';
import type {Save} from '../app/model';
import {leagueAvatar} from './leagueView';
import {menuIcon} from './icons';
import {quantity} from './locale';
import type {Language} from './locale';
import type {GoalProgress} from './playFeedback';
import {RewardReadout} from './rewardReadout';
import {writeHudVisual} from './hudVisual';
import {resultPlan,resultProjection} from './resultPlan';
import type {ResultCue,ResultProjection,ResultStage} from './resultPlan';

const $=(id:string)=>document.getElementById(id)!;
const easeOut='cubic-bezier(.16,1,.3,1)';
const node=(tag:string,cls:string,text='')=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;return e;};
const center=(rect:DOMRect)=>({x:rect.x+rect.width/2,y:rect.y+rect.height/2});
const rankHoldMs=100;
const rankEffectMs=510;
type Plan=ReturnType<typeof resultPlan>;
type Stage=Plan['stages'][number];
type FlightKind='coins'|'xp';
interface Flight {
  element:HTMLElement;
  start:number;
  end:number;
  from:ReturnType<typeof center>;
}
interface Transfer {
  kind:FlightKind;
  plan:ValueTransferPlan;
  start:number;
  to:ReturnType<typeof center>;
  flights:Flight[]|undefined;
  arrived:number;
}
interface XpReadout {
  part:number;
  used:number;
  shown:number;
  target:number;
  from:number;
  changed:number;
  fullAt:number|undefined;
}
interface Active {
  projection:ResultProjection;
  language:Language;
  plan:Plan;
  began:number;
  stage:Stage|undefined;
  nextStage:number;
  events:Set<ResultCue>;
  bounds:DOMRect[];
  transfers:Transfer[];
  xp:XpReadout;
  coins:number;
  labels:string[];
  awardIndex:number;
  landingAt:number;
}

/** Owns the visual projection of a committed receipt. */
export class ResultPresentation {
  private readonly motion=new OwnedDomMotion();
  private readonly coins=new RewardReadout($('result-coins-value'));
  private readonly xp=new RewardReadout($('result-xp-value'));
  private readonly layoutObserver=new ResizeObserver(()=>this.updateLayout());
  private pending:ResultProjection|undefined;
  private active:Active|undefined;
  private frame:number|undefined;
  private built:string|undefined;
  private admitted:string|undefined;
  private focused:string|undefined;
  private generation=0;
  private disposed=false;
  private rankDecorations:HTMLElement[]=[];
  private language:Language='ru';

  constructor(private readonly state:()=>Save,private readonly cue:(key:ResultCue,generation:number,landing?:boolean)=>void,private readonly cancelCue:(active:boolean)=>void,
    private readonly board:{lift:(compactOpening:boolean)=>number;land:()=>void;clear:()=>void},private readonly heldRacePrize:(receipt:string)=>number=()=>0){
    for(const id of ['screen-header','xp','wallet-icon','result-body','result-actions'])this.layoutObserver.observe($(id));
    window.addEventListener('resize',this.updateLayout);
    document.addEventListener('visibilitychange',this.visibility);
    $('result-body').addEventListener('scroll',this.scroll);
  }

  prepare(before:Save,after:Save,quests:readonly GoalProgress[]):void {
    const p=resultProjection(before,after,quests);
    if(!p||p.id===this.admitted)return;
    this.finish();
    this.pending=p;
    this.language=after.settings.language;
  }

  private matches(p:ResultProjection,s:Save,language:Language):boolean {
    const {coins,rank,xp}=s.profile;
    return s.meta.screen==='play'&&s.result?.id===p.id&&s.attempt.id===p.attemptId&&
      coins===p.after.coins&&rank===p.after.rank&&xp===p.after.xp&&language===this.language;
  }

  ownsVisuals(s:Save,language:Language):boolean {
    const p=this.active?.projection??this.pending;
    return !!p&&this.matches(p,s,language);
  }

  private bounds():DOMRect[] {
    return [$('wallet-icon'),$('xp'),document.querySelector('.result-card')!].map(e=>e.getBoundingClientRect());
  }

  private layoutEquation():void {
    const equation=$('result-equation');
    if(window.matchMedia('(max-height:560px)').matches){
      if(equation.parentElement!==$('result-body'))$('result-announcement').after(equation);
    }else if(!equation.parentElement?.classList.contains('result-caption')){
      document.querySelector('.result-caption')!.append(equation);
    }
  }

  private readonly updateLayout=()=>{
    if($('result').hidden)return;
    this.layoutEquation();
    const top=Math.max(0,$('screen-header').getBoundingClientRect().bottom)+8;
    const style=$('result').style,value=top+'px';
    if(style.getPropertyValue('--result-top')!==value)style.setProperty('--result-top',value);
    const a=this.active;
    if(!a)return;
    const changed=this.bounds().some((rect,i)=>(['x','y','width','height'] as const)
      .some(key=>Math.abs(rect[key]-a.bounds[i]![key])>1));
    if(changed)this.finish(false,'layout-changed');
  };

  private readonly visibility=()=>{if(document.hidden&&(this.active||this.pending))this.finish();};
  private readonly scroll=()=>{if(this.active&&Math.abs($('result-body').scrollTop)>1)this.finish();};

  private focus(id:string):void {
    if(this.focused===id)return;
    this.focused=id;
    if($('result').contains(document.activeElement))return;
    $('result-title').focus({preventScroll:true});
  }

  private render(s:Save,language:Language):void {
    const r=s.result!;
    const league=$('result-league-open');
    const key=[r.id,language,s.settings.avatarIndex??0,league.hidden].join(':');
    if(this.built===key)return;
    this.built=key;
    const ru=language==='ru';
    const score=r.stageScore??0,showCoins=r.coins>0,showScore=!showCoins&&score>0;
    $('result-coins-tile').hidden=!showCoins&&!showScore;
    $('result-xp-tile').hidden=r.xp<=0;
    const empty=$('result-no-reward');
    empty.hidden=showCoins||showScore||r.xp>0;
    empty.textContent=ru?'Новых монет и XP нет':'No new coins or XP';
    $('result-coins-label').textContent=showScore?(ru?'Очки':'Points'):'';
    $('result-coins-icon').replaceChildren(menuIcon(showScore?'rank':'coin'));
    this.coins.update(key,`+${showScore?score:r.coins}`);
    this.xp.update(key,`+${r.xp}`);
    const summary=[showCoins?`+${quantity(language,r.coins,'coin')}`:'',
      r.xp?`+${r.xp} XP`:'',showScore?`+${quantity(language,score,'point')}`:'',
      r.rankUps?(ru?`Новый ранг ${r.rankLevel??s.profile.rank}`:`New rank ${r.rankLevel??s.profile.rank}`):''];
    $('result-announcement').textContent=summary.filter(Boolean).join('. ')||empty.textContent;
    if(league.hidden)return;
    const portrait=leagueAvatar('self',s.settings.avatarIndex??0);
    const gain=node('strong','');
    gain.id='result-league-gain';
    const place=node('span','result-league-place');
    place.id='result-league-place';
    $('league-result').replaceChildren(portrait,gain,place);
    const points=r.league?.points,position=r.league?.toPlace;
    const activation=ru?'Открыть Лигу':'Open League';
    league.setAttribute('aria-label',[activation,position===undefined?'':ru?`${position} место`:`Place ${position}`,
      points===undefined?'':`+${quantity(language,points,'point')}`].filter(Boolean).join(' · '));
    this.leagueLabels(r.league,language,true);
  }

  private visibleCoins(a:Active):number{return a.coins+a.projection.racePrize-this.heldRacePrize(a.projection.id);}

  private leagueLabels(r:ResultProjection['receipt']['league'],language:Language,settled:boolean):void {
    const gain=document.getElementById('result-league-gain'),place=document.getElementById('result-league-place');
    if($('result-league-open').hidden||!gain||!place)return;
    const ru=language==='ru',league=ru?'Лига':'League';
    const points=r?.dailyBonus?r.equations:r?.points;
    gain.textContent=settled&&points?`${league} · +${points}`:league;
    const at=settled?r?.toPlace:r?.fromPlace;
    const rise=settled&&at!==undefined&&r?.fromPlace!==undefined&&at<r.fromPlace;
    place.textContent=at===undefined?'':rise?(ru?`${r.fromPlace} → ${at} место`:`Places ${r.fromPlace} → ${at}`):ru?`${at} место`:`Place ${at}`;
    if(rise)place.setAttribute('aria-label',ru?`Место ${r.fromPlace} → ${at}`:`Place ${r.fromPlace} to ${at}`);
    else place.removeAttribute('aria-label');
    place.classList.toggle('is-rise',rise);
  }

  sync(s:Save,language:Language,reduced:boolean,allowed:boolean):void {
    if(this.disposed)return;
    if(s.meta.screen!=='play'||!s.result||$('result').hidden){
      if(this.active||this.pending)this.finish();
      return;
    }
    this.layoutEquation();
    this.render(s,language);
    if(this.active){
      if(!allowed||reduced||!this.matches(this.active.projection,s,language))this.finish();
      return;
    }
    const p=this.pending;
    if(!p){
      $('result').dataset.stage='settled';
      $('result').style.visibility='';
      if(allowed)this.focus(s.result.id);
      return;
    }
    if(!allowed||!this.matches(p,s,language)){this.finish();return;}
    this.updateLayout();
    this.pending=undefined;
    this.admitted=p.id;
    $('result-body').scrollTop=0;
    const labels=JSON.parse($('result-rare').dataset.labels??'[]') as string[];
    const bounds=this.bounds();
    const validTargets=bounds.slice(0,2).every(r=>r.width>0&&r.height>0&&r.top>=0&&r.bottom<=innerHeight+1);
    if(reduced||!validTargets||p.receipt.rankUps>0&&!p.xpSegments.length){
      writeHudVisual(s.profile,language);
      $('result').dataset.stage='settled';
      $('result').style.visibility='';
      if(reduced){++this.generation;this.sendCue(p.receipt.rankUps?'rank-up':labels.length?'award':'board-win');}
      this.focus(p.id);
      return;
    }
    const ordinary=!labels.length&&!p.receipt.rankUps;
    const landingAt=this.board.lift(ordinary);
    // Keep the last equation and first contact visible before the card enters.
    // The card can accept Next while the reward flights are still in progress.
    const plan=resultPlan(p,labels.length,landingAt+(ordinary?20:52)),transfers:Transfer[]=[];
    for(const [index,kind] of (['coins','xp'] as const).entries()){
      const transfer=plan[kind],stage=plan.stages.find(stage=>stage.name===kind);
      if(transfer&&stage)transfers.push({kind,plan:transfer,start:stage.start,to:center(bounds[index]!),flights:undefined,arrived:0});
    }
    const coins=p.coinOrigin??p.after.coins-p.racePrize,xp=p.before.xp;
    this.active={projection:p,language,plan,began:performance.now(),stage:undefined,nextStage:0,events:new Set(),
      bounds,transfers,coins,xp:{part:0,used:0,shown:xp,target:xp,from:xp,changed:0,fullAt:undefined},labels,awardIndex:-1,landingAt};
    this.leagueLabels(p.receipt.league,language,!plan.stages.some(s=>s.name==='league'));
    const rare=$('result-rare');
    rare.classList.toggle('result-unrevealed',labels.length>0);
    rare.inert=labels.length>0;
    $('result').style.visibility='hidden';
    this.step(this.active.began,++this.generation);
  }

  private sendCue(key:ResultCue,landing=false):void {
    this.cue(key,this.generation,landing);
    $('result').dispatchEvent(new CustomEvent('crossmath-result-cue',{bubbles:true,detail:Object.freeze({key,generation:this.generation})}));
  }

  private emit(a:Active,key:ResultCue):void {
    if(!a.events.has(key)){a.events.add(key);this.sendCue(key);}
  }

  private enter(a:Active,stage:Stage):void {
    a.stage=stage;
    $('result').dataset.stage=stage.name;
    if(stage.name==='entrance'){
      $('result').style.visibility='';
      this.focus(a.projection.id);
      const entrance={duration:210,delay:28,fill:'backwards',easing:easeOut} as const;
      for(const layer of ['result-dim','result-surface','result-body'].map($)){
        this.motion.animate(layer,[{opacity:0},{opacity:1}],entrance);
      }
    }else if(stage.name==='league'){
      this.leagueLabels(a.projection.receipt.league,a.language,true);
      if($('result-league-place').classList.contains('is-rise'))this.emit(a,'league-rise');
      this.motion.animate($('result-league-place'),[{translate:'0 5px',opacity:.55},{translate:'0 0',opacity:1}],{duration:270,easing:easeOut});
    }else if(stage.name==='award')this.emit(a,'award');
  }

  private flightFrame(a:Active,transfer:Transfer,t:number):void {
    const {kind,plan,to}=transfer;
    if(t<transfer.start)return;
    if(!transfer.flights){
      const source=$('result-'+kind+'-icon');
      const from=center(source.getBoundingClientRect());
      transfer.flights=Array.from({length:plan.visualTokenCount},(_,i)=>{
        const element=node('i','result-chip'+(kind==='xp'?' result-xp-particle':''));
        const start=transfer.start+valueTransferEmissionDelay(plan,i);
        $('result-flights').append(element);
        return {element,start,end:start+plan.flightDurationMs,from:{x:from.x+(i%3-1)*5,y:from.y}};
      });
    }
    const size=kind==='xp'?5:7;
    for(let i=transfer.arrived;i<transfer.flights.length;i++){
      const f=transfer.flights[i]!;
      if(t<f.start)break;
      if(t>=f.end){
        f.element.remove();
        transfer.arrived=i+1;
        if(kind==='coins'){
          a.coins=a.projection.coinOrigin!+valueAfterVisualArrival(plan,i);
          if(i===0||i===plan.visualTokenCount-1){
            this.emit(a,'coin-arrival');
            this.motion.animate($('wallet-icon'),[{scale:'1'},{scale:'1.11',offset:.4},{scale:'1'}],{duration:140,easing:easeOut});
          }
        }else this.emit(a,'xp-fill');
        continue;
      }
      const progress=(t-f.start)/(f.end-f.start),q=progress*progress*(3-2*progress);
      const arc=(kind==='xp'?30:42)*Math.sin(q*Math.PI);
      const x=f.from.x+(to.x-f.from.x)*q-size,y=f.from.y+(to.y-f.from.y)*q-arc-size;
      f.element.style.transform=`translate(${x}px,${y}px) rotate(${kind==='xp'?45+q*90:0}deg) scale(${1-.22*q})`;
      f.element.style.opacity=String(Math.min(1,progress*8));
    }
  }

  private xpFrame(a:Active,t:number):void {
    const segments=a.projection.xpSegments,readout=a.xp;
    const xp=a.transfers.find(transfer=>transfer.kind==='xp');
    let part=segments[readout.part];
    if(!part||!xp){
      writeHudVisual({...a.projection.after,coins:this.visibleCoins(a)},a.language);
      return;
    }
    if(readout.fullAt!==undefined&&t-readout.fullAt>=rankHoldMs&&segments[readout.part+1]?.rank===part.rank+1){
      const oldRank=$('rank-label').textContent!;
      readout.used+=part.to-part.from;
      part=segments[++readout.part]!;
      readout.shown=readout.target=readout.from=part.from;
      readout.changed=t;
      readout.fullAt=undefined;
      writeHudVisual({coins:this.visibleCoins(a),rank:part.rank,xp:part.from},a.language);
      this.celebrateRank(a,oldRank);
    }
    const arrived=xp.arrived?valueAfterVisualArrival(xp.plan,xp.arrived-1):0;
    const target=Math.min(part.to,part.from+Math.max(0,arrived-readout.used));
    if(target!==readout.target){
      readout.from=readout.shown;
      readout.target=target;
      readout.changed=t;
    }
    const progress=Math.min(1,(t-readout.changed)/105);
    readout.shown=readout.from+(readout.target-readout.from)*(1-(1-progress)**2);
    if(readout.shown===part.to&&readout.part<segments.length-1)readout.fullAt??=t;
    writeHudVisual({coins:this.visibleCoins(a),rank:part.rank,xp:Math.floor(readout.shown)},a.language,readout.shown);
  }

  private celebrateRank(a:Active,oldRank:string):void {
    this.emit(a,'rank-up');
    this.clearRankDecorations();
    const label=$('rank-label'),ghost=node('span','result-rank-ghost',oldRank);
    const area=node('span','rank-celebration'),ring=node('i','rank-ring');
    ghost.setAttribute('aria-hidden','true');
    area.setAttribute('aria-hidden','true');
    label.parentElement!.append(ghost);
    $('rank').append(area);
    area.append(ring);
    this.rankDecorations=[area,ghost];
    this.motion.animate(ghost,[{opacity:1,translate:'0 0'},{opacity:0,translate:'0 -9px'}],{duration:210,easing:easeOut},{onFinish:()=>ghost.remove()});
    this.motion.animate(label,[{opacity:0,translate:'0 8px'},{opacity:1,translate:'0 0',offset:.53},{opacity:1,translate:'0 0'}],{duration:rankEffectMs,easing:easeOut});
    this.motion.animate($('rank-icon'),[{scale:'1',translate:'0 0'},{scale:'1.25',translate:'1px -2px',offset:.3},
      {scale:'1.09',translate:'-1px 0',offset:.6},{scale:'1',translate:'0 0'}],{duration:rankEffectMs,easing:easeOut});
    this.motion.animate(ring,[{opacity:0,scale:'.72'},{opacity:1,scale:'.94',offset:.25},{opacity:0,scale:'1'}],
      {duration:rankEffectMs,easing:easeOut},{onFinish:()=>area.remove()});
    for(let i=0;i<8;i++){
      const spark=node('i','rank-spark'),angle=(i+.5)*Math.PI/4;
      const x=Math.round(Math.cos(angle)*29),y=Math.round(Math.sin(angle)*15);
      area.append(spark);
      this.motion.animate(spark,[{opacity:0,transform:'scale(.45)'},{opacity:1,transform:`translate(${x*.4}px,${y*.4}px)`,offset:.26},
        {opacity:0,transform:`translate(${x}px,${y}px) rotate(50deg) scale(.45)`}],{duration:450+i*5,easing:easeOut});
    }
  }

  private clearRankDecorations():void {
    for(const element of this.rankDecorations){
      this.motion.cancel(element);
      for(const child of element.children)this.motion.cancel(child);
      element.remove();
    }
    this.rankDecorations=[];
  }

  private awardFrame(a:Active,stage:Stage,t:number):void {
    const index=a.labels.length===1?0:Math.min(3,Math.floor((t-stage.start)/200));
    if(index===a.awardIndex)return;
    a.awardIndex=index;
    const summary=$('result-awards-open'),rare=$('result-rare');
    const final=a.labels.length===1||index>=a.labels.length||index===3;
    summary.textContent=final?summary.dataset.caption!:a.labels[index]!;
    rare.classList.remove('result-unrevealed');
    // Individual beats preview the list. The stable summary opens it.
    rare.inert=!final;
    this.motion.animate(summary,[{opacity:.15,translate:'0 4px'},{opacity:1,translate:'0 0'}],{duration:180,easing:easeOut});
  }

  private step(now:number,generation:number):void {
    const a=this.active;
    if(!a||generation!==this.generation||this.disposed)return;
    const t=Math.max(0,now-a.began);
    if(t>=a.plan.duration){this.finish(true);return;}
    if(t>=a.landingAt&&!a.events.has('board-win')){
      this.board.land();
      a.events.add('board-win');
      this.sendCue('board-win',true);
    }
    while(a.plan.stages[a.nextStage]&&a.plan.stages[a.nextStage]!.start<=t)this.enter(a,a.plan.stages[a.nextStage++]!);
    for(const transfer of a.transfers)this.flightFrame(a,transfer,t);
    this.xpFrame(a,t);
    if(a.stage?.name==='award')this.awardFrame(a,a.stage,t);
    this.frame=requestAnimationFrame(at=>this.step(at,generation));
  }

  finish(natural=false,reason='interrupted'):void {
    const owner=this.active?.projection??this.pending,endedGeneration=this.generation;
    if(owner)this.board.clear();
    ++this.generation;
    if(this.frame!==undefined)cancelAnimationFrame(this.frame);
    this.frame=undefined;
    this.active=undefined;
    this.pending=undefined;
    this.motion.cancelAll();
    this.clearRankDecorations();
    $('result-flights').replaceChildren();
    $('result-rare').classList.remove('result-unrevealed');
    $('result-rare').inert=false;
    const summary=$('result-awards-open');
    summary.textContent=summary.dataset.caption??'';
    $('result').style.visibility='';
    $('result').dataset.stage='settled';
    if(owner){
      const s=this.state();
      writeHudVisual(s.profile,s.settings.language);
      if(s.result){
        this.render(s,s.settings.language);
        this.leagueLabels(s.result.league,s.settings.language,true);
        if(s.result.id===owner.id){
          if((natural||reason==='layout-changed'||reason==='skipped')&&!document.hidden)this.focus(s.result.id);
          else this.focused=s.result.id;
        }
      }
      $('result').dispatchEvent(new CustomEvent('crossmath-result-end',{bubbles:true,detail:Object.freeze({generation:endedGeneration,reason:natural?'complete':reason})}));
    }
    if(!natural)this.cancelCue(Boolean(owner));
  }

  skipOpening():boolean {
    if(!this.active||this.active.stage?.name!=='board-win')return false;
    this.finish(false,'skipped');
    return true;
  }

  dispose():void {
    this.finish();
    this.disposed=true;
    this.layoutObserver.disconnect();
    window.removeEventListener('resize',this.updateLayout);
    document.removeEventListener('visibilitychange',this.visibility);
    $('result-body').removeEventListener('scroll',this.scroll);
  }
}
