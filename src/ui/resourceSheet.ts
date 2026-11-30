import type {Save} from '../app/model';
import {storeCoinClaimed} from '../platform/adState';
import type {StoreKind} from '../platform/adState';
import type {AdsController,InlineBannerBounds} from '../platform/ads';
import type {Language} from './locale';

export class ResourceSheet {
  private readonly dialog=document.createElement('dialog');
  private readonly inlineDebug=document.createElement('output');
  private readonly observer:ResizeObserver;
  private timer:number|undefined;
  private returnFocus:HTMLElement|undefined;
  private wasInline=false;
  private coins:number|undefined;
  private balanceMotion:Animation|undefined;
  private lastInline=0;
  private inlineWork:Promise<void>|undefined;

  constructor(private readonly ads:AdsController|undefined,private readonly state:()=>Save,
    private readonly language:()=>Language,private readonly isBlocked:()=>boolean,
    private readonly block:(value:boolean)=>void,private readonly reward:(kind:StoreKind)=>void,
    private readonly privacyNeeded:()=>boolean,private readonly openPrivacy:()=>void){
    this.dialog.id='resource-sheet';
    this.dialog.setAttribute('aria-labelledby','resource-title');
    this.dialog.innerHTML='<button id="resources-close" type="button" autofocus></button><h2 id="resource-title"></h2><p id="resource-balances" aria-live="polite"></p><div class="resource-offers"><button class="hub-button" id="store-coin" type="button"></button><button class="hub-button" id="store-hint" type="button"></button><p id="resource-status" role="status"></p><button class="hub-button" id="resources-privacy" type="button" hidden></button></div><div id="store-inline-ad" aria-hidden="true" hidden></div>';
    this.inlineDebug.style.cssText='position:fixed;top:3px;left:16px;font-size:10px;pointer-events:none';
    this.dialog.append(this.inlineDebug);
    document.body.append(this.dialog);
    for(const kind of ['store-coin','store-hint'] as const){
      const button=this.node(kind);
      button.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24" width="24" height="24"><rect x="2" y="4" width="20" height="16" rx="3" fill="none" stroke="currentColor"/><path fill="currentColor" d="M10 8l6 4-6 4z"/></svg><span></span>';
      button.onclick=()=>this.reward(kind);
    }
    this.node('resources-close').onclick=()=>this.close();
    this.node('resources-privacy').onclick=()=>{this.close();this.openPrivacy();};
    this.dialog.oncancel=event=>{event.preventDefault();this.close();};
    this.dialog.addEventListener('scroll',this.unstable,{passive:true});
    this.dialog.addEventListener('pointerdown',this.unstable,{passive:true});
    this.observer=new ResizeObserver(this.unstable);
    this.observer.observe(this.dialog);
    window.addEventListener('resize',this.unstable);
    document.addEventListener('visibilitychange',this.unstable);
  }
  private node(id:string){return this.dialog.querySelector<HTMLElement>('#'+id)!;}
  open(from:HTMLElement):void{
    if(this.dialog.open)return;
    this.returnFocus=from;this.coins=undefined;
    this.dialog.showModal();
    this.block(true);
    this.render();
    this.unstable();
  }
  close():boolean{
    if(!this.dialog.open)return false;
    this.dialog.close();
    this.unstable();this.balanceMotion?.cancel();
    this.block(false);this.returnFocus?.focus({preventScroll:true});
    return true;
  }
  dispose():void{
    this.close();
    this.observer.disconnect();
    window.removeEventListener('resize',this.unstable);
    document.removeEventListener('visibilitychange',this.unstable);
    this.dialog.remove();
  }
  private readonly unstable=()=>{
    clearTimeout(this.timer);this.timer=undefined;
    if(this.wasInline){
      this.wasInline=false;
      void this.ads?.setInlineBanner(undefined);
    }
    if(this.dialog.open)this.timer=window.setTimeout(()=>{this.timer=undefined;this.refreshInline();},400);
  };
  private refreshInline():void{
    if(this.inlineWork||document.hidden||!this.dialog.open||this.isBlocked()||!this.ads?.storeSupported()){
      this.inlineDebug.textContent='QA inline guard '+[!!this.inlineWork,document.hidden,this.dialog.open,this.isBlocked(),this.ads?.storeSupported()].join('/');
      return;
    }
    const slot=this.node('store-inline-ad'),r=slot.getBoundingClientRect(),frame=this.dialog.getBoundingClientRect();
    if(slot.hidden||r.top<Math.max(0,frame.top)||r.bottom>Math.min(innerHeight,frame.bottom)||r.left<0||r.right>innerWidth){
      this.inlineDebug.textContent='QA inline range '+[slot.hidden,r.top,r.bottom,frame.top,frame.bottom,r.left,r.right,innerWidth,innerHeight].join('/');
      return;
    }
    // The Android view sits above the WebView. Only admit a slot whose corners
    // and centre are hit-testable on this sheet, including over nested dialogs.
    const inset=12;
    const samplePoints: [number,number][]=[
      [r.left+inset,r.top+inset],[r.right-inset,r.top+inset],
      [r.left+inset,r.bottom-inset],[r.right-inset,r.bottom-inset],
      [r.left+r.width/2,r.top+r.height/2],
    ];
    if(r.width<100||r.height<100||samplePoints.some(([x,y])=>document.elementFromPoint(x,y)!==slot)){
      this.inlineDebug.textContent='QA inline hit '+samplePoints.map(([x,y])=>document.elementFromPoint(x,y)?.id||document.elementFromPoint(x,y)?.tagName).join('/');
      return;
    }
    this.inlineDebug.textContent='QA inline dispatch '+[r.left,r.top,r.width,r.height,innerWidth,innerHeight].join('/');
    const x=Math.ceil(r.left),y=Math.ceil(r.top);
    const bounds:InlineBannerBounds={x,y,width:Math.floor(r.right)-x,height:Math.floor(r.bottom)-y,viewportWidth:innerWidth,viewportHeight:innerHeight};
    this.lastInline=performance.now();this.wasInline=true;
    const work=this.ads.setInlineBanner(bounds);
    this.inlineWork=work;
    void work.finally(()=>{
      if(this.inlineWork===work)this.inlineWork=undefined;
      if(this.dialog.open&&this.wasInline&&!this.timer){
        this.timer=window.setTimeout(()=>{this.timer=undefined;this.refreshInline();},1200);
      }
    });
  }
  render():void{
    if(!this.dialog.open)return;
    const save=this.state(),ru=this.language()==='ru',tr=(a:string,b:string)=>ru?a:b;
    const set=(node:Element,value:string)=>{if(node.textContent!==value)node.textContent=value;};
    set(this.node('resources-close'),tr('Закрыть','Close'));
    set(this.node('resource-title'),tr('Ресурсы','Resources'));
    const balances=this.node('resource-balances');
    set(balances,tr(`Монеты: ${save.profile.coins} · Подсказки: ${save.profile.hintCredits}`,
      `Coins: ${save.profile.coins} · Hint credits: ${save.profile.hintCredits}`));
    if(this.coins!==undefined&&this.coins<save.profile.coins&&this.ads?.rewardStatus('store-coin')==='earned'&&
      !save.settings.reducedMotion&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
      this.balanceMotion?.cancel();
      this.balanceMotion=balances.animate([{scale:1},{scale:1.03},{scale:1}],{duration:220});
    }
    this.coins=save.profile.coins;
    const privacy=this.privacyNeeded(),privacyButton=this.node('resources-privacy');
    privacyButton.hidden=!privacy;
    set(privacyButton,tr('Реклама и данные','Ads and data'));
    const claimed=storeCoinClaimed(save,save.meta.effectiveDay);
    for(const kind of ['store-coin','store-hint'] as const){
      const button=this.node(kind) as HTMLButtonElement;
      set(button.querySelector('span')!,kind==='store-hint'?tr('+1 подсказка за видео','Watch for +1 hint credit'):
        claimed?tr('10 монет сегодня получены','Today’s 10 coins claimed'):tr('+10 монет за видео','Watch for +10 coins'));
      button.disabled=this.isBlocked()||!this.ads?.rewardAvailable(kind);
    }
    const statuses=['store-coin','store-hint'].map(kind=>this.ads?.rewardStatus(kind as StoreKind));
    const message=statuses.includes('pending')?tr('Проверяем результат видео.','Checking the video result.'):
      privacy?tr('Сохраните выбор в разделе «Реклама и данные», чтобы включить тестовые видео.','Save your Ads and data choices to enable demo videos.'):
      statuses.includes('cancelled')?tr('Видео закрыто без награды.','Video closed without a reward.'):
      statuses.includes('failed')?tr('Видео недоступно. Попробуйте позже.','Video is unavailable. Try again later.'):
      this.ads?.rewardAvailable('store-coin')||this.ads?.rewardAvailable('store-hint')?'':tr('Видео загружается или временно недоступно.','Video is loading or temporarily unavailable.');
    set(this.node('resource-status'),message);
    const slot=this.node('store-inline-ad'),hidden=!this.ads?.storeSupported()||privacy||innerHeight<480;
    if(slot.hidden!==hidden){slot.hidden=hidden;this.unstable();}
    if(!hidden&&performance.now()-this.lastInline>700&&!this.timer)this.refreshInline();
  }
}
