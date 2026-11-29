import {OwnedDomMotion} from '@danilah/mini-games-kit/feel';
import {valueAfterVisualArrival,valueTransferEmissionDelay} from '@danilah/mini-games-kit/core';
import type {Save} from '../app/model';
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
    return s.meta.screen==='play'&&s.result?.id===p.id&&s.attempt.id===p.attemptId&&s.profile.coins===p.after.coins&&s.profile.rank===p.after.rank&&s.profile.xp===p.after.xp&&language===this.language;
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
    const key=JSON.stringify([r,language,s.settings.avatarIndex??0,!!s.leagueQuarantine]);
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
    const league=$('league-result'),receipt=r.league;
    league.hidden=!receipt||!!s.leagueQuarantine||!!s.leagueReceiptQuarantine?.[r.id];
    if(!league.hidden&&receipt){
      const portrait=leagueAvatar('self',s.settings.avatarIndex??0);
      const copy=node('div','result-league-copy');
      const top=node('strong','',receipt.points>0?t(`+${receipt.points} в Лигу`,`+${receipt.points} League points`):t('Это поле уже зачтено в Лиге','This board already counted in the League'));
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
      copy.append(top,scoreLine,place,period);league.replaceChildren(portrait,copy);
    }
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
      if(!targets){writeHudVisual(s.profile,language);this.finish();this.focus(p.id);return;}
      const a:Active={projection:p,language,plan:resultPlan(p),began:performance.now(),stage:undefined,events:new Set(),flights:[],coinsStarted:false,coins:p.coinOrigin??p.after.coins,rank:p.before.rank,targets,focused:false,bodyScroll:0};
      this.active=a;$('result-rewards').dataset.counting='true';$('result').style.visibility='hidden';
      this.motion.animate($('board'),[{filter:'brightness(1)'},{filter:'brightness(1.12)',offset:.45},{filter:'brightness(1)'}],{duration:280,easing:'ease-out'});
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
      this.motion.animate($('result-surface'),[{transform:'scale(.94)',opacity:0},{transform:'scale(1)',opacity:1}],{duration:240,easing:'cubic-bezier(.2,.8,.2,1)'});
      this.motion.animate($('result-body'),[{translate:'0 8px',opacity:0},{translate:'0 0',opacity:1}],{duration:240,easing:'ease-out'});
      // Footer geometry never scales or translates: it is usable at admission.
      this.motion.animate($('result-actions'),[{opacity:0},{opacity:1}],{duration:120});
    }else if(stage==='xp')this.emit(a,'xp-fill');
    else if(stage==='league'){
      this.emit(a,'league-rise');const place=$('result-league-place');
      if(place.classList.contains('is-rise'))this.motion.animate(place,[{translate:'0 6px',opacity:.4},{translate:'0 0',opacity:1}],{duration:420,easing:'ease-out'});
    }else if(stage==='award'){
      this.emit(a,'award');const rows=[...$('result-rare').children].filter(e=>!(e as HTMLElement).hidden&&e.textContent?.trim());
      rows.forEach((e,i)=>this.motion.animate(e,[{opacity:.55,filter:'brightness(1.12)'},{opacity:1,filter:'none'}],{delay:Math.min(i,3)*80,duration:180,easing:'ease-out'}));
    }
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
        this.motion.animate($('wallet-icon'),[{scale:'1'},{scale:'1.16',offset:.45},{scale:'1'}],{duration:130,easing:'ease-out'},{fromCurrent:'replace'});
      }else{
        const q=(t-f.start)/(f.end-f.start),x=f.from.x+(f.to.x-f.from.x)*q,y=f.from.y+(f.to.y-f.from.y)*q-45*Math.sin(q*Math.PI);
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
    const stage=a.plan.stages.find(s=>t>=s.start&&t<s.end)!;this.enter(a,stage.name);this.coinFrame(a,t);
    if(this.active!==a)return;
    const xp=a.plan.stages.find(s=>s.name==='xp');
    const value=xp?xpProjection(a.projection,Math.max(0,(t-xp.start)/(xp.end-xp.start))):a.projection.after;
    if(xp&&t>=xp.start&&value.rank>a.rank){a.rank=value.rank;this.emit(a,'rank-up');this.motion.animate($('rank-icon'),[{scale:'1',filter:'brightness(1)'},{scale:'1.3',filter:'brightness(1.2)',offset:.35},{scale:'1',filter:'brightness(1)'}],{duration:550,easing:'ease-out'},{fromCurrent:'replace'});}
    writeHudVisual({coins:a.coins,rank:value.rank,xp:value.xp},a.language);
    const league=a.plan.stages.find(s=>s.name==='league'),r=a.projection.receipt.league;
    if(league&&r?.fromPoints!==undefined&&r.toPoints!==undefined&&t>=league.start){const ratio=Math.min(1,(t-league.start)/(league.end-league.start));$('result-league-score').textContent=String(Math.floor(r.fromPoints+(r.toPoints-r.fromPoints)*ratio));}
    this.frame=requestAnimationFrame(at=>this.step(at,generation));
  };
  finish(natural=false):void {
    const owner=this.active?.projection??this.pending,had=!!owner,endedGeneration=this.generation;
    ++this.generation;if(this.frame!==undefined)cancelAnimationFrame(this.frame);this.frame=undefined;
    this.active=undefined;this.pending=undefined;this.motion.cancelAll();this.coins.finish();this.xp.finish();
    $('result-flights').replaceChildren();delete $('result-rewards').dataset.counting;
    $('result').style.visibility='';$('result').dataset.stage='settled';
    if(had){const s=this.state();writeHudVisual(s.profile,s.settings.language);if(s.result){this.built=undefined;this.render(s,s.settings.language);if(s.result.id===owner.id){if(natural&&!document.hidden)this.focus(s.result.id);else this.focused=s.result.id;}}}
    if(!natural)this.cancelCue(had);
    if(had)$('result').dispatchEvent(new CustomEvent('crossmath-result-end',{bubbles:true,detail:Object.freeze({generation:endedGeneration,reason:natural?'complete':'interrupted'})}));
  }
  dispose():void {this.finish();this.disposed=true;window.removeEventListener('resize',this.resize);document.removeEventListener('scroll',this.scroll,true);}
}
