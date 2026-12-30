import { Capacitor, registerPlugin } from '@capacitor/core';
import type { PluginListenerHandle } from '@capacitor/core';
import type { AdAvailability, AdsProvider, FullscreenContext, FullscreenResult, FullscreenEvidence, RewardReconciliation, AdDiagnostic, InlineBannerBounds, RewardPreparationTrace } from './ads';
import type { RewardEvent, RewardRequest } from './adState';

interface Presentation { presentationId:string; startBefore:number; rewardFocusToken?:string }
interface Terminal { result:FullscreenResult; evidence?:FullscreenEvidence }
export interface NativeAds {
  availability(): Promise<AdAvailability>;
  pendingRewards(): Promise<{receipts:RewardEvent[]}>;
  acknowledge(receipt:{id:string;outcome?:RewardEvent['outcome']}): Promise<void>;
  showRewarded(request:RewardRequest & Presentation): Promise<Terminal>;
  showInterstitial(context:Presentation): Promise<Terminal>;
  cancelUnopened(context:{presentationId:string}):Promise<{state:'closed'|'opened'}>;
  reconcileReward(request:RewardRequest):Promise<RewardReconciliation>;
  setInlineBanner?(options:{visible:boolean}&Partial<InlineBannerBounds>):Promise<void>;
  setBanner(options:{visible:boolean}): Promise<void>;
  addListener(event:'adDiagnostic',listener:(event:AdDiagnostic)=>void): Promise<PluginListenerHandle>;
  addListener(event:'availabilityChanged',listener:(status:AdAvailability)=>void): Promise<PluginListenerHandle>;
  addListener(event:'fullscreenClosed',listener:(event:Terminal&{presentationId:string})=>void): Promise<PluginListenerHandle>;
  addListener(event:'fullscreenOpened',listener:(event:{presentationId:string})=>void): Promise<PluginListenerHandle>;
  addListener(event:'rewardSettled',listener:(receipt:RewardEvent)=>void): Promise<PluginListenerHandle>;
}

export function androidAdsProvider():AdsProvider|undefined {
  if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('CrossmathAds'))return undefined;
  return createAndroidAdsProvider(registerPlugin<NativeAds>('CrossmathAds'));
}

/** Exported adapter seam is exercised against the same native request-ID contract in CI. */
export function createAndroidAdsProvider(bridge:NativeAds):AdsProvider {
  const retirements=new Map<string,()=>void>();
  const presentations=new Map<string,()=>void>();
  const reconcile=async(request:RewardRequest):Promise<RewardReconciliation>=>{
    const result=await bridge.reconcileReward(request);
    if(result.state==='closed')retirements.get(request.id)?.();
    return result;
  };
  const show=async(context:FullscreenContext,showNative:(presentation:Presentation)=>Promise<Terminal>,request?:RewardRequest):Promise<FullscreenResult>=>{
    const {presentationId,startBefore}=context;
    const handles:PluginListenerHandle[]=[];
    let closed:(result:FullscreenResult)=>void=()=>{};
    const dismissal=new Promise<FullscreenResult>(resolve=>{closed=resolve;});
    let dispatched=false,retired=false,admitted=false;
    let first:FullscreenResult|undefined;
    const valid=(value:any):value is Terminal=>value&&['shown','unavailable','failed','cancelled'].includes(value.result)&&
      (value.evidence===undefined||value.evidence==='sdk-failed-before-shown'&&value.result==='failed'||
       ['sdk-dismissed','sdk-failed-after-shown'].includes(value.evidence)&&value.result==='shown');
    const finish=(value:Terminal):FullscreenResult=>{
      if(first)return first;
      first=value.result;
      if(value.evidence)context.terminal?.(value.evidence);
      closed(first);return first;
    };
    let retire=()=>{};
    const fenced=new Promise<FullscreenResult>(resolve=>{retire=()=>{retired=true;resolve('cancelled');};});
    if(request)retirements.set(request.id,retire);
    presentations.set(presentationId,retire);
    const listen=async(event:'fullscreenClosed'|'fullscreenOpened',callback:(event:any)=>void)=>{
      const handle=await bridge.addListener(event as 'fullscreenOpened',callback);
      if(retired)void handle.remove().catch(()=>undefined);else handles.push(handle);
    };
    const observe=(stage:RewardPreparationTrace)=>{try{context.preparationTrace?.(stage);}catch{/* QA observation never owns admission. */}};
    const run=async():Promise<FullscreenResult>=>{try{
      await listen('fullscreenClosed',event=>{if(!retired&&dispatched&&event?.presentationId===presentationId&&valid(event))finish(event);});
      observe('closed-listener-ready');
      if(retired||context.cancelled?.()){observe('dispatch-cancelled');return 'cancelled';}
      await listen('fullscreenOpened',event=>{if(!retired&&!first&&dispatched&&event?.presentationId===presentationId){admitted=true;context.opened();}});
      observe('opened-listener-ready');
      if(retired||context.cancelled?.()){observe('dispatch-cancelled');return 'cancelled';}
      if(Date.now()>=startBefore){observe('dispatch-expired');return 'unavailable';}
      observe('native-dispatch');
      dispatched=true;
      const result=await showNative({presentationId,startBefore,...(request&&context.rewardFocusToken?{rewardFocusToken:context.rewardFocusToken}:{})});
      // A generic failed/malformed RPC is not SDK terminal evidence after admission.
      // Legacy successful shown replies and confirmed exact close events still decode.
      if(!retired&&admitted&&(!valid(result)||result.result!=='shown'&&!result.evidence))return await dismissal;
      return retired?'cancelled':finish(valid(result)?result:{result:'failed'});
    }catch(error){
      if(!dispatched)observe('adapter-error');
      // A rejected bridge reply is not proof that the SDK did not open.
      try{if(request){
        const status=await reconcile(request);
        if(status.state==='opened'){admitted=true;context.opened();return await dismissal;}
        if(status.state==='unknown'&&dispatched)return await dismissal;
      }else{
        const status=await bridge.cancelUnopened({presentationId});
        if(status.state==='opened'){admitted=true;context.opened();return await dismissal;}
      }
      }catch(recoveryError){if(dispatched)return await dismissal;throw recoveryError;}
      return 'failed';
    }};
    try{return await Promise.race([run(),dismissal,fenced]);}
    finally{retired=true;if(request&&retirements.get(request.id)===retire)retirements.delete(request.id);if(presentations.get(presentationId)===retire)presentations.delete(presentationId);for(const handle of handles)void handle.remove().catch(()=>undefined);}
  };
  return {
    availability:()=>bridge.availability(),
    watchDiagnostics:async listener=>{const handle=await bridge.addListener('adDiagnostic',event=>{
      if(event&&['rewarded','interstitial','banner'].includes(event.format)&&['load_result','shown','impression','reward_callback'].includes(event.phase)&&['loaded','failed','timeout','earned','none'].includes(event.outcome)&&typeof event.operation==='string'&&event.operation.length>0&&event.operation.length<=160)listener({format:event.format,phase:event.phase,operation:event.operation,outcome:event.outcome});
    });return ()=>handle.remove();},
    reconcileReward:reconcile,
    pendingRewards:async()=> (await bridge.pendingRewards()).receipts,
    acknowledge:(id,outcome)=>bridge.acknowledge({id,...(outcome?{outcome}:{})}),
    watchAvailability:async listener=>{const handle=await bridge.addListener('availabilityChanged',listener);return ()=>handle.remove();},
    watchRewards:async listener=>{const handle=await bridge.addListener('rewardSettled',listener);return ()=>handle.remove();},
    showRewarded:(request,context)=>show(context,presentation=>bridge.showRewarded({...request,...presentation}),request),
    showInterstitial:context=>show(context,presentation=>bridge.showInterstitial(presentation)),
    cancelUnopened:async presentationId=>{
      const {state}=await bridge.cancelUnopened({presentationId});
      if(state!=='closed'&&state!=='opened')throw Error('Invalid native presentation state');
      if(state==='closed')presentations.get(presentationId)?.();
      return state;
    },
    setBanner:visible=>bridge.setBanner({visible}),
    setInlineBanner:async bounds=>{await bridge.setInlineBanner?.({visible:!!bounds,...bounds});},
  };
}
