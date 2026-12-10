import { OneShotPlayer } from '@danilah/mini-games-kit/audio';
import {Haptics} from '../app/haptics';
import type { Settings } from '../app/model';
import type { Cue, CueDetail } from './playFeedback';
import type {ResultCue} from './resultPlan';

export function vibrationFor(kind: Cue, detail: CueDetail): number | number[] | undefined {
 switch(kind){
  case 'pick':return detail.grasp?5:undefined;
  case 'place':return detail.contact==='exchange'?[6,15,7]:8;
  case 'right':return detail.double?[8,22,13]:detail.contact==='exchange'?[6,15,7]:11;
  case 'wrong':return detail.lifeLost?[15,22,9]:15;
  case 'return':case 'sort':case 'undo':return 8;
  case 'win':return detail.rank?[12,29,12,29,16]:[12,35,16];
  default:return undefined;
 }
}
const keys=['ui','pick','wood0','wood1','wood2','swap','right','right-contact','right-double','right-swap','wrong','wrong-contact','wrong-swap','return','sort','undo','start','stone','win','coin','xp','rank','league','award'] as const;
type Sample=typeof keys[number];
const soft=new Set(['user','modal','navigation','replace','resources','privacy']);
export function feedbackEligibility(reasons:readonly string[]):{ui:boolean;gameplay:boolean}{
 return {ui:!reasons.some(reason=>!soft.has(reason)),gameplay:reasons.length===0};
}
/** The kit owns voices. This consumer maps approved samples and activity only. */
export class Feedback {
 private context:AudioContext|undefined;
 private readonly buffers=new Map<Sample,AudioBuffer>();
 private readonly pending=new Set<Sample>();
 private readonly haptics=new Haptics();
 private readonly audio=new OneShotPlayer({groups:{ui:{minIntervalMs:25,replacementFadeMs:8},select:{minIntervalMs:25,replacementFadeMs:8},contact:{minIntervalMs:0,replacementFadeMs:8},celebration:{minIntervalMs:0,replacementFadeMs:8},race:{minIntervalMs:0,replacementFadeMs:8}},maxVoices:4,createContext:()=>this.getContext()});
 private reasons:readonly string[]=[];private pendingOff={sound:false,vibration:false};
 private resultGeneration=0;private resultKeys=new Set<ResultCue>();private wood=0;
 private disposed=false;private started=false;
 constructor(private readonly settings:()=>Settings){}
 private getContext():AudioContext{return this.context??=new AudioContext();}
 /** After the host's first frame; ready/input never await decoding. */
 prewarm():void{if(this.disposed)return;this.started=true;for(const key of keys)this.load(key);this.sync();}
 private load(key:Sample):void {
  if(this.pending.has(key)||this.buffers.has(key)||this.disposed||!this.started)return;
  this.pending.add(key);
  void fetch(new URL(`audio/${key}.wav`,document.baseURI)).then(response=>{if(!response.ok)throw Error('sample unavailable');return response.arrayBuffer();})
   .then(bytes=>this.getContext().decodeAudioData(bytes)).then(buffer=>{if(!this.disposed)this.buffers.set(key,buffer);}).catch(()=>{})
   .finally(()=>this.pending.delete(key));
 }
 setReasons(reasons:readonly string[]):void{this.reasons=[...reasons];this.sync();}
 /** The isolated content lab uses an aggregate hard block. */
 setActive(active:boolean):void{this.setReasons(active?[]:['lab-block']);}
 pendingSetting(key:'sound'|'vibration',off:boolean):void{this.pendingOff[key]=off;this.sync();}
 sync():void {
  const eligible=feedbackEligibility(this.reasons),settings=this.settings();
  this.audio.setEligibility({ui:eligible.ui&&settings.sound&&!this.pendingOff.sound,gameplay:eligible.gameplay&&settings.sound&&!this.pendingOff.sound});
  this.haptics.setEligibility(eligible.ui&&settings.vibration&&!this.pendingOff.vibration,eligible.gameplay&&settings.vibration&&!this.pendingOff.vibration);
 }
 private play(key:Sample,channel:'ui'|'gameplay',group:'ui'|'select'|'contact'|'celebration'|'race',gain=.27):void {
  this.sync();if(!this.settings().sound||this.pendingOff.sound||!feedbackEligibility(this.reasons)[channel]||this.disposed)return;
  const buffer=this.buffers.get(key);if(!buffer){this.load(key);return;}
  const scheduled=this.audio.play({group,channel,gain,buffer});
  window.dispatchEvent(new CustomEvent('crossmath-feedback',{detail:{key,channel,scheduled,generation:this.resultGeneration}}));
 }
 uiTap():void{this.play('ui','ui','ui',.16);this.haptics.pulse(7,'ui',0);}
 cue(kind:Cue,detail:CueDetail={}):void {
  const key:Sample=kind==='place'?(detail.contact==='exchange'?'swap':`wood${this.wood++%3}` as Sample):kind==='right'?(detail.double?'right-double':detail.contact==='exchange'?'right-swap':detail.contact?'right-contact':'right'):kind==='wrong'?(detail.contact==='exchange'?'wrong-swap':detail.contact?'wrong-contact':'wrong'):kind==='win'?'win':kind;
  this.play(key,'gameplay',kind==='pick'?'select':kind==='win'?'celebration':'contact',kind==='pick'?.17:kind==='win'?.32:kind==='wrong'&&detail.lifeLost?.29:.27);
  const pattern=vibrationFor(kind,detail);if(pattern!==undefined)this.haptics.pulse(pattern,'gameplay',kind==='pick'?0:kind==='win'?2:1);
 }
 stoneContact(mass:number):void {
  const weight=Math.min(1,Math.max(0,mass));
  this.play('stone','gameplay','contact',.14+.13*weight);
  this.haptics.pulse(Math.round(8+17*weight),'gameplay',1);
 }
 resultCue(key:ResultCue,generation:number,landing=false):void {
  if(generation<this.resultGeneration)return;
  if(generation>this.resultGeneration){this.audio.cancel();this.haptics.cancel();this.resultKeys.clear();this.resultGeneration=generation;}
  if(this.resultKeys.has(key))return;this.resultKeys.add(key);
  const sample:Sample=({'board-win':'win','coin-arrival':'coin','xp-fill':'xp','rank-up':'rank','league-rise':'league',award:'award'} as const)[key];
  if(key==='board-win'&&landing)this.play('stone','gameplay','contact',.32);
  this.play(sample,'gameplay','celebration',key==='board-win'||key==='rank-up'?.32:.27);
  this.haptics.pulse(key==='rank-up'?[12,29,12,29,16]:key==='board-win'?[12,35,16]:key==='coin-arrival'?7:10,'gameplay',key==='rank-up'||key==='board-win'?2:1,key==='coin-arrival');
 }
 cancelPresentation(active=false):void{++this.resultGeneration;const owned=active||this.resultKeys.size>0;this.resultKeys.clear();if(owned){this.audio.cancel();this.haptics.cancel();}}
 raceCue(kind:'match'|'star'|'lead'|'drop'|'win'|'loss'):void {
  const channels={match:'ui',star:'gameplay',lead:'gameplay',drop:'gameplay',win:'gameplay',loss:'gameplay'} as const;
  const samples={match:'ui',star:'coin',lead:'league',drop:'return',win:'award',loss:'wrong'} as const;
  const patterns={match:6,star:7,lead:[8,22,9],drop:[12,18,6],win:[10,25,14,28,18],loss:[14,25,8]};
  this.play(samples[kind],channels[kind],'race',kind==='win'?.28:kind==='match'?.14:.21);
  this.haptics.pulse(patterns[kind],channels[kind],kind==='win'?2:1);
 }
 workshopContact():void{this.play(`wood${this.wood++%3}` as Sample,'ui','contact');this.haptics.pulse(9,'ui',2);}
 dispose():void{this.disposed=true;this.audio.dispose();if(this.context&&this.context.state!=='closed')void this.context.close().catch(()=>{});this.buffers.clear();this.haptics.dispose();}
}
