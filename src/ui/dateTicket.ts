import type {Language} from './locale';

const monthLabels={
  ru:['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'],
  en:['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],
} as const;

/** A calendar key is a date, never an instant in the device's time zone. */
export function humanDate(day:string,language:Language,year=true):string {
  return new Intl.DateTimeFormat(language==='ru'?'ru-RU':'en-GB',
    {day:'numeric',month:'long',...(year?{year:'numeric'}:{}),timeZone:'UTC'})
    .format(new Date(`${day}T12:00:00Z`));
}
export function dateTicket(day:string,language:Language,compact=false):HTMLTimeElement {
  const ticket=document.createElement('time');ticket.className='home-tear date-ticket'+(compact?' compact':'');
  ticket.dateTime=day;ticket.setAttribute('aria-label',humanDate(day,language));
  const month=document.createElement('span');month.className='tear-month';
  month.textContent=monthLabels[language][Number(day.slice(5,7))-1]??'';
  const number=document.createElement('strong');number.className='tear-day';number.textContent=String(Number(day.slice(-2)));
  month.setAttribute('aria-hidden','true');number.setAttribute('aria-hidden','true');ticket.append(month,number);return ticket;
}
