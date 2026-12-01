import {Capacitor,registerPlugin} from '@capacitor/core';
import {product} from '../product/releaseProfile';
import type {Language} from './locale';
export interface PrivacyStatus {enabled:boolean;loaded:boolean;ageRestricted?:boolean|null;consent?:boolean|null}
export interface PrivacyBridge {adPrivacy():Promise<PrivacyStatus>;saveAdPrivacy(choices:{ageRestricted:boolean;consent:boolean}):Promise<PrivacyStatus>}
export function nativePrivacyBridge():PrivacyBridge|undefined {
 if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('CrossmathAds'))return;
 return registerPlugin<PrivacyBridge>('CrossmathAds');
}
/** Ordinary, optional settings; no SDK or game-save authority in this view. */
export class AdPrivacySettings {
 private disposed=false;private started=false;private writing=false;private enabled=false;
 private age:boolean|undefined;private consent:boolean|undefined;private loaded=false;private saved=false;private generation=0;
 private timer:ReturnType<typeof setTimeout>|undefined;
 private readonly entry=document.createElement('button');private readonly dialog=document.createElement('dialog');
 private readonly notice=document.createElement('div');
 private readonly noticeOpen=document.createElement('button');
 private readonly noticeDismiss=document.createElement('button');
 private dismissed=false;
 constructor(private readonly bridge:PrivacyBridge|undefined,private readonly language:()=>Language,private readonly block:(blocked:boolean)=>void,private readonly ack:()=>((accepted:boolean)=>void)|undefined,private readonly canOpen:()=>boolean,private readonly choicesChanged:()=>void){
  this.entry.textContent='Реклама и данные';this.entry.dataset.en='Ads and data';this.entry.id='privacy-open';this.entry.type='button';this.entry.className='hub-button';this.entry.hidden=true;this.entry.setAttribute('aria-haspopup','dialog');
  const settings=document.getElementById('settings-options')!;
  if(product.demoCommerce)settings.after(this.entry);else settings.append(this.entry);
  this.dialog.id='privacy-dialog';this.dialog.className='privacy-dialog';this.dialog.setAttribute('aria-labelledby','privacy-title');
  this.dialog.innerHTML='<h2 id="privacy-title"></h2><p id="privacy-description"></p><fieldset><legend id="privacy-age-label"></legend><div class="buttons"><button type="button" id="privacy-age-child"></button><button type="button" id="privacy-age-adult"></button></div></fieldset><fieldset><legend id="privacy-consent-label"></legend><div class="buttons"><button type="button" id="privacy-consent-yes"></button><button type="button" id="privacy-consent-no"></button></div></fieldset><p id="privacy-status" role="status"></p><p><a id="privacy-policy" href="https://yandex.com/legal/confidential/" target="_blank" rel="noopener noreferrer"></a></p><div class="buttons"><button type="button" id="privacy-close"></button><button type="button" id="privacy-save" class="primary"></button></div>';
  document.body.append(this.dialog);
  this.entry.onclick=()=>this.open();
  if(product.demoCommerce&&bridge){
   try{this.dismissed=localStorage.getItem('crossmath.ads-setup-dismissed')==='1';}catch{/* optional notice */}
   this.notice.className='ads-setup-notice';this.notice.hidden=true;
   this.noticeOpen.type=this.noticeDismiss.type='button';
   this.noticeOpen.className=this.noticeDismiss.className='control';
   this.noticeOpen.onclick=()=>this.open();
   this.noticeDismiss.onclick=()=>{
    this.dismissed=true;this.render();
    try{localStorage.setItem('crossmath.ads-setup-dismissed','1');}catch{/* already dismissed for this page */}
   };
   this.notice.append(this.noticeOpen,this.noticeDismiss);
  }
  for(const [id,key,value] of [['privacy-age-child','age',true],['privacy-age-adult','age',false],['privacy-consent-yes','consent',true],['privacy-consent-no','consent',false]] as const)this.node(id).onclick=()=>{if(this.writing)return;++this.generation;this[key]=value;this.render();};
  this.node('privacy-save').onclick=()=>{if(!this.bridge||this.writing||!this.loaded||this.age===undefined||this.consent===undefined)return;
   const acknowledge=this.ack();++this.generation;this.writing=true;this.message('Сохраняем…','Saving…');this.render();
   void this.bridge.saveAdPrivacy({ageRestricted:this.age,consent:this.consent}).then(status=>{if(this.disposed)return;this.apply(status);acknowledge?.(true);this.message('Выбор сохранён.','Choices saved.');}).catch(()=>{if(!this.disposed)this.message('Не удалось сохранить. Повторите попытку.','Could not save. Try again.');}).finally(()=>{if(!this.disposed){this.writing=false;this.render();}});
  };
  this.node('privacy-close').onclick=()=>this.close();this.dialog.oncancel=e=>{e.preventDefault();this.close();};
 }
 needsChoice():boolean {return this.enabled&&!this.saved;}
 hasSavedChoices():boolean {return this.saved;}
 syncHome(home:HTMLElement|undefined):void{
  if(!product.demoCommerce||!this.bridge)return;
  if(!home)this.notice.remove();
  else if(this.notice.parentElement!==home)home.append(this.notice);
  this.localizeNotice();
 }
 open():void {
  if(!this.enabled||!this.canOpen()||this.dialog.open)return;
  this.localize();this.block(true);this.dialog.showModal();void this.read();
 }
 start():void{if(this.started||this.disposed||!this.bridge)return;this.started=true;void this.read(0);}
 private node(id:string):HTMLButtonElement{return this.dialog.querySelector('#'+id) as HTMLButtonElement;}
 private async read(attempt=0):Promise<void>{if(this.writing)return;const generation=++this.generation;try{const status=await this.bridge!.adPrivacy();if(this.disposed||this.writing||generation!==this.generation)return;this.apply(status);if(status.enabled&&!status.loaded&&attempt<5)this.timer=setTimeout(()=>void this.read(attempt+1),500);else if(!status.loaded)this.message('Настройки ещё загружаются. Закройте и откройте окно ещё раз.','Choices are still loading. Close and reopen this window.');}catch{if(!this.disposed)this.message('Рекламный сервис недоступен. Играйте дальше.','Advertising is unavailable. You can keep playing.');}}
 private apply(status:PrivacyStatus):void{
  const saved=typeof status.ageRestricted==='boolean'&&typeof status.consent==='boolean';
  const changed=this.saved!==saved||this.enabled!==status.enabled;
  this.enabled=status.enabled;this.loaded=status.loaded;this.saved=saved;
  this.age=typeof status.ageRestricted==='boolean'?status.ageRestricted:undefined;
  this.consent=typeof status.consent==='boolean'?status.consent:undefined;
  this.entry.hidden=!status.enabled;
  this.localize();this.render();
  if(changed)this.choicesChanged();
 }
 private localize():void{const en=this.language()==='en';const texts:Record<string,[string,string]>={
  'privacy-title':['Реклама и данные','Ads and data'],'privacy-description':['В этой тестовой сборке используется реклама Яндекса и обязательный компонент AppMetrica. SDK может обрабатывать сведения об устройстве и использовании приложения. Сделайте оба выбора, чтобы включить тестовые запросы. До сохранения выбора реклама выключена.','This test build uses Yandex ads and the required AppMetrica component. The SDK may process device and app usage data. Make both choices to enable demo requests. Ads stay off until choices are saved.'],
  'privacy-age-label':['Возраст игрока','Player age'],'privacy-age-child':['Младше 13 лет','Under 13'],'privacy-age-adult':['13 лет и старше','13 or older'],
  'privacy-consent-label':['Согласие на обработку данных для персонализации рекламы','Consent to data processing for personalized ads'],'privacy-consent-yes':['Согласен','Allow'],'privacy-consent-no':['Не согласен','Decline'],
  'privacy-policy':['Политика конфиденциальности Яндекса','Yandex privacy policy'],'privacy-close':['Закрыть','Close'],'privacy-save':['Сохранить выбор','Save choices']};
  this.entry.textContent=en?'Ads and data':'Реклама и данные';for(const [id,pair]of Object.entries(texts))this.node(id).textContent=pair[en?1:0];
  this.localizeNotice();
 }
 private localizeNotice():void{
  if(!this.notice.isConnected)return;
  const en=this.language()==='en';
  const open=en?'Set up demo ads':'Настроить тестовую рекламу',dismiss=en?'Hide':'Скрыть';
  if(this.noticeOpen.textContent!==open)this.noticeOpen.textContent=open;
  if(this.noticeDismiss.textContent!==dismiss)this.noticeDismiss.textContent=dismiss;
 }
 private render():void{for(const [id,key,value] of [['privacy-age-child','age',true],['privacy-age-adult','age',false],['privacy-consent-yes','consent',true],['privacy-consent-no','consent',false]] as const){const node=this.node(id);node.setAttribute('aria-pressed',String(this[key]===value));node.disabled=this.writing||!this.loaded;}
  this.node('privacy-save').disabled=this.writing||!this.loaded||this.age===undefined||this.consent===undefined;
  const hideNotice=this.dismissed||!this.loaded||!this.needsChoice();
  if(this.notice.hidden!==hideNotice)this.notice.hidden=hideNotice;
 }
 private message(ru:string,en:string):void{this.node('privacy-status').textContent=this.language()==='en'?en:ru;}
 private close():void{if(!this.dialog.open)return;this.dialog.close();this.block(false);this.entry.focus({preventScroll:true});}
 onBack():boolean{if(!this.dialog.open)return false;this.close();return true;}
 dispose():void{this.disposed=true;clearTimeout(this.timer);this.close();this.dialog.remove();this.entry.remove();this.notice.remove();}
}
