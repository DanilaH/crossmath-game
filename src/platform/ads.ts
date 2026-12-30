import {product} from '../product/releaseProfile';
import { DurableReceiptQueue } from '@danilah/mini-games-kit/platform';
import type { InterstitialRequestOutcome } from '@danilah/mini-games-kit/platform';
import type { GameSession } from '../app/session';
import { canRequestReward, canShowInterstitial } from './adState';
import type { RewardEvent, RewardKind, RewardRequest } from './adState';

export interface AdDiagnostic {format:'rewarded'|'interstitial'|'banner';phase:'load_result'|'shown'|'impression'|'reward_callback';operation:string;outcome:'loaded'|'failed'|'timeout'|'earned'|'none'}
export interface AdAvailability { rewarded: boolean; interstitial: boolean; banner: boolean; rewardKinds?:RewardKind[]; protocolVersion?:number; rewardFocusGuard?:boolean; rewardFocusToken?:string }
export interface AdTrace { phase:'intent'|'eligibility'|'reserved'|'provider-call'|'opened'|'terminal'|'receipt'|'committed'|'acknowledged'|'error'|'preparation'; format:'rewarded'|'interstitial'|'banner'; outcome?:string }
export type RewardPreparationTrace='web-empty'|'web-cancelled'|'web-expired'|'native-window'|'closed-listener-ready'|'opened-listener-ready'|'dispatch-cancelled'|'dispatch-expired'|'native-dispatch'|'adapter-error';
export type FullscreenResult = InterstitialRequestOutcome;
// Protocol4 evidence is scoped to one exact native presentation, independent of admission.
export type FullscreenEvidence = 'sdk-failed-before-shown'|'sdk-dismissed'|'sdk-failed-after-shown';
export interface RewardReconciliation { state:'closed'|'opened'|'unknown'; receipt?:RewardEvent }
type Unsubscribe = () => void | Promise<void>;
export interface FullscreenContext {
  presentationId:string;
  startBefore:number;
  opened():void;
  terminal?(evidence:FullscreenEvidence):void;
  cancelled?():boolean;
  rewardFocusToken?:string;
  preparationTrace?(stage:RewardPreparationTrace):void;
}
interface RewardPreparation { intentBefore:number; cancelled:boolean; opened:boolean; interrupt?:()=>void; rewardFocusToken?:string }
const REWARDED_INTENT_MS=6000, REWARDED_NATIVE_MS=3000;

export interface InlineBannerBounds {x:number;y:number;width:number;height:number;viewportWidth:number;viewportHeight:number}
export interface AdsProvider {
  setInlineBanner?(bounds:InlineBannerBounds|undefined):Promise<void>;
  watchDiagnostics?(listener:(event:AdDiagnostic)=>void):Promise<Unsubscribe>;
  availability(): Promise<AdAvailability>;
  watchAvailability(listener: (state:AdAvailability) => void): Promise<Unsubscribe>;
  watchRewards(listener: (event:RewardEvent) => void): Promise<Unsubscribe>;
  pendingRewards(): Promise<RewardEvent[]>;
  acknowledge(id:string,outcome?:RewardEvent['outcome']): Promise<void>;
  // Resolves on dismissal or pre-show refusal. Earned receipts travel independently.
  showRewarded(request:RewardRequest,context:FullscreenContext): Promise<FullscreenResult>;
  showInterstitial(context:FullscreenContext): Promise<FullscreenResult>;
  // Protocol3 durably fences a never-dispatched request; unknown shown requests never expire.
  reconcileReward?(request:RewardRequest):Promise<RewardReconciliation>;
  // Protocol2 cancels an unopened native lease atomically or confirms it is already opened.
  cancelUnopened?(presentationId:string):Promise<'closed'|'opened'>;
  // Resolves when the provider handles this idempotent intent. It owns native visibility and reservation.
  // Acknowledging the command does not establish a rendered creative or an impression.
  setBanner(visible:boolean): Promise<void>;
}

const unavailable:AdAvailability = {rewarded:false,interstitial:false,banner:false};

export class AdsController {
  private diagnosticEpoch:string|undefined;
  private diagnosticOperation=0;
  private diagnosticKey='';
  private availability = unavailable;
  private disposed = false;
  private started = false;
  private fullscreen = false;
  private fullscreenWork:Promise<FullscreenResult>|undefined;
  private presentationCount=0;
  private admission=false;
  private activeReward:string|undefined;
  private rewardPreparation:RewardPreparation|undefined;
  private readonly reconciliations=new Map<string,Promise<RewardReconciliation>>();
  private statusRefresh:Promise<void>|undefined;
  private pendingRefresh:Promise<void>|undefined;
  private statusVersion = 0;
  private bannerDesired = false;
  private bannerRequested=false;
  // A new provider starts hidden. A failed command leaves its state unconfirmed.
  private bannerConfirmed: boolean|undefined = false;
  private bannerInFlight = false;
  private finalBannerHidePending = false;
  private readonly removers:Unsubscribe[] = [];
  private readonly delivery:DurableReceiptQueue<{id:string;event:RewardEvent}>;
  private readonly acknowledgements=new Map<string,Promise<void>>();
  private readonly receiving = new Map<string,Promise<unknown>>();
  private readonly recentRewards=new Map<RewardKind,string>();

  constructor(
    private readonly session:GameSession,
    private readonly provider:AdsProvider,
    private readonly block:(blocked:boolean)=>void,
    private readonly changed:(scope?:'availability'|'geometry')=>void,
    private readonly trace:(event:AdTrace)=>void=()=>{},
  ) {
    this.delivery=new DurableReceiptQueue({
      commit:async ({event:receipt})=>{
        const write=this.session.acceptReward(receipt,()=>!this.disposed);
        if(!this.disposed)this.changed();
        try{
          const result=await write,entry=this.session.state.ads.requests[receipt.id];
          if(result==='applied'&&entry)this.recentRewards.set(entry.request.kind,receipt.id);
          this.report('committed','rewarded',receipt.outcome);return result;
        }
        finally{if(!this.disposed)this.changed();}
      },
      acknowledge:key=>{const [id,outcome]=JSON.parse(key) as [string,RewardEvent['outcome']];return this.acknowledge(id,outcome);},
    });
  }

  private report(phase:AdTrace['phase'],format:AdTrace['format'],outcome?:string,key=this.diagnosticKey):void {
    // Diagnostics are optional and carry no profile/request/configuration identifiers.
    try{this.trace({phase,format,...(outcome?{outcome}:{})});}catch{ /* not gameplay authority */ }
    const m=this.session.measurements;if(!m.enabled||format==='banner')return;
    try{
      if(phase==='intent'){this.diagnosticKey=`${this.diagnosticEpoch}:${++this.diagnosticOperation}`;m.ad(this.session.state,'ad_intent',this.diagnosticKey,{format});}
      else if(phase==='eligibility')m.ad(this.session.state,'ad_eligibility',key,{format,eligible:outcome==='eligible',reason:outcome??'unknown'});
      else if(phase==='opened')m.ad(this.session.state,'ad_admitted',key,{format});
      else if(phase==='error'&&(outcome==='native-admission-unknown'||outcome==='native-presentation-unknown'))m.ad(this.session.state,'ad_terminal',key+':unknown',{format,outcome:'unknown',evidence:'none'});
      else if(phase==='terminal'){
        const evidence=outcome==='sdk-dismissed'||outcome==='sdk-failed-before-shown'||outcome==='sdk-failed-after-shown'?outcome:'legacy';
        const terminal=outcome==='sdk-failed-before-shown'?'failed':outcome==='sdk-dismissed'||outcome==='sdk-failed-after-shown'?'shown':outcome==='shown'||outcome==='failed'||outcome==='unavailable'||outcome==='cancelled'?outcome:'unknown';
        m.ad(this.session.state,'ad_terminal',key,{format,outcome:terminal,evidence});m.terminalForInput(key,format);
      }
    }catch{/* diagnostics never own show/receipts */}
  }

  private acknowledge(id:string,outcome:RewardEvent['outcome']):Promise<void> {
    if(this.disposed)return Promise.reject(Error('Ad adapter disposed'));
    const key=JSON.stringify([id,outcome]);
    let work=this.acknowledgements.get(key);
    if(!work){
      work=Promise.resolve().then(()=>this.provider.acknowledge(id,outcome)).then(()=>this.report('acknowledged','rewarded',outcome)).finally(()=>this.acknowledgements.delete(key));
      this.acknowledgements.set(key,work);
    }
    const pending=work;
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Ad acknowledgement timed out')),1500);
      void pending.then(resolve,reject).finally(()=>clearTimeout(timer));
    });
  }

  start():void {
    if(this.started||this.disposed)return;
    this.started=true;
    this.watchMeasurements();
    this.subscribe(Promise.resolve().then(()=>this.provider.watchAvailability(status=>{
      if(this.disposed)return;
      this.statusVersion++;
      this.acceptAvailability(status);
    })));
    this.subscribe(Promise.resolve().then(()=>this.provider.watchRewards(event=>this.receive(event))));
    this.refresh();
  }

  watchMeasurements():void {
    if(!this.disposed&&this.started&&this.session.measurements.enabled&&!this.diagnosticEpoch){
      this.diagnosticEpoch=crypto.randomUUID();
      if(this.provider.watchDiagnostics)this.subscribe(Promise.resolve().then(()=>this.provider.watchDiagnostics!(event=>{
        if(this.disposed)return;const m=this.session.measurements,key=`${this.diagnosticEpoch}:${event.operation}:${event.phase}`,format=event.format;
        if(event.phase==='load_result'&&(event.outcome==='loaded'||event.outcome==='failed'||event.outcome==='timeout'))m.ad(this.session.state,'ad_load_result',key,{format,outcome:event.outcome});
        else if(event.phase==='shown')m.ad(this.session.state,'ad_shown',key,{format});
        else if(event.phase==='impression')m.ad(this.session.state,'ad_impression',key,{format});
        else if(event.phase==='reward_callback')m.ad(this.session.state,'ad_reward_callback',key,{outcome:'earned',evidence:'sdk'});
      })));
    }
  }

  private subscribe(subscription:Promise<Unsubscribe>):void {
    void subscription.then(remove=>{
      if(this.disposed)return remove();
      this.removers.push(remove);
    }).catch(()=>undefined);
  }

  // A hung bridge query stays single-flight. Receipts arriving later still count.
  refresh():void {
    if(this.disposed)return;
    void this.flushBanner();
    if(!this.statusRefresh){
      const version=this.statusVersion;
      this.statusRefresh=Promise.resolve().then(()=>this.provider.availability()).then(status=>{
        if(this.disposed||version!==this.statusVersion)return;
        this.acceptAvailability(status);
      }).catch(()=>undefined).finally(()=>{this.statusRefresh=undefined;});
    }
    if(!this.pendingRefresh){
      this.pendingRefresh=Promise.resolve().then(()=>this.provider.pendingRewards()).then(events=>{
        if(!this.disposed){for(const event of events)this.receive(event);this.recoverAdmissions();}
      }).catch(()=>undefined).finally(()=>{this.pendingRefresh=undefined;});
    }
  }

  private acceptAvailability(status:AdAvailability):void {
    const previous=this.availability;
    this.availability=status;
    // Native's ephemeral owner/focus generation is captured at the tap, never
    // refreshed for an old intent. A later availability cannot renew that authority.
    const preparation=this.rewardPreparation;
    if(preparation&&(preparation.rewardFocusToken||status.rewardFocusGuard===true)&&
      (!preparation.rewardFocusToken||status.rewardFocusGuard!==true||status.rewardFocusToken!==preparation.rewardFocusToken))this.cancelPreparingReward();
    this.recoverAdmissions();
    const kinds=(value:AdAvailability)=>value.rewardKinds?.slice().sort().join(',');
    if(previous.rewarded!==status.rewarded||previous.interstitial!==status.interstitial
      ||previous.banner!==status.banner||kinds(previous)!==kinds(status)
      ||previous.rewardFocusGuard!==status.rewardFocusGuard||previous.rewardFocusToken!==status.rewardFocusToken)this.changed('availability');
  }

  private reconcile(request:RewardRequest):Promise<RewardReconciliation> {
    let work=this.reconciliations.get(request.id);
    if(!work){
      work=Promise.resolve().then(()=>this.provider.reconcileReward!(request)).then(result=>{
        if(!['closed','opened','unknown'].includes(result.state))throw Error('Invalid admission state');
        if(result.receipt)this.receive(result.receipt);
        return result;
      }).finally(()=>this.reconciliations.delete(request.id));
      this.reconciliations.set(request.id,work);
    }
    return work;
  }

  private recoverAdmissions():void {
    if(this.disposed||this.admission||!this.provider.reconcileReward||(this.availability.protocolVersion??0)<3)return;
    for(const {request,settlement} of Object.values(this.session.state.ads.requests)){
      if(settlement===undefined&&request.id!==this.activeReward)void this.reconcile(request).catch(()=>this.report('error','rewarded','admission-recovery'));
    }
  }

  private receive(event:RewardEvent):void {
    if(this.disposed||!event?.id||!['earned','cancelled','failed'].includes(event.outcome))return;
    const key=JSON.stringify([event.id,event.outcome]);
    if(this.receiving.has(key))return;
    this.report('receipt','rewarded',event.outcome);
    this.session.measurements.ad(this.session.state,'ad_reward_callback',`${event.id}:${event.outcome}:receipt`,{outcome:event.outcome,evidence:'durable-receipt'});
    const delivery=this.delivery.deliver({id:key,event});
    this.receiving.set(key,delivery);
    void delivery.catch(()=>this.report('error','rewarded','receipt-handoff')).finally(()=>{
      this.receiving.delete(key);
      if(!this.disposed)this.changed();
    });
    this.changed();
  }

  rewardAvailable(kind:RewardKind):boolean {
    return this.rewardReason(kind)==='eligible';
  }

  rewardStatus(kind:RewardKind):RewardEvent['outcome']|'pending'|'expired'|undefined {
    const id=this.recentRewards.get(kind),entry=id?this.session.state.ads.requests[id]:undefined;
    return entry?entry.settlement??'pending':Object.values(this.session.state.ads.requests).some(r=>r.settlement===undefined)?'pending':undefined;
  }

  supportsReward(kind:RewardKind):boolean {return !!this.availability.rewardKinds?.includes(kind);}

  storeSupported():boolean {return this.supportsReward('store-coin');}
  async setInlineBanner(bounds:InlineBannerBounds|undefined):Promise<void> {
    if(this.disposed||bounds&&(this.fullscreen||this.admission))return;
    try{await this.provider.setInlineBanner?.(bounds);}catch{/* optional native slot */}
  }

  dismissRewardStatus(kind:RewardKind):void {
    if(this.rewardStatus(kind)!=='pending')this.recentRewards.delete(kind);
  }

  private rewardReason(kind:RewardKind):string {
    if(this.disposed)return 'disposed';
    if(this.admission||this.fullscreen||this.fullscreenWork)return 'fullscreen-in-flight';
    if(!this.availability.rewarded)return 'provider-unavailable';
    if(this.availability.rewardFocusGuard===true&&(
      typeof this.availability.rewardFocusToken!=='string'||!this.availability.rewardFocusToken||this.availability.rewardFocusToken.length>96||
      !this.provider.reconcileReward||(this.availability.protocolVersion??0)<3))return 'provider-unavailable';
    if(kind!=='hint'&&kind!=='continue'&&((this.availability.protocolVersion??0)<(kind==='win-bonus'?2:4)||!this.availability.rewardKinds?.includes(kind)))return 'unsupported-placement';
    if(Object.values(this.session.state.ads.requests).some(entry=>entry.settlement===undefined))return 'pending-receipt';
    return canRequestReward(this.session.state,kind)?'eligible':'ineligible-target';
  }

  // Back/visibility may retire intent, but only native authority can close an admitted SDK.
  cancelPreparingReward():boolean {
    const preparation=this.rewardPreparation;
    if(!preparation)return false;
    if(!preparation.opened&&!preparation.cancelled){
      preparation.cancelled=true;
      preparation.interrupt?.();
    }
    return true;
  }

  async reward(kind:RewardKind,elapsed:number):Promise<{committed:boolean}> {
    this.report('intent','rewarded',kind);
    const reason=this.rewardReason(kind);this.report('eligibility','rewarded',reason);
    if(reason!=='eligible')return {committed:false};
    // Protocol3+ can durably fence a request that never reached native show.
    // One total input authority covers BOTH durable writes; the native phase
    // gets its own bounded window only after the original web reservation is saved.
    const rewardFocusToken=this.availability.rewardFocusGuard===true?this.availability.rewardFocusToken:undefined;
    const preparation=this.provider.reconcileReward&&(this.availability.protocolVersion??0)>=3?
      {intentBefore:Date.now()+REWARDED_INTENT_MS,cancelled:false,opened:false,...(rewardFocusToken?{rewardFocusToken}:{})}:undefined;
    this.rewardPreparation=preparation;
    this.admission=true;
    try{
      const request=await this.session.beginReward(kind,elapsed);
      if(!request||this.disposed){if(preparation)this.report('preparation','rewarded','web-empty');return {committed:!!request};}
      this.activeReward=request.id;
      this.recentRewards.set(kind,request.id);
      this.report('reserved','rewarded',kind);
      if(preparation?.rewardFocusToken&&(this.availability.rewardFocusGuard!==true||
        this.availability.rewardFocusToken!==preparation.rewardFocusToken))preparation.cancelled=true;
      if(preparation&&(preparation.cancelled||Date.now()>=preparation.intentBefore)){
        this.report('preparation','rewarded',preparation.cancelled?'web-cancelled':'web-expired');
        // No show was dispatched. Keep native receipt authority, even if the fence
        // is temporarily unavailable; recoverAdmissions may retry that proof.
        void this.reconcile(request).catch(()=>this.report('error','rewarded','admission-recovery'));
        return {committed:true};
      }
      await this.show(context=>this.provider.showRewarded(request,context),undefined,'rewarded',request,preparation);
      return {committed:true};
    }finally{
      if(this.rewardPreparation===preparation)this.rewardPreparation=undefined;
      this.admission=false;this.activeReward=undefined;this.refresh();
    }
  }

  async beforeNext():Promise<void> {
    this.report('intent','interstitial');
    const resultId=this.session.state.result?.id;
    const reason=this.disposed?'disposed':this.fullscreenWork?'fullscreen-in-flight':!resultId?'no-result':!this.availability.interstitial?'provider-unavailable':!canShowInterstitial(this.session.state)?'gate-or-result-protected':'eligible';
    this.report('eligibility','interstitial',reason);
    if(reason!=='eligible'||!resultId)return;
    try{
      if(!await this.session.beginInterstitial(resultId,()=>!this.disposed)||this.disposed)return;
      this.report('reserved','interstitial');
    }catch{
      // Optional advertising cannot prevent continuation. Show only after saving the reservation.
      return;
    }
    const settle=async (outcome:FullscreenResult)=>{
      // A late provider response can still settle the persisted request after the UI timeout.
      await this.session.recordInterstitial(resultId,outcome,()=>!this.disposed).catch(()=>undefined);
    };
    if(this.session.state.result?.id!==resultId||this.session.state.meta.screen!=='play'){
      await settle('cancelled');
      return;
    }
    await this.show(context=>this.provider.showInterstitial(context),settle,'interstitial');
  }

  private async show(
    operation:(context:FullscreenContext)=>Promise<FullscreenResult>,
    onResult?:(result:FullscreenResult)=>Promise<void>,
    format:'rewarded'|'interstitial'='rewarded',
    request?:RewardRequest,
    preparation?:RewardPreparation,
  ):Promise<FullscreenResult> {
    const diagnosticKey=this.diagnosticKey;
    const now=Date.now();
    // Never renew the original authority. Listener setup and native durable
    // reserve/arm share this one absolute deadline; interstitial stays 1500ms.
    const startBefore=preparation?Math.min(preparation.intentBefore,now+REWARDED_NATIVE_MS):now+1500;
    if(preparation)this.report('preparation','rewarded','native-window');
    let timer:ReturnType<typeof setTimeout>|undefined;
    let waiting=true;
    let opened=false;
    let terminalEvidence:FullscreenEvidence|undefined;
    let operationDone=false;
    const cancelUnopened=(this.availability.protocolVersion??0)>=2?this.provider.cancelUnopened?.bind(this.provider):undefined;
    const context:FullscreenContext={
      presentationId:`crossmath-ad-${Date.now()}-${++this.presentationCount}`,
      startBefore,
      ...(preparation?{cancelled:()=>preparation.cancelled,preparationTrace:(stage:RewardPreparationTrace)=>{
        if(!operationDone&&!this.disposed&&this.rewardPreparation===preparation)this.report('preparation','rewarded',stage);
      }}:{}),
      ...(preparation?.rewardFocusToken?{rewardFocusToken:preparation.rewardFocusToken}:{}),
      opened:()=>{if(!operationDone&&!this.disposed){opened=true;if(preparation)preparation.opened=true;clearTimeout(timer);if(!this.fullscreen){this.fullscreen=true;this.block(true);}this.report('opened',format,undefined,diagnosticKey);}},
      terminal:evidence=>{if(!operationDone&&!this.disposed)terminalEvidence=evidence;},
    };
    this.fullscreen=true;
    this.block(true);
    const deadline=new Promise<FullscreenResult>(resolve=>{
      const recover=()=>{
        if(operationDone||this.disposed||opened||!waiting)return;
        if(preparation)preparation.cancelled=true;
        clearTimeout(timer);
        if(request&&this.provider.reconcileReward&&(this.availability.protocolVersion??0)>=3){
          void this.reconcile(request).then(result=>{
            if(result.state==='opened')context.opened();
            else if(result.state==='closed'){
              // A persisted request fence owns cancellation, even if listener registration is hung.
              operationDone=true;
              if(this.fullscreenWork===work)this.fullscreenWork=undefined;
              resolve('unavailable');
            }else this.report('error',format,'native-admission-unknown',diagnosticKey);
          }).catch(()=>{
            this.report('error',format,'native-admission-unknown',diagnosticKey);
            // Retry a rejected durable proof, never expire unknown/shown work. Hung calls stay single-flight.
            if(!operationDone&&!this.disposed&&!opened&&waiting)timer=setTimeout(recover,500);
          });
        }else if(cancelUnopened){
          // A delayed opened event is not evidence that native never opened. The native
          // main-thread lease decides before the JS input/audio blocker is released.
          void cancelUnopened(context.presentationId).then(state=>{
            if(state==='opened')context.opened();else resolve('unavailable');
          }).catch(()=>this.report('error',format,'native-presentation-unknown',diagnosticKey));
        }else resolve('unavailable');
      };
      timer=setTimeout(recover,Math.max(0,startBefore-Date.now()));
      if(preparation)preparation.interrupt=recover;
    });
    const work=Promise.resolve().then(()=>{
      if(preparation?.cancelled){
        if(request)void this.reconcile(request).catch(()=>this.report('error','rewarded','admission-recovery'));
        return 'cancelled' as const;
      }
      this.report('provider-call',format);return operation(context);
    }).catch(()=>'failed' as const).then(async result=>{
      this.report('terminal',format,terminalEvidence??result,diagnosticKey);
      // Admission keeps input held; only explicit SDK failure before any shown evidence
      // overrides its protective cooldown. Legacy/generic failures stay conservative.
      const legacyAdmission=(!product.adCommerce||(this.availability.protocolVersion??0)<4)&&opened&&terminalEvidence!=='sdk-failed-before-shown';
      await onResult?.(legacyAdmission?'shown':result);
      return result;
    });
    this.fullscreenWork=work;
    this.changed();
    void work.finally(()=>{
      operationDone=true;
      if(this.fullscreenWork!==work)return;
      this.fullscreenWork=undefined;
      if(!this.disposed){if(!waiting&&this.fullscreen){this.fullscreen=false;this.block(false);}this.changed();}
    });
    try{const result=await Promise.race([work,deadline]);if(!operationDone)this.report('terminal',format,terminalEvidence??result,diagnosticKey);return result;}
    finally{
      waiting=false;
      clearTimeout(timer);
      if(preparation)delete preparation.interrupt;
      this.fullscreen=false;
      if(!this.disposed){this.block(false);this.changed();}
    }
  }

  updateBanner(visible:boolean):void {
    if(visible!==this.bannerRequested){this.bannerRequested=visible;
      if(visible&&this.session.measurements.enabled){const key=`${this.diagnosticEpoch}:banner:${++this.diagnosticOperation}`,eligible=!this.disposed&&!this.fullscreenWork&&this.availability.banner;
        this.session.measurements.ad(this.session.state,'ad_intent',key,{format:'banner'});
        this.session.measurements.ad(this.session.state,'ad_eligibility',key,{format:'banner',eligible,reason:eligible?'eligible':this.disposed?'disposed':this.fullscreenWork?'fullscreen-in-flight':'provider-unavailable'});
      }
    }
    const desired=visible&&!this.disposed&&!this.fullscreenWork&&this.availability.banner;
    if(this.bannerDesired===desired)return;
    this.bannerDesired=desired;
    void this.flushBanner();
  }

  private async flushBanner():Promise<void> {
    if(this.bannerInFlight)return;
    this.finalBannerHidePending=false;
    const desired=this.bannerDesired;
    if(this.bannerConfirmed===desired)return;
    this.bannerInFlight=true;
    try{
      await this.provider.setBanner(desired);
      this.bannerConfirmed=desired;
      this.report('terminal','banner',desired?'visible-intent':'hidden-intent');
    } catch {
      this.bannerConfirmed=undefined;
    } finally {
      this.bannerInFlight=false;
    }
    // A native sibling can change the usable viewport after the initiating render.
    // Refresh layout after its acknowledgement even if resize delivery was delayed.
    if(this.bannerConfirmed===desired&&!this.disposed)this.changed('geometry');
    // A rejected intent is retried by refresh, unless this flight was superseded or dispose needs a hide.
    if(this.bannerDesired!==desired||this.finalBannerHidePending)void this.flushBanner();
  }

  dispose():void {
    if(this.disposed)return;
    this.cancelPreparingReward();
    this.disposed=true;
    this.bannerDesired=false;
    this.finalBannerHidePending=true;
    void this.flushBanner();
    if(this.fullscreen)this.block(false);
    for(const remove of this.removers)void Promise.resolve(remove()).catch(()=>undefined);
  }
}
