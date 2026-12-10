import {Capacitor,registerPlugin} from '@capacitor/core';
import type {GameSession} from '../app/session';
import {reviewMayPrepare} from './reviewPolicy';

const statuses=['ready','finished','exists','limited','not_installed','outdated','unauthorized','invalid_info','banned','sdk_error','unavailable','prepare_timeout','unknown'] as const;
export type ReviewStatus=typeof statuses[number];
interface ReviewBridge {
  configuration():Promise<{available:boolean;process?:string}>;
  prepare():Promise<{status:ReviewStatus;token?:string}>;
  launch(input:{token:string}):Promise<{status:ReviewStatus;dispatched:boolean}>;
  status(input:{token:string}):Promise<{status:ReviewStatus;dispatched:boolean}|{pending:true}>;
}

function bounded<T>(promise:Promise<T>,ms:number,fallback:T):Promise<T>{
  return new Promise(resolve=>{
    const timer=setTimeout(()=>resolve(fallback),ms);
    void promise.then(resolve,()=>resolve(fallback)).finally(()=>clearTimeout(timer));
  });
}

export class AndroidReview {
  private active=false;
  private candidate:string|undefined;
  private candidateAt=0;
  private frame:number|undefined;
  private disposed=false;

  constructor(private readonly session:GameSession,private readonly bridge:ReviewBridge,
    private readonly safe:()=>boolean,private readonly block:(active:boolean)=>void){}

  async connect():Promise<void>{
    const state=await bounded(this.bridge.configuration(),2000,{available:false});
    if(!this.disposed&&state.available&&state.process&&/^[a-f0-9-]{36}$/i.test(state.process))this.session.reviewProcess=state.process;
  }

  won(resultId:string):void{this.candidate=resultId;this.candidateAt=performance.now();}

  consider():void{
    const id=this.candidate;
    if(!id||this.disposed||this.active||!this.session.reviewProcess||this.frame!==undefined||!this.safe())return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=undefined;
      if(this.candidate!==id||!this.current(id))return;
      this.candidate=undefined;
      if(reviewMayPrepare(this.session.state,Date.now()))void this.tryReview(id);
    });
  }

  private current(id:string):boolean{
    return !this.disposed&&this.safe()&&performance.now()-this.candidateAt<15_000&&this.session.state.result?.id===id;
  }

  private observe(id:string,phase:'prepare'|'launch',status:ReviewStatus):void{
    const save=this.session.state;
    if(save.result?.id===id)this.session.measurements.emit(save,'review_flow',id+':'+phase,{phase,status:statuses.includes(status)?status:'unknown'});
  }

  private async tryReview(id:string):Promise<void>{
    this.active=true;
    try{
      if(!await this.session.updateReview(id,'prepare',Date.now())||!this.current(id))return;
      const prepared=await bounded(this.bridge.prepare(),10_000,{status:'prepare_timeout'});
      this.observe(id,'prepare',prepared.status);
      if(prepared.status==='exists'){await this.session.updateReview(id,'exists',Date.now());return;}
      if(prepared.status!=='ready'||!prepared.token||!this.current(id))return;
      const at=Date.now();
      if(!await this.session.updateReview(id,'launch',at))return;
      if(!this.current(id)){await this.session.updateReview(id,'cancel',at);return;}
      this.session.measurements.emit(this.session.state,'review_request',id,{});
      this.block(true);
      try{
        // Native owns the launched window. A JS deadline cannot prove it has closed.
        const result=await this.waitForWindow(prepared.token);
        if(!result)return;
        this.observe(id,'launch',result.status);
        if(result.dispatched===false)await this.session.updateReview(id,'cancel',at);
        if(result.status==='exists')await this.session.updateReview(id,'exists',Date.now());
      } finally {if(!this.disposed)this.block(false);}
    }catch{/* Optional SDK or save failure stops this request without blocking later game input. */}
    finally{this.active=false;}
  }

  private async waitForWindow(token:string):Promise<{status:ReviewStatus;dispatched:boolean}|undefined>{
    const reply=await bounded<{status:ReviewStatus;dispatched:boolean}|null>(Promise.resolve().then(()=>this.bridge.launch({token})),32_000,null);
    if(reply)return reply;
    while(!this.disposed){
      const recovered=await bounded(Promise.resolve().then(()=>this.bridge.status({token})),1500,{pending:true});
      if(!('pending' in recovered))return recovered;
      await new Promise(resolve=>setTimeout(resolve,1000));
    }
  }

  dispose():void{this.disposed=true;if(this.frame!==undefined)cancelAnimationFrame(this.frame);}
}

export function androidReview(session:GameSession,safe:()=>boolean,block:(active:boolean)=>void):AndroidReview|undefined{
  if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('CrossmathReview'))return;
  return new AndroidReview(session,registerPlugin<ReviewBridge>('CrossmathReview'),safe,block);
}
