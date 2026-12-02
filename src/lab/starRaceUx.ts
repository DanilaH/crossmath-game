import '../ui/playtest47.css';
import '../style.css';
import '../ui/theme.css';
import '../ui/play.css';
import '../ui/hub.css';
import '../ui/home.css';
import '../ui/menuScreens.css';
import '../ui/rootNavigation.css';
import '../ui/workshopReveal.css';
import '../ui/league.css';
import '../ui/metaPolish.css';
import '../ui/ux32.css';
import '../ui/playtest36.css';
import '../ui/playtest37.css';
import '../ui/playtest38.css';
import './starRaceUx.css';
import shell from '../../index.html?raw';
import solutions from '../../docs/spec/product/content_v09/author_solutions.json';
import { getPuzzle } from '../content/catalog';
import { createAttempt, applyCommand, applyHelpLayout } from '../core/engine';
import { BoardView } from '../ui/board';
import { Feedback } from '../ui/feedback';
import { acceptedFeedback } from '../ui/playFeedback';
import type { MoveFeedback } from '../ui/playFeedback';
import { evaluate } from '../core/types';
import type { BoardAction, Difficulty } from '../core/types';
import type { Settings } from '../app/model';
import { menuIcon } from '../ui/icons';

import { resumePreview } from '../ui/resumePreview';
import { leagueAvatar } from '../ui/leagueView';
import { leagueAliasPools } from '../meta/leagueAliases';
import { OwnedDomMotion } from '@danilah/mini-games-kit/feel';

// Lab only: production entry never executes. No SaveRepository, GameSession, SDK, localStorage or payment.
const markup=new DOMParser().parseFromString(shell,'text/html');
markup.querySelectorAll('script').forEach(n=>n.remove());
document.body.replaceChildren(...Array.from(markup.body.children).map(n=>document.importNode(n,true)));
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id)! as T;
const btn=(id:string,fn:()=>void)=>{$<HTMLButtonElement>(id).onclick=fn;};
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
const dialog=el('dialog');dialog.id='race-lab-dialog';document.body.append(dialog);
const banner=el('div','','UX-ПРОТОТИП · резерв баннера 50 px · тестовые данные');banner.id='race-lab-banner';document.body.append(banner);
const strip=el('button','race-strip');strip.id='race-strip';strip.type='button';strip.hidden=true;
strip.innerHTML='<span class="meta-star" id="race-star" aria-hidden="true"><svg viewBox="0 0 40 40"><path class="star-shadow" d="m20 3 5.3 10.7 11.8 1.7-8.5 8.3 2 11.7-10.6-5.5-10.6 5.5 2-11.7-8.5-8.3 11.8-1.7z"/><path class="star-face" d="m20 2 5.3 10.7 11.8 1.7-8.5 8.3 2 11.7-10.6-5.5-10.6 5.5 2-11.7-8.5-8.3 11.8-1.7z"/><path class="star-light" d="m20 5 0 14-14-3 10-1.5z"/></svg></span><span class="meta-copy"><span class="meta-label" id="race-kicker"></span><strong id="race-score"></strong><span class="meta-meter" aria-hidden="true"><i></i></span></span>';
const shelf=el('div','meta-shelf');shelf.id='meta-shelf';
const stats=$('play-context').parentElement!;
stats.before(shelf);const goals=$<HTMLButtonElement>('play-goals');
goals.className='meta-goals';goals.innerHTML='<span class="meta-goal-icon" aria-hidden="true"><svg viewBox="0 0 32 36"><rect x="4" y="4" width="24" height="28" rx="4"/><path d="M11 4V2h10v6H11z"/><path class="meta-check" d="m9 14 2 2 4-5m-6 12 2 2 4-5M18 14h5m-5 9h5"/></svg></span><span class="meta-copy"><span class="meta-label" id="goal-label"></span><strong id="play-goals-progress">1/3</strong></span>';
const middle=el('div','meta-middle');middle.append(stats);
const notice=el('div','meta-notice');notice.id='race-notice';notice.setAttribute('role','status');notice.setAttribute('aria-live','polite');notice.hidden=true;notice.append(el('strong','', ''),el('span','',''));middle.append(notice);
shelf.append(goals,middle,strip);strip.setAttribute('aria-haspopup','dialog');
const flights=el('div');flights.id='race-flights';flights.setAttribute('aria-hidden','true');document.body.append(flights);
const ad=el('button','hub-button','▷ Утроить монеты · видео (макет)');ad.id='win-rv-bonus';ad.type='button';ad.hidden=true;$('next').after(ad);
const settings:Settings={theme:'light',language:'ru',sound:true,vibration:true,reducedMotion:false,timerVisible:false};
const feedback=new Feedback(()=>settings);feedback.prewarm();
const motion=new OwnedDomMotion();
const t=(ru:string,en:string)=>settings.language==='ru'?ru:en;
type Scene='home'|'modes'|'play'|'daily'|'profile';
type RunMode='campaign'|'free';
type Bot={name:string;avatar:number;level:number;style:'steady'|'burst';events:{at:number;points:number}[]};
type Race={id:string;started:number;fee:number;target:number;bots:[Bot,Bot];scores:[number,number,number];credited:Set<string>;cursors:[number,number];reached:[number,number,number];outcome:null|{at:number;place:number;prize:number};rating:number};
const bank:Record<Difficulty,string[]>={easy:['cm-own-01-029','cm-own-01-031','cm-own-01-039'],standard:['cm-own-01-013','cm-own-01-015','cm-own-01-017'],hard:['cm-own-01-020','cm-own-01-022','cm-own-01-026'],expert:['cm-own-01-025','cm-own-01-028','cm-own-01-040']};
const answers=solutions as Record<string,{answer:number[]}>;
let scene:Scene='home',mode:RunMode='campaign',tier:Difficulty='standard',index=0,puzzle=getPuzzle(bank.standard[0]!),attempt=createAttempt(puzzle,crypto.randomUUID(),'campaign');
let race:Race|null=null,previewBots:[Bot,Bot]|null=null,wallet=186,freeUsed=false,rating=12,completed=15,ordinaryWins=0,offerDue=true,collision=false,hideRace=false,showResult=false,animating=false,epoch=0,matchEpoch=0,offset=0,adPauseAt:number|null=null,adPaused=0;
let audioGen=0,lastLead=1,seenNear=false,hasLed=false,noticeEpoch=0,noticeUntil=0,noticePriority=0,noticeAt=0,seenOwnNear=false,suppressClose=false,readying=false,lastPaintKey='',resultBase=15,lastResultId='',lastTerminalId='';
let pendingGain=0,pendingPrize=0,terminalBoardId='',presentedTerminal='',starFlights:HTMLElement[]=[];
const activeFlights=new Map<HTMLElement,Animation>(),solved=new Set<string>();
const setText=(n:HTMLElement,value:string)=>{if(n.textContent!==value)n.textContent=value;};
const showRaceStrip=()=>!hideRace&&completed>=15;
const showTerminal=()=>Boolean(race?.outcome&&terminalBoardId===attempt.id);
const compact=()=>matchMedia('(max-height:700px)').matches;
const target=30,fee=20;
const prizeFor=(place:number)=>place===1?50:place===2?20:0;
const now=()=> (adPauseAt??Date.now())+offset-adPaused;
const place=(s:readonly number[])=>1+s.slice(1).filter((v,i)=>v>s[0]!||v===s[0]&&!!race&&race.reached[i+1]!<race.reached[0]).length;
const scoreText=(r:Race)=>r.scores[0]+'/'+r.target;
const tierText=()=>({easy:t('Лёгкое','Easy'),standard:t('Среднее','Medium'),hard:t('Сложное','Hard'),expert:t('Экспертное','Expert')})[tier];
const modeText=()=>mode==='campaign'?t('Кампания','Campaign'):t('Свободная игра','Free Play');
const blocked=()=>scene!=='play'||showResult||dialog.open||animating||readying||document.hidden;
const board=new BoardView($('board'),$('tray'),$('note'),feedback,blocked,()=>settings.reducedMotion,command,()=>settings.language);
function button(label:string,action:()=>void,primary=false,id=''):HTMLButtonElement{const b=el('button',primary?'primary':'hub-button',label);b.type='button';b.onclick=action;if(id)b.id=id;return b;}
function line(p:HTMLElement,s:string,cls=''){p.append(el('p',cls,s));}
function close(){if(dialog.open)dialog.close();}
function open(title:string,body:(p:HTMLDivElement)=>void,kind='detail',closer=true){
 cancelFlights();clearNotice();if(dialog.open){suppressClose=true;dialog.close();}
 dialog.replaceChildren();dialog.dataset.kind=kind;const h=el('h2','',title);dialog.append(h);
 const p=el('div','race-lab-stack');dialog.append(p);body(p);
 if(closer)p.append(button(t('Закрыть','Close'),close,false,'race-close'));
 dialog.showModal();feedback.setActive(false);if(scene==='play')board.update(puzzle,attempt);
}
dialog.addEventListener('close',()=>{
 if(suppressClose){suppressClose=false;return;}
 if(dialog.dataset.kind==='matching')matchEpoch++;
 if(adPauseAt!==null){adPaused+=Date.now()-adPauseAt;adPauseAt=null;}
 feedback.setActive(!blocked());render();
});
function seeded(seed:number){return()=>{seed=(seed+0x6d2b79f5)|0;let z=Math.imul(seed^seed>>>15,1|seed);z^=z+Math.imul(z^z>>>7,61|z);return ((z^z>>>14)>>>0)/4294967296;};}
function makeBots():[Bot,Bot]{
 const rng=seeded(Math.floor(Math.random()*2147483647)),names=leagueAliasPools.flat(),nameIndex=Math.floor(rng()*names.length);
 const avatar=Math.floor(rng()*16);
 return [0,1].map(i=>{
  const level=Math.max(1,rating+(i===0?-1:3)+Math.floor(rng()*3)-1),style=i===0?'steady':'burst' as const;
  const events:Bot['events']=[];let at=0,sum=0;
  const pace=Math.max(.55,Math.min(1.6,1+(12-level)*.045));
  while(sum<target){const points=Math.min(target-sum,1+Math.floor(rng()*3));at+=Math.round((6500+rng()*6500)*pace*(i===1?(events.length%3===0?1.7:.65):1));events.push({at,points});sum+=points;}
  return {name:names[(nameIndex+i*37)%names.length]!,avatar:(avatar+i*7+1)%16,level,style,events};
 }) as [Bot,Bot];
}
function cancelFlights(){motion.cancelAll();for(const a of activeFlights.values())a.cancel();activeFlights.clear();flights.replaceChildren();starFlights=[];pendingGain=0;pendingPrize=0;if(race?.outcome)presentedTerminal=race.id;}
function paintRace(){
 const r=race,show=showRaceStrip()&&scene==='play'&&!showResult,terminal=Boolean(r?.outcome&&showTerminal()&&(pendingGain===0||r.outcome.place!==1)),active=Boolean(r&&!r.outcome||r?.outcome&&showTerminal()&&!terminal);
 strip.hidden=!show;strip.disabled=readying;strip.tabIndex=show?0:-1;
 const shownScore=r?Math.max(0,r.scores[0]-pendingGain):0,p=r?.outcome?.place??(r?place(r.scores):1);
 strip.dataset.status=terminal?(p===1?'won':'lost'):active?'active':'idle';
 const progress=terminal&&p===1?100:active&&r?100*shownScore/r.target:0;
 strip.style.setProperty('--meta-progress',progress+'%');
 setText($('race-kicker'),terminal?(p===1?t('Победа','Victory'):t('Финиш','Finished')):t('Гонка','Race'));
 setText($('race-score'),terminal?(p===1?'+'+r!.outcome!.prize:t(p+'-е место','Place '+p)):active&&r?shownScore+'/'+r.target:!freeUsed?t('Бесплатно','Free entry'):t('Вступить','Join'));
 strip.setAttribute('aria-label',terminal?t('Итог гонки','Race result')+' '+p:active&&r?t('Гонка звёзд: ','Star Race: ')+scoreText(r):t('Вступить в гонку звёзд','Join Star Race'));
 const tile=document.getElementById('race-home');if(tile&&r){setText(tile.querySelector('small')!,r.outcome?t(p+'-е место · итог','Place '+p+' · result'):t('Продолжить · ','Continue · ')+scoreText(r));}
 const row=document.getElementById('race-result-action');if(row&&r)setText(row,r.outcome?(p===1?t('★ Гонка выиграна','★ Race won'):t('★ Гонка · '+p+'-е место','★ Race · place '+p)):t('★ Гонка ','★ Race ')+scoreText(r));
 if(r&&dialog.open&&dialog.dataset.kind==='race-live'){
  setText($('race-detail-place'),r.outcome?t('Итог · '+p+'-е место','Result · Place '+p):t(p+'-е место','Place '+p));
  for(const [i,v] of r.scores.entries()){
   setText($('race-detail-score-'+i),v+'/'+r.target);
   $('race-detail-fill-'+i).style.width=100*v/r.target+'%';
  }
  const order=[0,1,2].sort((a,b)=>r.scores[b]!-r.scores[a]!||r.reached[a]!-r.reached[b]!||a-b);
  order.forEach((id,pos)=>{$('race-detail-row-'+id).style.order=String(pos);setText($('race-detail-position-'+id),String(pos+1));});
  $('race-detail-rematch').hidden=!r.outcome;
 }
}
function clearNotice(){
 noticeEpoch++;notice.hidden=true;noticeUntil=0;noticePriority=0;notice.className='meta-notice';
}
function announce(kind:'lead'|'gain'|'drop'|'near'|'win'|'loss',title:string,sub:string,priority:number){
 if(scene!=='play'||showResult||dialog.open||document.hidden||hideRace)return;
 const at=performance.now();
 if(at<noticeUntil&&(priority<noticePriority||priority===noticePriority&&at-noticeAt<350))return;
 const id=++noticeEpoch;noticeAt=at;noticeUntil=at+(priority===3?1800:1450);noticePriority=priority;
 notice.dataset.kind=kind;notice.hidden=false;setText(notice.querySelector('strong')!,title);setText(notice.querySelector('span')!,sub);
 notice.classList.remove('meta-notice-in');if(!settings.reducedMotion){void notice.offsetWidth;notice.classList.add('meta-notice-in');}
 if(kind==='lead'||kind==='gain')cue('league-rise');else if(kind==='drop'||kind==='near'){playSample('ui',.23,kind==='drop'?.73:.88);if(settings.vibration&&navigator.vibrate)navigator.vibrate(kind==='drop'?[12,25,12]:12);}
 setTimeout(()=>{if(id!==noticeEpoch)return;clearNotice();},noticeUntil-at);
}
function updateNotices(){
 const r=race;if(!r||r.outcome)return;
 const rank=place(r.scores),near=Math.max(r.scores[1],r.scores[2])>=r.target-5,ownNear=r.scores[0]>=r.target-3;
 const visible=scene==='play'&&!showResult&&!dialog.open&&!document.hidden&&!hideRace;
 if(!visible){lastLead=rank;seenNear=near;seenOwnNear=ownNear;hasLed ||=rank===1&&r.scores[0]>0;return;}
 if(pendingGain>0&&rank<=lastLead)return;
 let emitted=false;
 if(rank>lastLead){announce('drop',t('Вас обогнали','Overtaken'),t(rank+'-е место','Place '+rank),2);emitted=true;}
 else if(rank===1&&r.scores[0]>0&&(rank<lastLead||!hasLed)){announce('lead',hasLed?t('Снова первый!','Back in first!'):t('Вы первый!','You are first!'),t('Продолжайте!','Keep going!'),2);hasLed=true;emitted=true;}
 else if(rank<lastLead){announce('gain',t('Вы обогнали!','You overtook!'),t(rank+'-е место','Place '+rank),2);emitted=true;}
 if(!emitted&&near&&!seenNear){announce('near',t('Соперник близко!','Rival is close!'),t('До финиша ≤5 ★','≤5 stars to finish'),1);emitted=true;}
 if(!emitted&&ownNear&&!seenOwnNear)announce('lead',t('Ещё '+(r.target-r.scores[0])+' ★','Just '+(r.target-r.scores[0])+' ★'),t('До победы','To victory'),1);
 lastLead=rank;seenNear=near;seenOwnNear=ownNear;
}
function cue(key:'league-rise'|'award'|'coin-arrival'|'board-win'){
 if(scene==='play'&&!dialog.open&&!document.hidden)feedback.resultCue(key,++audioGen,key==='board-win');
}
function accent(node:HTMLElement,kind:'rise'|'near'|'win'|'loss'){
 if(settings.reducedMotion)return;
 node.classList.remove('race-rise','race-near','race-win','race-loss');void node.offsetWidth;node.classList.add('race-'+kind);
}
function terminal(at:number,p:number){
 const r=race;if(!r||r.outcome)return;
 r.outcome={at,place:p,prize:prizeFor(p)};
 wallet+=r.outcome.prize;terminalBoardId=attempt.id;
 rating=Math.max(1,rating+(p===1?1:p===3?-1:0));lastTerminalId=r.id;
 if(p===1&&pendingGain>0){pendingPrize=r.outcome.prize;paintRace();}else presentTerminal();
 if(showResult)paintResult();
}
function presentTerminal(){
 const r=race;if(!r?.outcome||presentedTerminal===r.id)return;presentedTerminal=r.id;const p=r.outcome.place,amount=r.outcome.prize;
 paintRace();const visible=scene==='play'&&!dialog.open&&!document.hidden&&showRaceStrip();
 if(visible){accent(strip,p===1?'win':'loss');announce(p===1?'win':'loss',p===1?t('Победа!','Victory!'):t('Гонка окончена','Race finished'),p===1?'+'+amount+' '+t('монет','coins'):t(p+'-е место','Place '+p),3);cue(p===1?'award':'league-rise');}
 if(visible&&amount&&!settings.reducedMotion){pendingPrize=amount;const id=r.id;coinFlight(amount,()=>{if(race?.id!==id)return;pendingPrize=0;setText($('wallet-value'),String(wallet));cue('coin-arrival');});}
 else{pendingPrize=0;setText($('wallet-value'),String(wallet));}
}
function advance(until=now(),includeEqual=true){
 const r=race;if(!r||r.outcome)return;
 for(;;){
  const a=r.bots[0].events[r.cursors[0]],b=r.bots[1].events[r.cursors[1]];
  const due=Math.min(a?.at??Infinity,b?.at??Infinity);
  if(!Number.isFinite(due)||due>until-r.started||(!includeEqual&&due===until-r.started))break;
  for(const i of [0,1] as const){const event=r.bots[i].events[r.cursors[i]];if(event?.at===due){r.scores[i+1]=Math.min(r.target,r.scores[i+1]!+event.points);r.reached[i+1]=r.started+due;r.cursors[i]++;}}
  if(r.scores[1]>=r.target||r.scores[2]>=r.target){terminal(r.started+due,place(r.scores));break;}
 }
 updateNotices();paintRace();
}
function coinFlight(amount:number,done:()=>void){
 const from=strip.getBoundingClientRect(),to=$('wallet').getBoundingClientRect();if(!from.width||!to.width){done();return;}
 fly(from.left+from.width*.3,from.top+from.height/2,to.left+to.width/2,to.top+to.height/2,'+'+amount+' ●','coin',380,done);
}
function fly(x:number,y:number,tx:number,ty:number,label:string,kind:string,duration:number,done:()=>void){
 const n=el('span','race-particle '+kind,label);n.style.left=x+'px';n.style.top=y+'px';flights.append(n);
 starFlights.push(n);
 const finish=()=>{activeFlights.delete(n);n.remove();starFlights=starFlights.filter(e=>e!==n);done();};
 const a=n.animate([{transform:'translate(-50%,-50%) scale(.7)',opacity:.4},{transform:'translate(-50%,-50%) translate('+((tx-x)*.2)+'px,'+((ty-y)*.42-16)+'px) scale(1.12)',opacity:1,offset:.24},{transform:'translate(-50%,-50%) translate('+(tx-x)+'px,'+(ty-y)+'px) scale(.65)',opacity:1}],{duration,delay:kind==='star'?105:0,easing:'cubic-bezier(.16,.72,.28,1)',fill:'backwards'});
 activeFlights.set(n,a);a.onfinish=finish;a.oncancel=()=>{activeFlights.delete(n);n.remove();starFlights=starFlights.filter(e=>e!==n);};
}
function starGain(before:typeof attempt,after:typeof attempt,action:BoardAction|'help',at:number){
 const r=race;if(!r||r.outcome)return;
 advance(at,false);if(r.outcome)return;
 const a=evaluate(puzzle,before),b=evaluate(puzzle,after);
 const fresh=puzzle.equations.flatMap((eq,i)=>{const key=puzzle.puzzleId+':'+i;
  if(a[i]==='valid'||b[i]!=='valid'||r.credited.has(key))return [];
  r.credited.add(key);
  const weight=eq.cells.filter(id=>puzzle.cells.find(c=>c.id===id)!.given===undefined).length;
  return [{i,weight}];
 });
 if(action==='help'||action.type==='Undo'||action.type==='SortTray'||action.type==='ReturnToTray'){advance(at);return;}
 const gain=Math.min(r.target-r.scores[0],fresh.reduce((n,e)=>n+e.weight,0));
 if(gain>0){
  r.scores[0]+=gain;r.reached[0]=at;
  const row=$('race-star');
  const source=$('board').querySelectorAll<HTMLElement>('.equation-line')[fresh[0]!.i];
  const src=source?.getBoundingClientRect(),dst=row?.getBoundingClientRect();
  if(!hideRace&&!settings.reducedMotion&&src&&dst&&scene==='play'&&!dialog.open&&src.width&&dst.width){
   pendingGain+=gain;const run=r.id;const start=epoch;paintRace();
   fly(src.left+src.width/2,src.top+src.height/2,dst.left+dst.width/2,dst.top+dst.height/2,'★ +'+gain,'star',300,()=>{
    if(race?.id!==run||epoch!==start)return;
    pendingGain=Math.max(0,pendingGain-gain);paintRace();accent(strip,'rise');if(!race.outcome){cue('league-rise');updateNotices();}else if(pendingGain===0)presentTerminal();
   });
  }else{paintRace();if(!r.outcome)cue('league-rise');}
  if(r.scores[0]>=r.target){terminal(at,1);return;}
 }
 advance(at);
}
function renderHome(){
 const hub=$('hub');hub.dataset.screen=scene;hub.replaceChildren();
 if(scene==='home'){
  const stage=el('section','resume-card');stage.append(el('p','resume-context',modeText()),el('h1','',mode==='campaign'?t('Поле 24','Board 24'):t('Свободная игра','Free Play')));
  const preview=button('',goPlay,false,'resume-board-open');preview.className='resume-board-open';preview.append(resumePreview(puzzle,attempt));stage.append(preview);
  const actions=el('div','resume-actions');actions.append(button(t('Продолжить','Continue'),goPlay,true,'continue-game'),button(t('Новая игра','New game'),chooseMode,false,'new-game'));stage.append(actions);
  const twins=el('div','race-twins');
  const league=button('',()=>open(t('Лига','League'),p=>line(p,t('4-е место · тестовые данные','Place 4 · test data'))),false,'race-league');league.append(menuIcon('rank'),el('span','race-tile-copy',t('Лига','League')));league.querySelector('span')!.append(el('small','',t('4-е место','Place 4')));
  const raceEntry=button('',detail,false,'race-home');raceEntry.classList.add('race-home-tile');raceEntry.append(el('span','race-star-icon','★'),el('span','race-tile-copy',t('Гонка звёзд','Star Race')));
  raceEntry.querySelector('.race-tile-copy')!.append(el('small','',freeUsed?t('Участвовать','Join'):t('Бесплатно','First entry free')));
  twins.append(league,raceEntry);stage.append(twins);hub.append(stage);
  const goals=button(t('Задания дня · 1/3','Daily goals · 1/3'),()=>open(t('Задания дня','Daily goals'),p=>line(p,t('1 из 3 · тест','1 of 3 · test'))),false,'home-goals');goals.className='goals-entry';hub.append(goals);
  const quick=el('div','home-quick');for(const [label,cls,icon,sub] of [[t('Задача дня','Daily'),'quick-daily','calendar',t('Сегодня','Today')],[t('Мастерская','Workshop'),'quick-workshop','workshop','2/4']] as const){const b=button('',()=>open(label,p=>line(p,t('Макет раздела','Section fixture'))));b.classList.add(cls);const art=menuIcon(icon);art.classList.add('race-quick-art');const copy=el('span','quick-copy');copy.append(el('strong','',label),el('span','quick-status',sub));b.append(art,copy);quick.append(b);}hub.append(quick);
 }else if(scene==='modes'){
  hub.append(el('h1','',t('Режимы','Modes')));
  const modes=el('section','hub-panel');modes.append(button(t('Кампания · продолжить','Campaign · continue'),()=>selectMode('campaign',tier),true),button(t('Свободная игра · 4 сложности','Free Play · 4 difficulties'),chooseMode));hub.append(modes);
  const offer=el('section','hub-panel race-mode-offer');offer.append(el('span','race-star-icon','★'),el('h2','',t('Гонка звёзд','Star Race')));
  line(offer,t('Решайте примеры быстрее двух соперников.','Solve equations faster than two opponents.'));offer.append(button(race&&!race.outcome?t('Продолжить гонку','Continue race'):t('Участвовать','Join'),detail,true,'race-modes'));hub.append(offer);
 }else if(scene==='daily'||scene==='profile'){
  hub.append(el('h1','',scene==='daily'?t('День','Daily'):t('Профиль','Profile')));
  line(hub,t('Макет существующего раздела, не новая мета-система.','Existing section fixture, not a new system.'));
  hub.append(button(t('К обычной игре','Return to game'),goPlay,true));
 }
 paintRace();
}
function selectMode(next:RunMode,d:Difficulty){
 if(next===mode&&d===tier){close();goPlay();return;}
 const change=()=>{mode=next;tier=d;index=-1;newBoard();close();goPlay();};
 if(Object.keys(attempt.placements).length&&attempt.status==='playing')open(t('Сменить поле?','Change board?'),p=>{line(p,t('В этом макете сохранится только выбранное поле. В игре потребуется сохранить или явно заменить текущую партию.','This lab retains only the selected board. Production must park or explicitly replace the current attempt.'));p.append(button(t('Сменить','Change'),change,true));});else change();
}
function chooseMode(){
 open(t('Продолжить игру','Continue game'),p=>{
  p.append(button(t('Кампания · текущее поле','Campaign · current board'),()=>selectMode('campaign',tier),true));
  for(const d of ['easy','standard','hard','expert'] as const)p.append(button(({easy:t('Лёгкая','Easy'),standard:t('Средняя','Medium'),hard:t('Сложная','Hard'),expert:t('Экспертная','Expert')})[d],()=>selectMode('free',d)));
 },'mode');
}
function podium(p:HTMLElement){
 const row=el('div','race-podium');for(const pos of [2,1,3]){const col=el('span','race-podium-col');col.dataset.place=String(pos);col.append(el('span','',String(prizeFor(pos))+' ●'),el('b','',String(pos)));row.append(col);}p.append(row);
}
function detail(){
 advance();
 if(race&&!race.outcome){
  open(t('Гонка звёзд','Star Race'),p=>{
   const r=race!;const top=el('div','race-detail-heading');top.append(el('strong','',''),el('span','',t('До финиша: ','Finish: ')+r.target+' ★'));top.firstElementChild!.id='race-detail-place';p.append(top);
   const list=el('div','race-detail-list');
   for(const [i,v] of r.scores.entries()){
    const row=el('div','race-detail-row');row.id='race-detail-row-'+i;row.dataset.self=String(i===0);
    const pos=el('b','race-detail-position',String(i+1));pos.id='race-detail-position-'+i;
    const copy=el('div','race-detail-copy');copy.append(el('strong','',i===0?t('Вы','You'):r.bots[i-1]!.name),el('small','',i===0?t('Ваш результат','Your score'):t('Уровень ','Level ')+r.bots[i-1]!.level));
    const points=el('b','race-detail-points',v+'/'+target);points.id='race-detail-score-'+i;
    const track=el('div','race-detail-track'),fill=el('i');fill.id='race-detail-fill-'+i;track.append(fill);
    row.append(pos,leagueAvatar(i===0?'self':'bot',i===0?0:r.bots[i-1]!.avatar),copy,points,track);list.append(row);
   }
   p.append(list);
   line(p,t('Призы: 1-е · 50  /  2-е · 20  /  3-е · 0','Prizes: 1st · 50  /  2nd · 20  /  3rd · 0'),'race-detail-prizes');
   line(p,t('Соперники продолжают игру, пока вас нет.','Opponents continue while you are away.'));
   const rematch=button(t('Реванш','Rematch'),admission,true,'race-detail-rematch');rematch.hidden=true;p.append(rematch);
   p.append(button(t('Продолжить','Continue'),()=>{close();goPlay();},true,'race-continue'));
  },'race-live',false);paintRace();
 }else if(race?.outcome){
  open(race.outcome.place===1?t('Победа в гонке!','Race won!'):t('Гонка завершена','Race finished'),p=>{
   const r=race!;line(p,t(r.outcome!.place+'-е место · ','Place '+r.outcome!.place+' · ')+r.scores[0]+'/'+target);
   line(p,t('Приз: ','Prize: ')+r.outcome!.prize+' ● · '+t('Итог: ','Net: ')+(r.outcome!.prize-r.fee));
   p.append(button(t('Реванш','Rematch'),admission,true,'race-rematch'));
   p.append(button(t('Продолжить обычную игру','Continue ordinary play'),()=>{close();goPlay();}));
  });
 }else admission();
}
function admission(){
 if(race&&!race.outcome){detail();return;}
 open(t('Гонка звёзд','Star Race'),p=>{
  line(p,t('Первым соберите 30 звёзд за решённые примеры.','Collect 30 stars first by solving equations.'),'race-intro');
  const weights=el('div','race-weights');for(let i=1;i<=3;i++)weights.append(el('span','',i+' '+t('неизв.','blanks')+' → '+'★'.repeat(i)));p.append(weights);
  podium(p);line(p,t('Соревнование с компьютером · офлайн. Соперники продолжают игру, пока вас нет.','Offline computer opponents continue while you are away.'));
  const price=freeUsed?fee:0;
  const join=button(price?t('Участвовать · 20 монет','Join · 20 coins'):t('Первая гонка бесплатно','First race free'),matching,true,'race-join');
  join.disabled=wallet<price;p.append(join);line(p,t('Баланс: ','Balance: ')+wallet+' ●');
  if(wallet<price)line(p,t('Недостаточно монет. Обычная игра доступна.','Not enough coins. Ordinary play is available.'));
  p.append(button(t('Не сейчас','Not now'),close,false,'race-decline'));
 },'admission',false);
}
function matching(){
 const cost=freeUsed?fee:0;if(wallet<cost||race&&!race.outcome)return;
 previewBots??=makeBots();const roster=previewBots;const generation=++matchEpoch;
 open(t('Подбираем соперников…','Matching opponents…'),p=>{
  line(p,t('С компьютером · офлайн','Computer opponents · offline'));
  const slots=el('div','race-match-slots');
  for(let i=0;i<3;i++){
   const s=el('div','race-match-slot');s.dataset.slot=String(i);s.append(i===0?leagueAvatar('self',0):el('span','race-placeholder','···'),el('strong','',i===0?t('Вы','You'):t('Подбор…','Matching…')),el('small','',i===0?(freeUsed?t('Уровень ','Level ')+rating:t('Первый старт','First start')):'—'));slots.append(s);
  }
  p.append(slots,el('p','race-match-ready',''),button(t('Отмена','Cancel'),()=>{matchEpoch++;close();},false,'race-cancel'));
  const reveal=(i:number)=>{if(generation!==matchEpoch||dialog.dataset.kind!=='matching'||!dialog.open)return;const s=slots.children[i+1]!,b=roster[i]!;s.replaceChildren(leagueAvatar('bot',b.avatar),el('strong','',b.name),el('small','',t('Уровень ','Level ')+b.level));s.classList.add('revealed');if(settings.sound&&!document.hidden)playSample('ui',.22);};
  const one=650+Math.random()*400,two=one+550+Math.random()*400;
  setTimeout(()=>reveal(0),one);setTimeout(()=>reveal(1),two);
  setTimeout(()=>{if(generation!==matchEpoch||dialog.dataset.kind!=='matching'||!dialog.open||document.hidden)return;
   dialog.querySelector('h2')!.textContent=t('Соперники готовы','Opponents ready');p.querySelector('.race-match-ready')!.textContent=t('Вперёд!','Go!');
   setTimeout(()=>{if(generation===matchEpoch&&dialog.open&&dialog.dataset.kind==='matching')startRace(roster);},settings.reducedMotion?0:400);
  },two+350);
 },'matching',false);
}
function playSample(key:string,volume:number,rate=1){if(!settings.sound||document.hidden)return;const embedded=(window as Window&{__raceAudio?:Record<string,string>}).__raceAudio?.[key];const a=new Audio(embedded??new URL('audio/'+key+'.wav',document.baseURI).href);a.volume=volume;a.playbackRate=rate;void a.play().catch(()=>{});}
function startRace(roster:[Bot,Bot]){
 const cost=freeUsed?fee:0;if(wallet<cost||document.hidden){close();return;}
 matchEpoch++;close();if(attempt.status==='won')newBoard();readying=true;scene='play';showResult=false;render();
 requestAnimationFrame(()=>requestAnimationFrame(()=>{
  if(document.hidden||scene!=='play'){readying=false;render();return;}
  wallet-=cost;freeUsed=true;previewBots=null;
  terminalBoardId='';presentedTerminal='';race={id:crypto.randomUUID(),started:now(),fee:cost,target,bots:roster,scores:[0,0,0],credited:new Set(),cursors:[0,0],reached:[0,0,0],outcome:null,rating};
  evaluate(puzzle,attempt).forEach((s,i)=>{if(s==='valid')race!.credited.add(puzzle.puzzleId+':'+i);});
  readying=false;offerDue=false;lastLead=1;seenNear=false;seenOwnNear=false;hasLed=false;clearNotice();pendingGain=0;render();accent(strip,'rise');cue('award');
 }));
}
function paintResult(){
 $('result').hidden=!showResult||scene!=='play';$('result').dataset.stage='settled';if(!showResult)return;
 $('result-title').textContent=t('Отлично!','Well done!');$('result-subtitle').textContent=showTerminal()&&race?.outcome?(race.outcome.place===1?t('Гонка выиграна!','Race won!'):t('Гонка: '+race.outcome.place+'-е место','Race: place '+race.outcome.place))+' · '+t('Поле решено','Board solved'):t('Поле решено','Board solved')+' · '+tierText();
 $('result-coins-value').textContent='+'+resultBase;$('result-coins-label').textContent=t('монет','coins');$('result-xp-value').textContent='+'+resultBase;
 $('next').textContent=t('Следующее поле','Next board');$('result-main').textContent=t('На главную','Home');$('result-replay').textContent=t('Повторить','Replay');
 $('result-league-open').hidden=!collision||compact();const gain=el('span','',t('Лига · +2 очка','League · +2'));gain.id='result-league-gain';const leaguePlace=el('span','',t('4-е место','Place 4'));leaguePlace.id='result-league-place';$('league-result').replaceChildren(leagueAvatar('self',0),gain,leaguePlace);
 const panel=$('result-meta');panel.replaceChildren();const cluster=el('div','result-meta-row');
 if(collision&&compact())cluster.append(button(t('Лига · задания дня','League · Daily goals'),()=>open(t('Прогресс','Progress'),p=>{line(p,t('Лига · 4-е место · +2 очка','League · place 4 · +2'));line(p,t('Задания дня · 2/3','Daily goals · 2/3'));line(p,t('Задача дня доступна','Daily challenge available'));}),false,'race-other-progress'));
 else if(collision)cluster.append(button(t('Задания 2/3','Goals 2/3'),()=>open(t('Задания','Goals'),p=>line(p,t('Тестовые данные','Test data')))),button(t('Задача дня','Daily'),()=>open(t('Задача дня','Daily'),p=>line(p,t('Тестовые данные','Test data')))));
 if(race&&!race.outcome)cluster.append(button('★ '+scoreText(race),detail,false,'race-result-action'));
 if(!race&&offerDue&&!collision)cluster.append(button(t('★ Первая гонка бесплатно','★ First race free'),admission,false,'race-offer'));
 panel.append(cluster);panel.hidden=!cluster.childElementCount;
 const rare=$('result-rare');rare.hidden=!collision&&!showTerminal();if(showTerminal())$('result-league-open').before(rare);else panel.after(rare);
 $('result-awards-open').textContent=showTerminal()&&race?.outcome?(race.outcome.place===1?t('★ Победа в гонке','★ Race won'):t('★ Гонка завершена','★ Race finished'))+(collision?t(' · ещё 3 награды',' · 3 more rewards'):''):t('Новые награды · 3','New rewards · 3');
 ad.hidden=!collision;ad.textContent=t('▷ Утроить монеты · макет','▷ Triple coins · fixture');
}
function render(move?:MoveFeedback){
 document.documentElement.lang=settings.language;for(const [id,ru,en] of [['undo','Отмена','Undo'],['sort','Сортировка','Sort'],['return','В лоток','Return'],['help','Подсказка','Hint'],['tab-home','Главная','Home'],['tab-calendar','День','Daily'],['tab-modes','Режимы','Modes'],['tab-profile','Профиль','Profile']] as const){const span=$(id).querySelector('span');if(span)setText(span,t(ru,en));}document.body.classList.toggle('in-play',scene==='play');document.body.classList.toggle('in-hub',scene!=='play');
 document.body.classList.toggle('dark',settings.theme==='dark');document.body.classList.toggle('calm',settings.reducedMotion);
 $('hub').hidden=scene==='play';$('play-screen').hidden=scene!=='play';$('root-tabs').hidden=scene==='play';$('play-screen').classList.add('is-solving');
 $('rank-label').textContent=t('Ранг 4','Rank 4');$('xp-value').textContent='42 / 100';$('xp').style.setProperty('--xp','42%');$('wallet-value').textContent=String(wallet-pendingPrize);
 shelf.hidden=showResult||scene!=='play';shelf.dataset.baseline=String(hideRace);shelf.dataset.unlocked=String(completed>=15);
 $('level').hidden=false;$('level').textContent=mode==='campaign'?t('Поле 24','Board 24'):t('Свободная','Free Play');$('play-context').hidden=false;$('play-context').textContent=tierText();
 $('play-goals').hidden=showResult||completed<5;$('goal-label').textContent=t('Задания','Goals');$('play-goals-progress').textContent='1/3';$('play-goals').setAttribute('aria-label',t('Задания дня · 1 из 3','Daily goals · 1 of 3'));
 if(scene!=='play'||showResult||hideRace)clearNotice();
 for(const id of ['tab-home','tab-calendar','tab-modes','tab-profile']){const tab=$(id);const active=({home:'tab-home',modes:'tab-modes',daily:'tab-calendar',profile:'tab-profile',play:''})[scene]===id;if(active)tab.setAttribute('aria-current','page');else tab.removeAttribute('aria-current');}
 for(const id of ['sort','help','return'])$<HTMLButtonElement>(id).disabled=blocked();
 $<HTMLButtonElement>('undo').disabled=!attempt.history.length||blocked();
 $('storage-note').hidden=true;
 if(scene!=='play')renderHome();
 paintRace();paintResult();feedback.setActive(!blocked());if(scene==='play'){board.update(puzzle,attempt,move);requestAnimationFrame(board.resize);}
}
function goPlay(){advance();scene='play';render();}
function newBoard(){
 epoch++;cancelFlights();board.finishVictory();showResult=false;animating=false;
 index=(index+1)%bank[tier].length;puzzle=getPuzzle(bank[tier][index]!);attempt=createAttempt(puzzle,crypto.randomUUID(),mode);
 if(race?.outcome){terminalBoardId='';}
}
function command(action:BoardAction,metadata:{commandId:string;expectedRevision:number}={commandId:crypto.randomUUID(),expectedRevision:attempt.boardRevision}){
 if(blocked())return;
 const at=now(),before=attempt,result=applyCommand(puzzle,attempt,{...action,...metadata});if(result.outcome!=='applied')return;
 attempt=result.state;render(acceptedFeedback(action,metadata.commandId,before,attempt,result.outcome,result.cue));starGain(before,attempt,action,at);
 if(attempt.status==='won')win();
}
function win(){
 if(showResult||animating)return;
 const id=attempt.id;if(lastResultId!==id){lastResultId=id;const first=!solved.has(puzzle.puzzleId);resultBase=first?({easy:10,standard:15,hard:20,expert:25})[tier]:0;solved.add(puzzle.puzzleId);wallet+=resultBase;if(first){completed++;ordinaryWins++;if(!race&&ordinaryWins%3===0)offerDue=true;}}
 const g=epoch;animating=true;const delay=settings.reducedMotion?0:board.beginVictory();
 setTimeout(()=>{if(g!==epoch)return;board.landVictory();cue('board-win');},delay);
 setTimeout(()=>{if(g!==epoch)return;animating=false;showResult=true;render();},Math.max(delay+120,pendingGain>0?460:0));
}
function fixtureStart(){
 if(race&&!race.outcome)return;
 const bots=makeBots();terminalBoardId='';presentedTerminal='';race={id:crypto.randomUUID(),started:now(),fee:0,target,bots,scores:[0,0,0],credited:new Set(),cursors:[0,0],reached:[0,0,0],outcome:null,rating};
 lastLead=1;seenNear=false;seenOwnNear=false;hasLed=false;clearNotice();lastPaintKey='';render();
}
function solveOne(only=false){
 if(attempt.status==='won'){newBoard();render();}
 const values=answers[puzzle.puzzleId]?.answer;if(!values)return;
 for(const c of puzzle.cells.filter(c=>c.given===undefined&&!Object.hasOwn(attempt.placements,c.id))){
  const i=puzzle.tray.findIndex((v,i)=>v===values[c.id]&&!Object.values(attempt.placements).includes('t'+i));if(i<0)continue;
  command({type:'PlaceFromTray',cellId:c.id,tokenId:'t'+i});
  if(only||attempt.status!=='playing')break;
 }
}
function scenario(name:string){
 close();if(name==='home'){scene='home';render();return;}
 if(name==='baseline'){hideRace=!hideRace;render();return;}
 if(name==='leadDemo'){race=null;tier='standard';index=-1;newBoard();scene='play';fixtureStart();race!.bots[0]!.events=[{at:2200,points:2},{at:20000,points:3}];race!.bots[1]!.events=[{at:25000,points:1}];render();return;}
 if(name==='locked'){completed=completed>=5?0:15;render();return;}
 if(name==='dense'){tier=tier==='expert'?'standard':'expert';index=-1;newBoard();scene='play';render();return;}
 if(name==='collision'){collision=!collision;render();return;}
 if(name==='dark'){settings.theme=settings.theme==='dark'?'light':'dark';render();return;}
 if(name==='en'){settings.language=settings.language==='ru'?'en':'ru';lastPaintKey='';render();return;}
 if(name==='reduced'){settings.reducedMotion=!settings.reducedMotion;cancelFlights();render();return;}
 if(name==='sound'){settings.sound=!settings.sound;feedback.sync();render();return;}
 if(name==='away'){offset+=180000;advance();render();return;}
 if(name==='bot'){offset+=20000;advance();render();return;}
 if(name==='ad'){adPauseAt=Date.now();open(t('Рекламное окно · имитация','Ad window · simulation'),p=>line(p,t('Техническая пауза гонки. Нет SDK и начислений.','Technical race pause. No SDK or rewards.')),'ad');return;}
 if(name==='reset'){race=null;previewBots=null;completed=15;wallet=186;freeUsed=false;rating=12;offset=0;adPaused=0;offerDue=true;showResult=false;tier='standard';mode='campaign';index=-1;solved.clear();terminalBoardId='';presentedTerminal='';newBoard();scene='home';render();return;}
 scene='play';if(attempt.status==='won')newBoard();render();fixtureStart();
 if(name==='nearWin'){race!.scores=[29,25,19];race!.reached=[now()-10,now()-9,now()-8];race!.bots.forEach(b=>{b.events=[{at:now()-race!.started+20000,points:1}];});race!.cursors=[0,0];lastLead=1;paintRace();}
 if(name==='nearLoss'){race!.scores=[12,29,16];race!.reached=[now()-10,now()-9,now()-8];race!.bots[0]!.events=[{at:now()-race!.started+1100,points:1}];race!.bots[1]!.events=[{at:now()-race!.started+20000,points:1}];race!.cursors=[0,0];paintRace();}
 if(name==='solve')solveOne(false);
 if(name==='one')solveOne(true);
}
function lab(){
 open(t('UX-лаборатория','UX laboratory'),p=>{
  line(p,t('Управляемые сценарии, не реальные награды. Боты идут по времени.','Controlled scenarios, not actual rewards. Opponents use wall clock.'));
  for(const [key,label] of [['baseline',t('Сравнить без метазоны','Compare without meta shelf')],['leadDemo',t('Живая смена лидера','Live lead change')],['locked',t('До / после открытия','Before / after unlock')],['dense',t('Плотное / обычное поле','Dense / normal board')],['nearWin',t('Почти победа · 29/30','Near win · 29/30')],['nearLoss',t('Бот почти финишировал','Bot near finish')],['one',t('Поставить одну фишку','Place one tile')],['solve',t('Решить поле · fixture','Solve board · fixture')],['bot',t('Пропустить 20 секунд','Advance 20 seconds')],['away',t('Вернуться через 3 минуты','Return after 3 minutes')],['collision',t('Все награды + видео','All rewards + video')],['ad',t('Реклама · имитация','Ad · simulation')],['dark',t('Тёмная / светлая тема','Dark / light')],['en','RU / EN'],['reduced','Reduced motion'],['sound',t('Звук вкл./выкл.','Toggle sound')],['reset',t('Сбросить прототип','Reset prototype')]] as const)p.append(button(label,()=>scenario(key),false,'lab-'+key));
 },'lab');
}
$('wallet-icon').replaceChildren(menuIcon('coin'));$('rank-icon').replaceChildren(menuIcon('rank'));$('result-coins-icon').replaceChildren(menuIcon('coin'));
for(const [id,icon] of [['tab-home','campaign'],['tab-calendar','calendar'],['tab-modes','modes'],['tab-profile','profile']] as const)$(id).prepend(menuIcon(icon));
btn('home',()=>{cancelFlights();scene='home';render();});btn('result-main',()=>{cancelFlights();scene='home';render();});btn('pause',lab);btn('rank',()=>open(t('Ранг','Rank'),p=>line(p,'42 / 100 XP')));
btn('race-strip',()=>{if(race?.outcome&&!showTerminal()){admission();return;}detail();});btn('play-goals',()=>open(t('Задания дня','Daily goals'),p=>{
 for(const [title,value] of [[t('Решить поле','Solve a board'),'✓ 1/1'],[t('Собрать 4 примера','Solve 4 equations'),'2/4'],[t('Задача дня','Daily challenge'),'0/1']]){const row=el('div','meta-goal-detail');row.append(el('strong','',title),el('span','',value));p.append(row);}
 }));
btn('result-league-open',()=>open(t('Лига','League'),p=>line(p,t('4-е место · тест','Place 4 · test'))));
btn('result-awards-open',()=>{if(showTerminal()&&!collision){detail();return;}open(t('Новые награды','New rewards'),p=>{if(showTerminal())p.append(button(t('Итог гонки','Race result'),detail,true));line(p,t('Деталь мастерской, ранг, достижение — тестовая очередь.','Workshop, rank, achievement — test queue.'));});});
btn('win-rv-bonus',()=>scenario('ad'));btn('next',()=>{newBoard();scene='play';render();});btn('result-replay',()=>{epoch++;cancelFlights();board.finishVictory();attempt=createAttempt(puzzle,crypto.randomUUID(),mode);showResult=false;animating=false;render();});
btn('undo',()=>command({type:'Undo'}));btn('sort',()=>command({type:'SortTray'}));btn('return',()=>board.returnSelected());
btn('help',()=>open(t('Подсказка · макет','Hint · fixture'),p=>{
 line(p,t('Примеры, решённые подсказкой, не дают звёзд. Без списания в лаборатории.','Hint-closed equations earn no stars. No lab payment.'));
 p.append(button(t('Подсказать ход','Give hint'),()=>{close();const c=puzzle.cells.find(c=>c.given===undefined&&!Object.hasOwn(attempt.placements,c.id));if(!c)return;const val=answers[puzzle.puzzleId]?.answer[c.id];const token=puzzle.tray.findIndex((v,i)=>v===val&&!Object.values(attempt.placements).includes('t'+i));if(token<0)return;const before=attempt;attempt=applyHelpLayout(puzzle,attempt,{placements:{...attempt.placements,[c.id]:'t'+token},trayOrder:attempt.trayOrder},crypto.randomUUID());render();starGain(before,attempt,'help',now());if(attempt.status==='won')win();},true));
 }));
for(const [id,s] of [['tab-home','home'],['tab-calendar','daily'],['tab-modes','modes'],['tab-profile','profile']] as const)btn(id,()=>{cancelFlights();scene=s;render();});
document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelFlights();clearNotice();board.finishVictory();feedback.setActive(false);if(dialog.open&&dialog.dataset.kind==='matching'){matchEpoch++;close();}}else{advance();render();}});
window.addEventListener('resize',()=>{if(!board.hasGesture)render();});
window.setInterval(()=>{advance();},200);
Object.assign(window,{__raceUxLab:{scenario, snapshot:()=>({scene,mode,tier,puzzle:puzzle.puzzleId,attempt:structuredClone(attempt),race:race?{...race,credited:[...race.credited]}:null,wallet,freeUsed,completed,showResult,dialog:dialog.dataset.kind,open:dialog.open,terminal:lastTerminalId,flights:starFlights.length,notice:notice.hidden?'':notice.textContent}), version:'UX3'}});
$('startup').hidden=true;document.documentElement.dataset.state='ready';render();
