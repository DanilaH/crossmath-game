import './ui/playtest47.css';
import {product} from './product/releaseProfile';
import { androidAdsProvider } from './platform/androidAds';
import type { Language } from './ui/locale';
import Phaser from 'phaser';
import { getRenderPixelRatio } from '@danilah/mini-games-kit/core';
import { destroyRenderer } from '@danilah/mini-games-kit/phaser';
import { StartupTimeline } from '@danilah/mini-games-kit/startup';
import { createPlatform } from './app/platform';
import { createStorage } from './app/storage';
import { createSave } from './app/model';
import { SaveRepository } from './app/saveRepository';
import { GameSession } from './app/session';
import { androidAnalytics, type AnalyticsConfiguration } from './analytics/android';
import { createAnalyticsPreferences } from './analytics/preferences';
import { disabledMeasurements } from './analytics/events';
import { localizeDocument } from './ui/locale';
import { markAndroidStartup } from './platform/androidWindow';
import { GameUi } from './ui/gameUi';
import { showStartupRecovery } from './ui/startupRecovery';
import { WorkshopScene, PRESENTABLE } from './game/WorkshopScene';
import './style.css';
import './ui/theme.css';
import './ui/play.css';
import './ui/hub.css';
import './ui/home.css';
import './ui/menuScreens.css';
import './ui/rootNavigation.css';
import './ui/workshopReveal.css';
import './ui/league.css';
import './ui/starRace.css';
import './ui/metaPolish.css';
import './ui/ux32.css';
import './ui/playtest36.css';
import './ui/playtest37.css';
import './ui/playtest38.css';

const startup=new StartupTimeline<'hostReady'|'storageReady'|'firstFrame'|'ready'>(),cover=document.querySelector<HTMLElement>('#startup')!,root=document.querySelector<HTMLElement>('#game-root')!;
let language:Language='ru';
let alive=true,ui:GameUi|undefined,removeDebug=()=>{},dispose=()=>{},disposeAnalytics=()=>{};
let repository:SaveRepository|undefined;
try{
  markAndroidStartup('startup');
  const platform=createPlatform(()=>ui?.onBack()??true);dispose=()=>platform.destroy();startup.mark('hostReady');
  repository=new SaveRepository(createStorage(),()=>createSave(crypto.randomUUID(),new Date().toISOString(),Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC',crypto.randomUUID()));
  if(document.documentElement.dataset.host==='android'){
    try{localStorage.removeItem('crossmath.ads-setup-dismissed');}catch{/* Optional legacy notice cleanup. */}
  }
  const state=await repository.load();language=state.settings.language;startup.mark('storageReady');markAndroidStartup('storageReady');
  const session=new GameSession(state,repository,()=>crypto.randomUUID());
  await session.restore(product.fullGame,product.fullGame);
  let resolveFrame!:()=>void;const frame=new Promise<void>(resolve=>{resolveFrame=resolve;});
  const size=()=>{const r=root.getBoundingClientRect(),dpr=getRenderPixelRatio();return{cssWidth:Math.max(1,r.width),cssHeight:Math.max(1,r.height),dpr};};
  const initial=size();
  // WorkshopScene only clears a transparent layer. On Android keep that layer
  // off the WebGL compositor while the visible DOM and WebView remain accelerated.
  const renderer=document.documentElement.dataset.host==='android'?Phaser.CANVAS:Phaser.AUTO;
  markAndroidStartup(renderer===Phaser.CANVAS?'renderer.canvas':'renderer.auto');
  const game=new Phaser.Game({audio:{noAudio:true},type:renderer,parent:root,width:Math.round(initial.cssWidth*initial.dpr),height:Math.round(initial.cssHeight*initial.dpr),transparent:true,scale:{mode:Phaser.Scale.NONE},scene:[WorkshopScene],callbacks:{preBoot:g=>g.events.once(PRESENTABLE,resolveFrame),postBoot:g=>{const s=size();g.canvas.style.width=s.cssWidth+'px';g.canvas.style.height=s.cssHeight+'px';}}});
  let paintPending=false;
  const paint=()=>{if(!game.isBooted||paintPending||platform.activity.isBlocked())return;paintPending=true;game.events.once(Phaser.Core.Events.POST_RENDER,()=>{paintPending=false;game.loop.sleep();});(game.scene.scenes[0] as WorkshopScene|undefined)?.paint();game.loop.wake();};
  const resize=()=>{if(!game.isBooted)return;const s=size();game.canvas.style.width=s.cssWidth+'px';game.canvas.style.height=s.cssHeight+'px';const w=Math.round(s.cssWidth*s.dpr),h=Math.round(s.cssHeight*s.dpr);if(game.scale.width!==w||game.scale.height!==h)game.scale.resize(w,h);ui?.board.resize();paint();};
  ui=new GameUi(session,(reason,blocked)=>platform.activity.setBlocked(reason,blocked),paint,androidAdsProvider());
  const feedbackReasons=platform.activity.onBlockReasonsChange(reasons=>ui?.feedbackReasons(reasons));
  const blocked=platform.activity.onBlockedChange(value=>{game.sound.mute=value;game.input.enabled=!value;if(value&&game.isBooted)game.loop.sleep();else resize();ui?.activityChanged(value);});
  const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(resize);observer?.observe(root);window.addEventListener('resize',resize);
  await frame;startup.mark('firstFrame');markAndroidStartup('firstFrame');game.loop.sleep();cover.hidden=true;await new Promise<void>(resolve=>requestAnimationFrame(()=>resolve()));
  startup.mark('ready');document.documentElement.dataset.state='ready';platform.activity.setGameplayDesired(true);ui.setReady();markAndroidStartup('ready');
  let analytics=androidAnalytics(),activeGeneration:number|undefined;
  const applyAnalytics=(configuration:AnalyticsConfiguration|undefined)=>{
    if(!alive)return;
    if(!configuration||configuration.health!=='ready'||configuration.channel==='disabled'){
      activeGeneration=undefined;
      session.measurements=disabledMeasurements;
      return;
    }
    if(activeGeneration===configuration.generation)return;
    const next=analytics?.measurements(configuration);
    session.measurements=next??disabledMeasurements;
    activeGeneration=next?configuration.generation:undefined;
    if(next)ui?.analyticsReady();
  };
  if(product.storeRelease){
    const template=document.querySelector<HTMLTemplateElement>('#store-privacy-template')!;
    template.replaceWith(template.content.cloneNode(true));
    const checkbox=document.querySelector<HTMLInputElement>('#analytics-allowed')!;
    const retry=document.querySelector<HTMLButtonElement>('#analytics-retry')!;
    const statuses=Array.from(document.querySelectorAll<HTMLElement>('[data-analytics-status]'));
    localizeDocument(session.state.settings.language);
    const prefs=createAnalyticsPreferences(
      ()=>analytics??=androidAnalytics(),
      ({busy,configuration,error})=>{
        // Never guess consent if the native preference could not be read.
        checkbox.checked=configuration?.allowed===true;
        checkbox.disabled=busy||configuration?.allowed==null;
        retry.disabled=busy;
        const health=busy?'checking':error??configuration?.health??'request_failed';
        const status=['off','ready','checking','preference_failed','preference_unavailable','bridge_unavailable','request_failed','unconfigured','sdk_unavailable','unavailable'].includes(health)?health:'unavailable';
        for(const node of statuses)node.hidden=node.dataset.analyticsStatus!==status;
        retry.hidden=status==='off'||status==='ready'||status==='checking';
      },
      applyAnalytics,
    );
    checkbox.addEventListener('change',()=>{void prefs.choose(checkbox.checked);});
    retry.addEventListener('click',()=>{void prefs.retry();});
    const visibility=()=>{if(document.visibilityState==='visible')void prefs.refresh();};
    document.addEventListener('visibilitychange',visibility);
    disposeAnalytics=()=>{document.removeEventListener('visibilitychange',visibility);prefs.dispose();};
    void prefs.refresh();
  }else if(analytics){
    void analytics.configuration().then(applyAnalytics).catch(()=>{/* Optional test telemetry never delays play. */});
    disposeAnalytics=()=>analytics?.stop();
  }
  if(repository.recoveredBackup)ui.showRecoveryNotice();
  if(import.meta.env.DEV){const{installDebug}=await import('./app/debug');if(alive)removeDebug=installDebug(()=>startup.snapshot({toReady:['start','ready'],toFrame:['start','firstFrame']}));}
  const destroy=(event:PageTransitionEvent)=>{if(event.persisted)return;disposeAnalytics();alive=false;window.removeEventListener('pagehide',destroy);window.removeEventListener('resize',resize);observer?.disconnect();blocked();feedbackReasons();removeDebug();ui?.dispose();platform.destroy();destroyRenderer(game);};window.addEventListener('pagehide',destroy);
}catch(error){
  markAndroidStartup('recovery');
  dispose();showStartupRecovery(cover,language,error,repository);
}
