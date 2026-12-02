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
import { createAttempt, applyCommand } from '../core/engine';
import { BoardView } from '../ui/board';
import { Feedback } from '../ui/feedback';
import { acceptedFeedback } from '../ui/playFeedback';
import type { MoveFeedback } from '../ui/playFeedback';
import type { BoardAction } from '../core/types';
import type { Settings } from '../app/model';
import { menuIcon } from '../ui/icons';

// UX-only test data. Never import main/GameSession/SaveRepository/ads or write storage.
const markup=new DOMParser().parseFromString(shell,'text/html');
markup.querySelectorAll('script').forEach(n=>n.remove());
document.body.replaceChildren(...Array.from(markup.body.children).map(n=>document.importNode(n,true)));
const $=<T extends HTMLElement=HTMLElement>(id:string)=>document.getElementById(id)! as T;
const btn=(id:string,fn:()=>void)=>{$<HTMLButtonElement>(id).onclick=fn;};
const dialog=document.createElement('dialog');
dialog.id='race-lab-dialog';
document.body.append(dialog);
const banner=document.createElement('div');banner.id='race-lab-banner';
banner.textContent='UX-ПРОТОТИП · резерв баннера 50 px · тестовые данные';
document.body.append(banner);
const chip=document.createElement('button');chip.id='race-chip';chip.type='button';chip.hidden=true;
$('play-context').after(chip);
const raceRow=document.createElement('button');raceRow.id='race-result-row';raceRow.type='button';raceRow.hidden=true;
raceRow.innerHTML='<span id="race-result-star" aria-hidden="true">★</span><span id="race-result-copy"></span><span id="race-result-count"></span>';
$('result-league-open').before(raceRow);
const ad=document.createElement('button');ad.id='win-rv-bonus';ad.type='button';ad.className='hub-button';ad.textContent='▷ Утроить монеты · видео (макет)';ad.hidden=true;
$('next').after(ad);
const settings:Settings={theme:'light',language:'ru',sound:false,vibration:false,reducedMotion:false,timerVisible:false};
const feedback=new Feedback(()=>settings);feedback.prewarm();
const easy=['cm-own-01-013','cm-own-01-010','cm-own-01-012'];
let index=0,puzzle=getPuzzle(easy[index]!),attempt=createAttempt(puzzle,crypto.randomUUID(),'free');
let scene:'home'|'play'='home',layout:'A'|'B'|'none'='A',race:'idle'|'active'|'won'|'lost'='idle',wins=0,rivals=[0,0],collision=false,dense=false,showResult=false,animating=false,epoch=0;
const target=3;
const answer=(solutions as Record<string,{answer:number[]}>);
const raceLabel=()=>race==='lost'?'Гонка завершена':race==='won'?'1-е место':race==='active'?'★ '+wins+'/'+target+' · '+place()+'-е':'Гонка';
const place=()=>1+rivals.filter(p=>p>wins).length;
const blocked=()=>scene!=='play'||showResult||dialog.open||animating||document.hidden;
const board=new BoardView($('board'),$('tray'),$('note'),feedback,blocked,()=>settings.reducedMotion,command,()=>settings.language);
function button(label:string,action:()=>void,primary=false):HTMLButtonElement{
 const b=document.createElement('button');b.type='button';b.className=primary?'primary':'hub-button';b.textContent=label;b.onclick=action;return b;
}
function open(title:string,body:(node:HTMLDivElement)=>void){
 if(dialog.open)dialog.close();dialog.replaceChildren();const h=document.createElement('h2');h.textContent=title;dialog.append(h);
 const panel=document.createElement('div');panel.className='race-lab-stack';dialog.append(panel);body(panel);
 panel.append(button('Закрыть',()=>dialog.close()));
 dialog.showModal();feedback.setActive(false);board.update(puzzle,attempt);
}
dialog.addEventListener('close',()=>{feedback.setActive(!blocked());render();});
function textLine(parent:HTMLElement,text:string){const p=document.createElement('p');p.textContent=text;parent.append(p);}
function detail(){
 open('Гонка звёзд',p=>{
   textLine(p,'Тестовый раунд · два компьютерных соперника. Обычные поля, без настоящих наград.');
   for(const [name,value] of [['Вы',wins],['Графит · компьютер',rivals[0]!],['Клевер · компьютер',rivals[1]!]] as const){
     const row=document.createElement('div');row.className='race-lab-progress';
     const label=document.createElement('span');label.textContent=name+' · '+value+'/'+target;
     const track=document.createElement('i');track.style.setProperty('--fraction',String(value/target*100)+'%');row.append(label,track);p.append(row);
   }
   if(race==='idle'||race==='won'||race==='lost')p.append(button('Начать гонку',()=>{dialog.close();join();},true));
   else p.append(button('Продолжить',()=>{dialog.close();scene='play';render();},true));
   if(race==='active')p.append(button('Выйти из гонки',()=>{race='idle';dialog.close();render();}));
 });
}
function join(){race='active';wins=0;rivals=[0,0];if(attempt.status==='won')newBoard();scene='play';render();}
function renderHome(){
 const hub=$('hub');hub.dataset.screen='modes';hub.replaceChildren();
 const heading=document.createElement('h1');heading.textContent='Режимы';hub.append(heading);
 const ordinary=document.createElement('section');ordinary.className='hub-panel';
 const h=document.createElement('h2');h.textContent='Свободная игра';ordinary.append(h,button('Продолжить поле',()=>{scene='play';render();},true));hub.append(ordinary);
 const offer=document.createElement('section');offer.className='hub-panel';
 const title=document.createElement('h2');title.textContent='Гонка звёзд';offer.append(title);
 textLine(offer,race==='active'?'Гонка сохранена в этой сессии · '+raceLabel():'Решите несколько обычных полей раньше двух компьютерных соперников.');
 offer.append(button(race==='active'?'Продолжить гонку':'Подробнее',detail,true));hub.append(offer);
 textLine(hub,'Макет входа в режимы. Настройки справа — сценарии UX-лаборатории.');
}
function render(move?:MoveFeedback){
 document.body.classList.toggle('in-play',scene==='play');document.body.classList.toggle('in-hub',scene==='home');
 document.body.classList.toggle('dark',settings.theme==='dark');document.body.classList.toggle('calm',settings.reducedMotion);
 $('hub').hidden=scene==='play';$('play-screen').hidden=scene==='home';$('root-tabs').hidden=scene==='play';
 $('play-screen').classList.add('is-solving');
 $('rank-label').textContent='Ранг 4';$('xp-value').textContent='42 / 100';$('xp').style.setProperty('--xp','42%');$('wallet-value').textContent='186';
 $('level').hidden=false;$('level').textContent='Свободная игра';$('play-context').hidden=false;
 $('play-context').textContent=({'easy':'Лёгкий','standard':'Средний','hard':'Сложный','expert':'Очень сложный'})[puzzle.difficulty];
 const showRace=race!=='idle'&&layout!=='none';
 chip.hidden=!(showRace&&layout==='A'&&scene==='play');chip.textContent=raceLabel();chip.setAttribute('aria-label','Гонка · '+raceLabel());
 $('play-goals').hidden=showResult;$('play-goals-progress').textContent=showRace&&layout==='B'?raceLabel():'Зад. 1/3';
 $('play-goals').setAttribute('aria-label',showRace&&layout==='B'?'Гонка и задания дня':'Задания дня');
 $('result').hidden=!showResult||scene!=='play';
 $('result').dataset.stage='settled';
 $('result-subtitle').textContent='Поле решено · тестовые значения';$('result-coins-value').textContent='+15';$('result-coins-label').textContent='монет';$('result-xp-value').textContent='+15';
 raceRow.hidden=!showRace;
 $('race-result-copy').textContent=race==='won'?'Гонка выиграна!':race==='lost'?'Гонка завершена':'Гонка · прогресс';
 $('race-result-count').textContent=wins+'/'+target;
 $('result-league-open').hidden=!collision;$('league-result').textContent='Лига · +2 очка · 4-е место';
 $('result-meta').hidden=!collision;
 $('result-rare').hidden=!collision&&race!=='won';
 $('result-awards-open').textContent=race==='won'?(collision?'Гонка выиграна · ещё 3 награды':'Победа в гонке · медаль'):'Новые награды · 3';
 ad.hidden=!collision;
 ($<HTMLButtonElement>('undo')).disabled=!attempt.history.length||blocked();
 for(const id of ['sort','help','return'])$<HTMLButtonElement>(id).disabled=blocked();
 $('storage-note').hidden=true;
 if(scene==='home')renderHome();
 feedback.setActive(!blocked());
 board.update(puzzle,attempt,move);
 requestAnimationFrame(board.resize);
}
function newBoard(){epoch++;board.finishVictory();showResult=false;animating=false;index=(index+1)%easy.length;puzzle=getPuzzle(dense?'cm-own-01-025':easy[index]!);attempt=createAttempt(puzzle,crypto.randomUUID(),'free');}
function command(action:BoardAction,metadata={commandId:crypto.randomUUID(),expectedRevision:attempt.boardRevision}){
 if(blocked())return;
 const before=attempt,result=applyCommand(puzzle,attempt,{...action,...metadata});
 if(result.outcome!=='applied')return;
 attempt=result.state;render(acceptedFeedback(action,metadata.commandId,before,attempt,result.outcome,result.cue));
 if(attempt.status==='won')win();
}
function win(){
 if(showResult||animating)return;
 if(race==='active'){wins=Math.min(target,wins+1);rivals=rivals.map(v=>Math.min(target-1,v+1));if(wins===target)race='won';}
 const g=++epoch;animating=true;const delay=settings.reducedMotion?0:board.beginVictory();
 setTimeout(()=>{if(g!==epoch)return;board.landVictory();feedback.resultCue('board-win',g,true);},delay);
 setTimeout(()=>{if(g!==epoch)return;animating=false;showResult=true;render();
   if(!raceRow.hidden&&!settings.reducedMotion)$('race-result-star').animate([{transform:'translateX(0) scale(1)'},{transform:'translateX(4px) scale(1.22)'},{transform:'translateX(0) scale(1)'}],{duration:230});
 },delay+120);
}
function fixtureWin(final=false){
 if(dialog.open)dialog.close();if(attempt.status==='won')newBoard();
 if(race==='idle'||race==='lost'||race==='won'){race='active';wins=0;rivals=[0,0];}
 if(final)wins=target-1;
 scene='play';showResult=false;render();
 const values=answer[puzzle.puzzleId]?.answer;if(!values)return;
 const missing=puzzle.cells.filter(c=>c.given===undefined&&!Object.hasOwn(attempt.placements,c.id));
 // Reset any wrong fixture input and apply actual ordinary board commands with physical token IDs.
 attempt=createAttempt(puzzle,crypto.randomUUID(),'free');render();
 for(const c of puzzle.cells.filter(c=>c.given===undefined)){
   const i=puzzle.tray.findIndex((v,i)=>v===values[c.id]&&!Object.values(attempt.placements).includes('t'+i));
   if(i<0)throw Error('Fixture token missing');
   command({type:'PlaceFromTray',cellId:c.id,tokenId:'t'+i});
 }
 void missing;
}
function lab(){
 open('UX-лаборатория',p=>{
   textLine(p,'Сценарии меняют только тестовые данные. A — индикатор сверху; B — общий нижний инструмент; без гонки — контроль.');
   for(const option of ['A','B','none'] as const)p.append(button(option==='none'?'Контроль без индикатора':'Компоновка '+option+(layout===option?' ✓':''),()=>{layout=option;dialog.close();render();}));
   p.append(button('Плотное / обычное поле',()=>{dense=!dense;newBoard();scene='play';dialog.close();render();}));
   p.append(button('Обычная победа (fixture)',()=>fixtureWin()));
   p.append(button('Финал гонки (fixture)',()=>fixtureWin(true)));
   p.append(button('Соперник финишировал',()=>{race='lost';rivals=[3,2];dialog.close();scene='play';render();}));
   p.append(button('Все мета-награды + видео'+(collision?' ✓':''),()=>{collision=!collision;dialog.close();render();}));
   p.append(button('Внешнее окно (имитация)',()=>{dialog.close();setTimeout(()=>open('Рекламное окно · имитация',n=>textLine(n,'Нет SDK, нет показа, нет начисления. Закрытие возвращает к прежней партии.')),0);}));
   p.append(button('Тёмная / светлая тема',()=>{settings.theme=settings.theme==='dark'?'light':'dark';dialog.close();render();}));
   p.append(button('Звук '+(settings.sound?'вкл.':'выкл.'),()=>{settings.sound=!settings.sound;dialog.close();render();}));
   p.append(button('Reduced motion '+(settings.reducedMotion?'вкл.':'выкл.'),()=>{settings.reducedMotion=!settings.reducedMotion;dialog.close();render();}));
 });
}
$('wallet-icon').replaceChildren(menuIcon('coin'));$('rank-icon').replaceChildren(menuIcon('rank'));$('result-coins-icon').replaceChildren(menuIcon('coin'));
$('result-meta').innerHTML='<div class="result-meta-row"><button type="button" id="lab-goal">Задания 2/3</button><button type="button" id="lab-daily">Задача дня</button></div>';
btn('lab-goal',()=>open('Задания дня',p=>textLine(p,'Тестовый прогресс: 2 из 3.')));btn('lab-daily',()=>open('Задача дня',p=>textLine(p,'Контекстный вход; прогресс гонки остаётся.')));
btn('home',()=>{scene='home';render();});btn('result-main',()=>{scene='home';render();});
btn('pause',lab);btn('rank',()=>open('Ранг',p=>textLine(p,'42 из 100 XP · тестовые данные.')));
btn('race-chip',detail);btn('race-result-row',detail);btn('play-goals',()=>layout==='B'&&race!=='idle'?open('Прогресс',p=>{p.append(button('Гонка · '+raceLabel(),detail,true));textLine(p,'Задания дня · 1/3');}):open('Задания дня',p=>textLine(p,'1 из 3 · тестовые данные.')));
btn('result-league-open',()=>open('Лига',p=>textLine(p,'4-е место · тестовые очки.')));
btn('result-awards-open',()=>open('Новые награды',p=>textLine(p,(race==='won'?'Медаль гонки. ':'')+'Деталь мастерской, ранг, достижение — тестовая очередь.')));
btn('win-rv-bonus',()=>open('Видео · имитация',p=>textLine(p,'Без SDK и без изменения баланса.')));
btn('next',()=>{newBoard();scene='play';render();});btn('result-replay',()=>{newBoard();render();});
btn('undo',()=>command({type:'Undo'}));btn('sort',()=>command({type:'SortTray'}));btn('return',()=>board.returnSelected());
btn('help',()=>open('Подсказка · макет',p=>textLine(p,'Помощь не списывает ресурсы в UX-лаборатории.')));
for(const id of ['tab-home','tab-calendar','tab-modes','tab-profile'])btn(id,()=>{scene='home';render();});
document.addEventListener('visibilitychange',()=>{feedback.setActive(!blocked());if(document.hidden)board.finishVictory();else render();});
$('startup').hidden=true;document.documentElement.dataset.state='ready';render();
