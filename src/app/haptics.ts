import {Capacitor,registerPlugin} from '@capacitor/core';
interface NativeHaptics {
 configure(value:{epoch:number;issuedAt:number;deadline:number;ui:boolean;gameplay:boolean;cancel:boolean}):Promise<{accepted:boolean}>;
 pulse(value:{epoch:number;issuedAt:number;deadline:number;channel:'ui'|'gameplay';pattern:number[];priority:number;coin:boolean}):Promise<{accepted:boolean}>;
}
const bridge=registerPlugin<NativeHaptics>('CrossmathHaptics');
/** One transport; no native-to-web fallback and no delayed pulse after an ACK. */
export class Haptics {
 private epoch=Date.now()*1000;
 private ui=false;private gameplay=false;private ready=false;private configuring=false;private disposed=false;
 private activeChannel:'ui'|'gameplay'|undefined;
 private last=-Infinity;private lastCoin=-Infinity;private priority=0;
 setEligibility(ui:boolean,gameplay:boolean):void {
  if(this.ui===ui&&this.gameplay===gameplay&&(this.ready||this.configuring))return;
  this.ui=ui;this.gameplay=gameplay;this.configure();
 }
 private configure(cancel=false):void {
  const epoch=this.epoch=Math.max(this.epoch+1,Date.now()*1000),issuedAt=Date.now();this.ready=false;this.configuring=true;
  if(!Capacitor.isNativePlatform()){if(cancel||this.activeChannel&&!this[this.activeChannel]){navigator.vibrate?.(0);this.activeChannel=undefined;}this.ready=true;this.configuring=false;return;}
  void bridge.configure({epoch,issuedAt,deadline:issuedAt+200,ui:this.ui&&!this.disposed,gameplay:this.gameplay&&!this.disposed,cancel})
   .then(reply=>{if(epoch===this.epoch&&!this.disposed)this.ready=reply.accepted;}).catch(()=>{}).finally(()=>{if(epoch===this.epoch)this.configuring=false;});
 }
 pulse(pattern:number|number[],channel:'ui'|'gameplay',priority=1,coin=false):void {
  if(this.disposed||!this[channel])return;
  if(!this.ready&&!this.configuring){this.configure();return;}
  const now=performance.now();
  if(coin&&now-this.lastCoin<350||now-this.last<35&&priority<=this.priority)return;
  this.last=now;this.priority=priority;if(coin)this.lastCoin=now;
  const parts=typeof pattern==='number'?[pattern]:pattern,issuedAt=Date.now();
  if(Capacitor.isNativePlatform())void bridge.pulse({epoch:this.epoch,issuedAt,deadline:issuedAt+120,channel,pattern:parts,priority,coin}).catch(()=>{});
  else{this.activeChannel=channel;navigator.vibrate?.(pattern);}
 }
 cancel():void{this.configure(true);}
 dispose():void{this.disposed=true;this.ui=false;this.gameplay=false;this.configure(true);}
}
