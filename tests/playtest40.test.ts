import {afterEach,describe,it,expect,vi} from 'vitest';
import {createAndroidAdsProvider} from '../src/platform/androidAds';
import type {NativeAds} from '../src/platform/androidAds';
import {AdsController} from '../src/platform/ads';
import {GameSession} from '../src/app/session';
import {createSave} from '../src/app/model';
import {SaveRepository} from '../src/app/saveRepository';
import {boards} from '../src/content/catalog';
const now='2026-11-30T12:00:00Z';
const flush=async()=>{for(let n=0;n<150;n++)await Promise.resolve();};
afterEach(()=>vi.useRealTimers());
class Transport {
 listeners=new Map<string,Set<(value:any)=>void>>();
 presentation=''; request:any; calls=0; opened=true;
 reply!:(v:any)=>void; reject!:(e:Error)=>void;
 receipts:any[]=[];acks:any[]=[];
 async availability(){return {rewarded:true,interstitial:true,banner:false,protocolVersion:4};}
 async pendingRewards(){return {receipts:this.receipts};}
 async acknowledge(e:any){this.acks.push(e);}
 async addListener(name:string,cb:(v:any)=>void){const set=this.listeners.get(name)??new Set();set.add(cb);this.listeners.set(name,set);return {remove:async()=>{set.delete(cb);}};}
 emit(name:string,value:any){for(const cb of this.listeners.get(name)??[])cb(value);}
 async showInterstitial(p:any){return this.show(p);}
 async showRewarded(p:any){this.request=p;return this.show(p);}
 show(p:any){this.presentation=p.presentationId;this.calls++;if(this.opened)this.emit('fullscreenOpened',{presentationId:this.presentation});return new Promise<any>((yes,no)=>{this.reply=yes;this.reject=no;});}
 async cancelUnopened(){return {state:this.opened?'opened':'closed'};}
 async reconcileReward(){return {state:this.opened?'opened':'unknown'};}
 async setBanner(){}
 close(result='shown',evidence?:string,id=this.presentation){this.emit('fullscreenClosed',{presentationId:id,result,...(evidence?{evidence}:{})});}
 earn(){const {id,profileId}=this.request;const r={id,profileId,outcome:'earned'};this.receipts=[r];this.emit('rewardSettled',r);}
 count(){return ['fullscreenOpened','fullscreenClosed'].reduce((n,k)=>n+(this.listeners.get(k)?.size??0),0);}
}
async function setup(){
 const data=new Map<string,string>(),repo=new SaveRepository({getItem:async k=>data.get(k)??null,setItem:async(k,v)=>{data.set(k,v);},removeItem:async k=>{data.delete(k);}},()=>createSave('p',now,'UTC','first'));
 let serial=0;const session=new GameSession(await repo.load(),repo,()=>`operation-${++serial}`,()=>now),native=new Transport(),blocks=new Set(['modal']);
 const controller=new AdsController(session,createAndroidAdsProvider(native as unknown as NativeAds),v=>{if(v)blocks.add('ad');else blocks.delete('ad');},()=>{});
 controller.start();await flush();return {session,native,controller,blocks,repo};
}
async function eligible(f:Awaited<ReturnType<typeof setup>>){await f.session.command({type:'PlaceFromTray',tokenId:'t0',cellId:2});f.session.state.profile.solvedIds=boards.slice(0,6).map(p=>p.puzzleId);}
describe('P2 #40 actual adapter/controller/session transport faults (not live SDK)',()=>{
 it.each(['interstitial','rewarded'] as const)('%s: exact terminal event completes a permanently pending RPC',async format=>{
  const f=await setup();if(format==='interstitial')await eligible(f);vi.useFakeTimers();
  let done=0;const work=(format==='interstitial'?f.controller.beforeNext():f.controller.reward('hint',0)).then(()=>{done++;});await flush();
  expect(f.native.calls).toBe(1);expect(f.blocks.has('ad')).toBe(true);
  f.native.close('shown',undefined,'another-presentation');f.native.close('loaded');await vi.advanceTimersByTimeAsync(60000);
  expect(done).toBe(0);expect(f.blocks.has('ad')).toBe(true);
  f.native.close();await flush();expect(done).toBe(1);await work;
  expect(f.blocks).toEqual(new Set(['modal']));expect(f.native.count()).toBe(0);
  f.native.close();f.native.reply({result:'failed'});await flush();expect(done).toBe(1);
  if(format==='rewarded'){f.native.earn();f.native.earn();await flush();expect(f.session.state.profile.hintCredits).toBe(1);expect(f.native.acks.some(a=>a.outcome==='earned')).toBe(true);}
  f.controller.dispose();
 });
 it('SDK proven failed-before-shown after admission uses failure retry, not shown cooldown',async()=>{
  const f=await setup();await eligible(f);const work=f.controller.beforeNext();await flush();
  f.native.close('failed','sdk-failed-before-shown');f.native.reply({result:'failed',evidence:'sdk-failed-before-shown'});await work;
  expect(f.session.state.ads.lastInterstitial).toBeNull();expect(f.session.state.ads.interstitialGate?.nextEligibleAtMs).toBe(30000);
  expect(f.blocks.has('ad')).toBe(false);f.controller.dispose();
 });
 it.each(['interstitial','rewarded'] as const)('%s: rejected RPC cannot outrank genuine exact close, even with hung reconciliation',async format=>{
  const f=await setup();if(format==='interstitial')await eligible(f);vi.useFakeTimers();
  f.native.reconcileReward=()=>new Promise(()=>{});f.native.cancelUnopened=()=>new Promise(()=>{});
  let done=false;const work=(format==='interstitial'?f.controller.beforeNext():f.controller.reward('hint',0)).then(()=>{done=true;});await flush();
  f.native.reject(Error('reply lost'));await vi.advanceTimersByTimeAsync(100000);expect(done).toBe(false);expect(f.blocks.has('ad')).toBe(true);
  f.native.close();await flush();expect(done).toBe(true);await work;expect(f.native.count()).toBe(0);expect(f.blocks.has('modal')).toBe(true);f.controller.dispose();
 });
 it('first terminal wins: late old RPC and duplicate events cannot clear the next fullscreen owner',async()=>{
  const f=await setup();let firstDone=0;const first=f.controller.reward('hint',0).then(()=>{firstDone++;});await flush();
  const oldId=f.native.presentation,oldReply=f.native.reply;f.native.earn();f.native.close();await first;await flush();
  let nextDone=false;const next=f.controller.reward('hint',0).then(()=>{nextDone=true;});await flush();
  expect(f.native.calls).toBe(2);expect(f.blocks.has('ad')).toBe(true);
  f.native.close('shown',undefined,oldId);oldReply({result:'failed',evidence:'sdk-failed-before-shown'});await flush();
  expect(firstDone).toBe(1);expect(nextDone).toBe(false);expect(f.blocks.has('ad')).toBe(true);
  f.native.close();await next;expect(f.native.count()).toBe(0);expect(f.session.state.profile.hintCredits).toBe(1);f.controller.dispose();
 });
 it('RPC first retires exact listeners; duplicate close cannot revise its failed-before-shown proof',async()=>{
  const f=await setup();await eligible(f);const work=f.controller.beforeNext();await flush();
  f.native.reply({result:'failed',evidence:'sdk-failed-before-shown'});await work;
  f.native.close();await flush();expect(f.native.count()).toBe(0);expect(f.session.state.ads.lastInterstitial).toBeNull();
  expect(f.session.state.result?.interstitialRequested).toBe(true);await f.controller.beforeNext();expect(f.native.calls).toBe(1);f.controller.dispose();
 });
 it.each([undefined,'sdk-failed-after-shown','sdk-dismissed'] as const)('shown-risk %s retains existing cooldown without reward or fabricated impression',async evidence=>{
  const f=await setup();await eligible(f);const before=structuredClone(f.session.state.profile);const work=f.controller.beforeNext();await flush();
  if(evidence)f.native.reply({result:'shown',evidence});else f.native.close('failed');await work;
  expect(f.session.state.ads.lastInterstitial).toBe(0);expect(f.session.state.ads.interstitialGate?.nextEligibleAtMs).toBe(180000);
  expect(f.session.state.profile).toEqual(before);f.controller.dispose();
 });
 it('ignores malformed / pre-dispatch close and opened events; confirmed native unopened fence retires late registration',async()=>{
  const f=await setup();await eligible(f);vi.useFakeTimers();f.native.opened=false;
  const add=f.native.addListener.bind(f.native);let release!:()=>void;
  f.native.addListener=async(name,cb)=>{const handle=await add(name,cb);cb(name==='fullscreenClosed'?{presentationId:f.native.presentation,result:'shown'}:{presentationId:f.native.presentation});if(name==='fullscreenOpened')await new Promise<void>(r=>{release=r;});return handle;};
  let done=false;const work=f.controller.beforeNext().then(()=>{done=true;});await flush();expect(f.native.calls).toBe(0);
  f.native.emit('fullscreenClosed',null);f.native.emit('fullscreenClosed',{presentationId:'',result:'shown'});await vi.advanceTimersByTimeAsync(1600);await work;
  expect(done).toBe(true);expect(f.blocks.has('ad')).toBe(false);release();await flush();expect(f.native.calls).toBe(0);expect(f.native.count()).toBe(0);f.controller.dispose();
 });
 it('background and modal remain additive after dismissal; receipt replay/reload preserves wallet, Undo and credits',async()=>{
  const f=await setup();await f.session.command({type:'SortTray'});const before=structuredClone(f.session.state.attempt);
  const work=f.controller.reward('hint',0);await flush();f.blocks.add('background');f.native.close();await work;
  expect(f.blocks).toEqual(new Set(['modal','background']));f.native.earn();f.native.earn();await flush();
  const restored=await f.repo.load();expect(restored.attempt).toEqual(before);expect(restored.profile.coins).toBe(120);expect(restored.profile.hintCredits).toBe(1);f.controller.dispose();
 });
 it('generic resolved failed RPC after admission is unknown until actual close, not typed SDK failure',async()=>{
  const f=await setup();await eligible(f);vi.useFakeTimers();let done=false;const work=f.controller.beforeNext().then(()=>{done=true;});await flush();
  f.native.reply({result:'failed'});await vi.advanceTimersByTimeAsync(60000);expect(done).toBe(false);expect(f.blocks.has('ad')).toBe(true);expect(f.session.state.ads.lastInterstitial).toBeNull();
  f.native.close();await work;expect(f.blocks.has('ad')).toBe(false);expect(f.session.state.ads.lastInterstitial).toBe(0);f.controller.dispose();
 });
});
