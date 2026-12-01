import {rankThreshold} from '../app/model';
import type {Save} from '../app/model';
import type {Language} from './locale';

export type HudProfile = Readonly<Pick<Save['profile'],'coins'|'rank'|'xp'>>;
export const hudNumber=(value:number,language:Language):string=>value<1_000_000?String(value):new Intl.NumberFormat(language,{notation:value>=1e12?'scientific':'compact',maximumFractionDigits:1}).format(value);

/** Visual leaves only. The caller sets accessible values from the committed save. */
export function writeHudVisual(profile:HudProfile,language:Language,visualXp=profile.xp):void {
  const text=(id:string,value:string)=>{const e=document.getElementById(id);if(e&&e.textContent!==value)e.textContent=value;};
  const rank=profile.rank>=10000?new Intl.NumberFormat('en',{notation:'compact',maximumFractionDigits:1}).format(profile.rank):String(profile.rank);
  text('wallet-value',hudNumber(profile.coins,language));
  text('rank-label',(language==='ru'?'Ранг ':'Rank ')+rank);
  text('xp-value',`${hudNumber(profile.xp,language)} / ${hudNumber(rankThreshold(profile.rank),language)} XP`);
  const xp=document.getElementById('xp');
  const ratio=`${Math.max(0,Math.min(100,100*visualXp/rankThreshold(profile.rank)))}%`;
  if(xp&&xp.style.getPropertyValue('--xp')!==ratio)xp.style.setProperty('--xp',ratio);
}
