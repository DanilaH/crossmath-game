import {beforeEach,expect,it,vi} from 'vitest';
const state=vi.hoisted(()=>({platform:'android',available:true,bridge:{} as Record<string,unknown>}));
vi.mock('@capacitor/core',()=>({Capacitor:{getPlatform:()=>state.platform,isPluginAvailable:(name:string)=>name==='CrossmathAds'&&state.available},registerPlugin:()=>state.bridge}));
import {androidAdsProvider} from '../src/platform/androidAds';
const until=()=>Date.now()+1500;
beforeEach(()=>{state.platform='android';state.available=true;state.bridge={};});
it('is optional outside Android and with no registered bridge',()=>{
 state.platform='web';expect(androidAdsProvider()).toBeUndefined();state.platform='android';state.available=false;expect(androidAdsProvider()).toBeUndefined();
});
it('passes exact outcome acknowledgement to protect a later earned receipt',async()=>{
 const acknowledge=vi.fn(async()=>{});state.bridge.acknowledge=acknowledge;
 await androidAdsProvider()!.acknowledge('r','cancelled');expect(acknowledge).toHaveBeenCalledWith({id:'r',outcome:'cancelled'});
});
it('does not hold fullscreen return for a hung listener removal and correlates opened by presentation',async()=>{
 const remove=vi.fn(()=>new Promise<void>(()=>{})),opened=vi.fn();let listener!:(e:{presentationId:string})=>void;
 state.bridge.addListener=vi.fn(async(_,callback)=>{listener=callback;return {remove};});
 state.bridge.showRewarded=vi.fn(async()=>{listener({presentationId:'stale'});expect(opened).not.toHaveBeenCalled();listener({presentationId:'p'});return {result:'shown'};});
 expect(await androidAdsProvider()!.showRewarded({id:'r',profileId:'owner',kind:'hint'},{presentationId:'p',startBefore:until(),opened})).toBe('shown');
 expect(opened).toHaveBeenCalledOnce();expect(remove).toHaveBeenCalledTimes(2);
});
it('forbids late automatic show when listener registration outlasts the pre-show deadline',async()=>{
 const remove=vi.fn(async()=>{}),show=vi.fn(async()=>({result:'shown'}));
 state.bridge.addListener=vi.fn(async()=>({remove}));state.bridge.showInterstitial=show;
 expect(await androidAdsProvider()!.showInterstitial({presentationId:'p',startBefore:Date.now()-1,opened:()=>{}})).toBe('unavailable');expect(show).not.toHaveBeenCalled();expect(remove).toHaveBeenCalledTimes(2);
});
it('cleans up after native failure and rejects non-protocol terminal values',async()=>{
 const remove=vi.fn(async()=>{});state.bridge.addListener=async()=>({remove});state.bridge.showInterstitial=async()=>({result:'loaded'});
 expect(await androidAdsProvider()!.showInterstitial({presentationId:'p',startBefore:until(),opened:()=>{}})).toBe('failed');
 state.bridge.showInterstitial=async()=>{throw Error('Missing SDK');};
 state.bridge.cancelUnopened=async()=>({state:'closed'});
 expect(await androidAdsProvider()!.showInterstitial({presentationId:'p2',startBefore:until(),opened:()=>{}})).toBe('failed');expect(remove).toHaveBeenCalledTimes(4);
});
it('projects recovered native receipts without inventing earned from show result',async()=>{
 const receipt={id:'r',profileId:'p',outcome:'earned'};state.bridge.pendingRewards=async()=>({receipts:[receipt]});
 expect(await androidAdsProvider()!.pendingRewards()).toEqual([receipt]);
});
it('asks native for the matching presentation lease before accepting pre-show cancellation',async()=>{
 const cancelUnopened=vi.fn(async()=>({state:'opened'}));state.bridge.cancelUnopened=cancelUnopened;
 expect(await androidAdsProvider()!.cancelUnopened!('presentation')).toBe('opened');expect(cancelUnopened).toHaveBeenCalledWith({presentationId:'presentation'});
});

it('sticky cancellation while listener registration is pending never dispatches a late rewarded show',async()=>{
 let finish!:()=>void,cancelled=false;const remove=vi.fn(async()=>{}),show=vi.fn(async()=>({result:'shown'}));
 const gate=new Promise<void>(resolve=>{finish=resolve;});
 state.bridge.addListener=vi.fn(async()=>{await gate;return {remove};});
 state.bridge.showRewarded=show;
 const pending=androidAdsProvider()!.showRewarded({id:'r',profileId:'p',kind:'hint'},{presentationId:'p',startBefore:Date.now()+3000,opened:()=>{},cancelled:()=>cancelled});
 cancelled=true;finish();
 expect(await pending).toBe('cancelled');expect(show).not.toHaveBeenCalled();expect(remove).toHaveBeenCalledOnce();
});

it('passes original opaque native focus token only for a rewarded presentation',async()=>{
 const remove=vi.fn(async()=>{});state.bridge.addListener=vi.fn(async()=>({remove}));
 const reward=vi.fn(async()=>({result:'unavailable'})),interstitial=vi.fn(async()=>({result:'unavailable'}));
 state.bridge.showRewarded=reward;state.bridge.showInterstitial=interstitial;
 const provider=androidAdsProvider()!,startBefore=Date.now()+3000,opened=()=>{};
 await provider.showRewarded({id:'r',profileId:'p',kind:'hint'},{presentationId:'r0',startBefore,opened,rewardFocusToken:'fixture:0'});
 await provider.showInterstitial({presentationId:'i0',startBefore,opened,rewardFocusToken:'fixture:0'});
 expect(reward).toHaveBeenCalledWith({id:'r',profileId:'p',kind:'hint',presentationId:'r0',startBefore,rewardFocusToken:'fixture:0'});
 expect(interstitial).toHaveBeenCalledWith({presentationId:'i0',startBefore});
});

it.each([[1499,1499,true],[1500,1500,false]] as const)('both listener registrations share the once-issued native cap (%i + %i ms)',async(first,second,expected)=>{
 const remove=vi.fn(async()=>{}),show=vi.fn(async()=>({result:'shown'})),phases:string[]=[];
 let count=0;
 state.bridge.addListener=vi.fn(async()=>{await new Promise<void>(resolve=>setTimeout(resolve,++count===1?first:second));return {remove};});
 state.bridge.showRewarded=show;
 vi.useFakeTimers();try{
  const pending=androidAdsProvider()!.showRewarded({id:'r',profileId:'p',kind:'hint'},{presentationId:'p',startBefore:Date.now()+3000,opened:()=>{},preparationTrace:stage=>phases.push(stage)});
  await vi.advanceTimersByTimeAsync(first+second+10);
  expect(await pending).toBe(expected?'shown':'unavailable');
  expect(show).toHaveBeenCalledTimes(expected?1:0);
  expect(phases).toEqual(['closed-listener-ready','opened-listener-ready',expected?'native-dispatch':'dispatch-expired']);
  expect(remove).toHaveBeenCalledTimes(2);
 }finally{vi.useRealTimers();}
});
