import {leagueAliasVersion} from '../meta/leagueAliases';
import {product} from '../product/releaseProfile';
import {quantity} from './locale';
import {profileDay as leaguePeriodDay} from '../meta/calendar';
import type {Save} from '../app/model';
import {leagueRows,leaguePeriod,leaguePolicyForWeek,leagueNearestRival,leagueRoster,leagueDisplayRow} from '../meta/league';
import type {LeagueResult,LeagueRow} from '../meta/league';
import portraits from './league-art/league-portraits.webp';
import {menuIcon} from './icons';

const previousPlaces=new Map<string,{rank:number;reported:number}>();
export function leagueTimeLeft(ms:number,language:Save['settings']['language'],next=false):string {
 const left=Math.max(0,ms),en=language==='en';
 const days=Math.floor(left/86_400_000),hours=Math.floor(left%86_400_000/3_600_000),mins=Math.floor(left/60_000);
 const time=days?`${days}${en?'d':' д'} ${hours}${en?'h':' ч'}`:hours?`${hours}${en?'h':' ч'} ${Math.floor(left%3_600_000/60_000)}${en?'m':' мин'}`:mins?`${mins}${en?' min':' мин'}`:en?'<1 min':'<1 мин';
 return (next?(en?'New week: ':'Новая неделя: '):(en?'Ends in: ':'До конца: '))+time;
}
const el=<K extends keyof HTMLElementTagNameMap>(tag:K,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n;};
export function leagueAvatar(id:string,portrait=0):HTMLElement{
 const avatar=el('span','league-avatar');avatar.setAttribute('aria-hidden','true');
 if(id==='self')avatar.classList.add('is-self');
 const face=el('span','league-avatar-face');
 face.style.backgroundImage=`url("${portraits}")`;
 face.style.backgroundPosition=`${portrait%4*100/3}% ${Math.floor(portrait/4)*100/3}%`;
 avatar.append(face);
 return avatar;
}
export function leagueMedal(place:number,tier:string):HTMLElement{
 const medal=el('span',`league-medal ${tier}`);medal.setAttribute('aria-hidden','true');
 medal.append(el('i','medal-ribbon left'),el('i','medal-ribbon right'),el('span','medal-disc',String(place)));
 return medal;
}
export function leagueEntry(save:Save,open:()=>void,disabled:boolean,surface:'home'|'profile'='home'):HTMLButtonElement{
 const en=save.settings.language==='en',button=el('button','mode-option league-entry');button.id='league-open';button.disabled=disabled;
 const state=save.league,week=state?.active,self=week&&leagueRows(week,state.lastSeenAt).find(r=>r.id==='self');
 const copy=el('span','quick-copy');copy.append(el('strong','',en?'League':'Лига'),el('span','quick-status',save.leagueQuarantine?(en?'Temporarily unavailable':'Временно недоступна'):self?(en?`${self.place} place · ${self.points} points`:`${self.place} место · ${self.points} очк.`):(en?'Weekly standings':'Недельная таблица')));
 button.append(surface==='profile'?menuIcon('rank'):leagueAvatar('self',save.settings.avatarIndex??0),copy,el('span','quick-arrow','›'));button.onclick=open;return button;
}
export function leagueView(save:Save,join:()=>void,disabled:boolean,now=new Date().toISOString(),newVisit=false):HTMLElement{
 const en=save.settings.language==='en',t=(ru:string,eng:string)=>en?eng:ru,root=el('section','league-page');
 const state=save.league,week=state?.active,last=state?.history.at(-1);
 const current=leaguePeriod(now,save.profile.timeZone);
 const policy=week?.policy??leaguePolicyForWeek(current.startDay);
 const byEquation=policy.version==='league-lab-4';
 const pointsRule=byEquation?t('+1 за новый пример · +7 за сегодняшний дэйлик','+1 per new equation · +7 for Today’s Daily'):t('1–4 очка за поле · до понедельника','1–4 points per board · until Monday');
 if(week)root.classList.add('is-active');
 const heading=el('div','hub-heading');heading.append(el('h1','',t('Лига','League')),el('p','muted',t('Недельная таблица','Weekly standings')));root.append(heading);
 if(save.leagueQuarantine){root.append(el('p','league-warning',t('Лига временно недоступна. Ваши партии, монеты и награды сохранены.','League is temporarily unavailable. Your boards, coins and rewards are preserved.')));return root;}
 const clockBack=!!state&&Date.parse(now)<state.lastSeenAt;
 if(clockBack)root.append(el('p','league-warning',t('Проверьте дату и время устройства. Остальная игра доступна.','Check the device date and time. Ordinary play remains available.')));
 function button(text:string){const b=el('button','primary',text);b.id='league-join';b.disabled=disabled||clockBack;b.onclick=join;return b;}
 function date(day:string){return new Intl.DateTimeFormat(en?'en-GB':'ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));}
 function results(result:LeagueResult,primary=false){
  const box=el('section','league-finish');if(primary)box.id='league-finish';box.dataset.medal=result.id;
  const medal=leagueMedal(result.rank,result.medal.tier);medal.setAttribute('aria-hidden','false');medal.setAttribute('aria-label',t(`Медаль недели · место ${result.rank}`,`Weekly medal · place ${result.rank}`));
  const portrait=leagueAvatar('self',save.settings.avatarIndex??0);portrait.classList.add('medal-avatar');medal.append(portrait);
  const copy=el('div');copy.append(el('p','league-finish-kicker',t('ВАШ ИТОГ','YOUR RESULT')),el('h2','',t(`${result.rank} место`,`${result.rank} place`)),el('p','',t(`${quantity('ru',result.points,'point')} за неделю`,`${result.points} points this week`)),el('p','muted',date(result.startDay)+' — '+date(new Date(Date.parse(result.endDay+'T12:00:00Z')-86_400_000).toISOString().slice(0,10))));
  box.append(medal,copy);return box;
 }
 function table(rows:LeagueRow[],scope:string){
  const list=el('ol','league-table');list.id='league-table';list.dataset.week=scope;list.setAttribute('aria-label',t('Недельная таблица','Weekly standings'));
  for(const source of rows){
   const row=leagueDisplayRow(source,scope),li=el('li',row.id==='self'?'league-row is-self':'league-row');li.dataset.opponent=row.id;li.dataset.points=String(row.points);li.dataset.place=String(row.place);
   if(row.place<=3)li.classList.add('leader','leader-'+row.place);
   const rank=el('span','league-place',String(row.place));rank.setAttribute('aria-label',t(`Место ${row.place}`,`Place ${row.place}`));
   const alias=row.name[en?1:0],name=el('strong','league-name',alias);
   if(/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(alias))name.lang='ja';
   else if(/\p{Script=Han}/u.test(alias))name.lang='zh-Hans';
   else if(row.id!=='self')name.lang=/\p{Script=Cyrillic}/u.test(alias)?'ru':'en';
   li.append(rank,leagueAvatar(row.id,row.id==='self'?(save.settings.avatarIndex??0):row.avatar),name,
     el('strong','league-points',String(row.points)));
   list.append(li);
  }
  return list;
 }
 if(week&&state){
  const rows=leagueRows(week,state.lastSeenAt),self=rows.find(r=>r.id==='self')!,left=Math.max(0,week.endAt-Math.max(Date.parse(now),state.lastSeenAt));
  const status=el('section','league-status');
  const place=el('span','league-standing');place.append(el('b','',String(self.place)),el('span','',t('место','place')));
  const score=el('span','league-total');score.append(el('b','',String(self.points)),el('span','',t(quantity('ru',self.points,'point').split(' ').slice(1).join(' '),'points')));
  status.append(place,score,Object.assign(el('span','league-countdown',leagueTimeLeft(left,save.settings.language)),{id:'league-remaining'}));
  root.append(status);
  if(byEquation){
   const joined=leagueRows(week,week.joinedAt).find(row=>row.id!=='self')!;
   const late=week.joinedAt-week.startAt>=86_400_000;
   if(late)root.append(el('p','league-observation',t(`Вступление ${date(leaguePeriodDay(new Date(week.joinedAt).toISOString(),save.profile.timeZone))} · у лидера было ${joined.points} очк.`,
    `Joined ${date(leaguePeriodDay(new Date(week.joinedAt).toISOString(),save.profile.timeZone))} · leader had ${joined.points} points`)));
   const placeKey=save.profile.id+':'+week.id;
   const prior=previousPlaces.get(placeKey);
   const moved=prior&&prior.rank!==self.place?prior.rank-self.place:newVisit?0:prior?.reported??0;
   previousPlaces.set(placeKey,{rank:self.place,reported:moved});
   const nearby=leagueNearestRival(rows,self);
   if(moved>0)root.append(el('p','league-observation',t(`Обгон · ${self.place+moved} → ${self.place}-е место`,`Up ${moved} · now in place ${self.place}`)));
   else if(nearby){
    const gap=Math.abs(nearby.points-self.points),name=nearby.name[en?1:0];
    root.append(el('p','league-observation',gap===0?t(`Вровень с ${name}`,`Level with ${name}`):nearby.place>self.place?t(`Отрыв от ${name} · ${gap} очк.`,`Lead over ${name} · ${gap} pts`):t(`До ${name} · ${gap} очк.`,`To ${name} · ${gap} pts`)));
   }
  }
  root.append(table(rows,week.id));
 }else{
  if(last)root.append(results(last,true));
  else{
   const invite=el('section','league-invite');invite.append(leagueMedal(1,'gold'),el('h2','',t('Медаль за место в тройке','A medal for the top three')),
     el('p','',pointsRule));
   const period=leaguePeriod(now,save.profile.timeZone),roster=leagueRoster(`${save.profile.id}:${period.startDay}:${policy.version}`,leagueAliasVersion),faces=el('div','league-roster');
   for(const [i,identity] of roster.entries()){const face=leagueAvatar('bot-'+i,identity.avatar);face.title=identity.name[en?1:0];faces.append(face);}invite.append(faces);root.append(invite);
  }
  const left=Math.max(0,current.endAt-Math.max(Date.parse(now),state?.lastSeenAt??0));
  if(!last||last.startDay!==current.startDay){
    const remaining=el('p','league-countdown',leagueTimeLeft(left,save.settings.language));remaining.id='league-remaining';
    const actions=el('div','league-join-actions');
    actions.append(remaining,button(last?t('В новую неделю','Join the new week'):t('Участвовать','Join the league')));
    root.append(actions);
  }else{
    const next=el('p','league-countdown',leagueTimeLeft(left,save.settings.language,true));next.id='league-next-week-remaining';root.append(next);
  }
  if(last)root.append(table(last.rows,last.id));
 }
 if(product.candidate){
  const rules=el('details','league-info');rules.id='league-rules';
  const summary=el('summary','',!week&&!last?t('Правила лиги','League rules'):pointsRule);
  summary.setAttribute('aria-label',t('О правилах Лиги','About League rules'));
  rules.append(summary,el('p','',byEquation
    ?t('Кампания, Свободная игра и архив дэйликов. Пример засчитывается один раз. Объяснение сохраняет очко, автоподстановка расходует зачёт. Соперники набирают очки с понедельника.',
      'Campaign, Free Play and archived Dailies. Each equation counts once. Explain keeps the point available. Reveal uses up the equation. Opponents score from Monday.')
    :t('Соперники набирают очки с понедельника. Поле засчитывается один раз. При равных очках вы выше, медаль сохраняется после итога недели.',
      'Opponents score from Monday. Each board counts once. Ties favour you, and the weekly medal saves automatically.')));
  root.insertBefore(rules,root.querySelector('#league-table'));
 }else{
 const rules=el('details','hub-panel');rules.id='league-rules';rules.append(el('summary','',t('Правила лиги','League rules')));
 rules.append(el('p','',t('Соперники набирают очки с понедельника.','Opponents score from Monday.')),
  el('p','',pointsRule),
  el('p','',byEquation?t('Каждый пример засчитывается один раз. Объяснение оставляет очко за самостоятельную постановку.','Each equation counts once. A manual move after an explanation can still score.')
    :t('Кампания, Свободная игра и День. Одно поле — один зачёт за неделю.','Campaign, Free Play and Daily count. Each board scores once per week.')),
  el('p','',t('Новая неделя начинается в понедельник в 00:00. При позднем вступлении соперники сохраняют очки с начала недели.','A new week begins Monday at 00:00. On late entry, opponents keep their points from the start of the week.')),
  el('p','',t('При равных очках вы выше. Медаль сохраняется автоматически, без дополнительных монет или подсказок. Без очков — медаль участника. Реклама очки не умножает.','Ties favour you. Your medal saves automatically, with no extra coins or hints. Zero points earn a participation medal. Ads never multiply points.')));
 if(week&&week.policy.version!=='league-lab-3'&&week.policy.version!=='league-lab-4')rules.append(el('p','muted',t('Текущая неделя продолжается по прежним правилам.','Your current week continues under its original rules.')));
 root.append(rules);
 }
 const history=state?.history;
 if(history?.length){const archive=el('details','hub-panel');archive.id='league-history';archive.append(el('summary','',t(`Ваши медали · ${history.length}`,`Your medals · ${history.length}`)));for(const result of [...history].reverse())archive.append(results(result));root.append(archive);}
 return root;
}
