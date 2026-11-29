import {describe,it,expect} from 'vitest';
import {SaveRepository,SAVE_KEY,SaveConflict,RecoveryRequired} from '../src/app/saveRepository';
import {compareAndSet} from '../src/app/atomicStorage';
import type {StorageBatch,AtomicStorage} from '../src/app/atomicStorage';
import {createSave,decodeSave} from '../src/app/model';
import type {Save} from '../src/app/model';
import {createAttempt} from '../src/core/engine';
import {getPuzzle,config} from '../src/content/catalog';
import {PAGE_PREFIX,planSave} from '../src/app/savePages';
import {GameSession} from '../src/app/session';
import {mkdirSync,writeFileSync} from 'node:fs';
const now='2026-11-23T12:00:00Z';
const fresh=()=>createSave('save33-independent',now,'UTC','initial');
let n=0;
const session=(base:Save,repo:SaveRepository)=>new GameSession(base,repo,()=>`independent-${++n}`,()=>now);
const defer=()=>{let resolve!:()=>void;const promise=new Promise<void>(r=>resolve=r);return {promise,resolve};};
class Disk implements AtomicStorage {
 data=new Map<string,string>();before?:()=>Promise<void>;after?:()=>Promise<void>;
 inner={getItem:async(k:string)=>this.data.get(k)??null,setItem:async(k:string,v:string)=>{this.data.set(k,v);},removeItem:async(k:string)=>{this.data.delete(k);}};
 getItem=this.inner.getItem;setItem=this.inner.setItem;removeItem=this.inner.removeItem;
 async listKeys(prefix:string){return [...this.data.keys()].filter(k=>k.startsWith(prefix));}
 async compareAndSet(batch:StorageBatch){const before=this.before;this.before=undefined;await before?.();const applied=await compareAndSet(this.inner,batch);const after=this.after;this.after=undefined;if(applied)await after?.();return applied;}
}
async function setup(paged:boolean){
 const disk=new Disk(),seed=fresh();
 if(paged){const a=createAttempt(getPuzzle('cm-own-02-220'),'independent-long-history');a.history=Array.from({length:1600},()=>({placements:{},trayOrder:[...a.trayOrder]}));a.commandIds=Array.from({length:1600},(_,i)=>'long-'+i);a.boardRevision=1600;seed.attempt=a;}
 const plan=await planSave(decodeSave(seed));for(const e of plan.entries)disk.data.set(e.key,e.value);disk.data.set(SAVE_KEY,plan.raw);
 expect(Object.hasOwn(JSON.parse(plan.raw),'storageFormat')).toBe(paged);
 const ra=new SaveRepository(disk,fresh),rb=new SaveRepository(disk,fresh),a=session(await ra.load(),ra);
 return {disk,ra,rb,a};
}
const emit=(name:string,row:unknown)=>{mkdirSync('.test-output/save33-independent',{recursive:true});writeFileSync('.test-output/save33-independent/'+name+'.json',JSON.stringify(row,null,2));console.log('INDEPENDENT_SAVE33 '+JSON.stringify(row));};
describe('Independent post-fix probes: exact-base fences at asynchronous boundaries',()=>{
 it.each([false,true])('rejects a previously staged batch when recovery reuses revision during the host CAS wait, paged=%s',async paged=>{
  const {disk,ra,rb,a}=await setup(paged);await a.update({sound:true},false);await a.update({vibration:true},false);
  const stale=structuredClone(a.state);const entered=defer(),release=defer();disk.before=async()=>{entered.resolve();await release.promise;};
  // A has passed the initial exact-root check and built its entire write batch.
  const pending=a.update({timerVisible:true},false).then(()=>null,e=>e);await entered.promise;
  let confirmed:Save;
  try{
   const primary=disk.data.get(SAVE_KEY)!;
   if(paged)disk.data.set(PAGE_PREFIX+JSON.parse(primary).root,'damaged page');else disk.data.set(SAVE_KEY,'damaged flat primary');
   const b=session(await rb.load(),rb);expect(rb.recoveredBackup).toBe(true);expect(b.state.revision).toBe(1);
   await b.update({language:'en'},false);expect(b.state.revision).toBe(stale.revision);confirmed=structuredClone(b.state);
   const before=new Map(disk.data);release.resolve();expect(await pending).toBeInstanceOf(SaveConflict);
   expect(disk.data).toEqual(before);expect(a.state).toEqual(stale);expect(await rb.load()).toEqual(confirmed);
   const resumed=session(await ra.load(),ra);await resumed.update({timerVisible:true},false);
   expect(resumed.state.settings).toMatchObject({language:'en',timerVisible:true,sound:true,vibration:false});expect(resumed.state.attempt).toEqual(confirmed.attempt);
   emit('staged-'+paged,{paged,oldWriterPassedPrecheck:true,reusedRevision:2,oldWriterRejected:true,noWriteSideEffects:true,retryPreservedBothIntents:true});
  }finally{release.resolve();await pending;}
 });
 it.each([false,true])('does not claim an ambiguous earned grant after another writer advances durable root before lost ACK, paged=%s',async paged=>{
  const {disk,ra,rb,a}=await setup(paged);const req=await a.beginReward('hint');expect(req).not.toBeNull();
  const event={id:req!.id,profileId:req!.profileId,outcome:'earned' as const},initialCredits=a.state.profile.hintCredits;
  const entered=defer(),release=defer();
  disk.after=async()=>{entered.resolve();await release.promise;throw Error('lost native reply after root publication');};
  const pending=a.acceptReward(event,()=>true).then(x=>x,e=>e);await entered.promise;
  try{
   const b=session(await rb.load(),rb);expect(b.state.profile.hintCredits).toBe(initialCredits+config.rewardedHintCredits);
   expect(await b.acceptReward(event,()=>true)).toBe('already-applied');await b.update({language:'en'},false);
   release.resolve();expect(await pending).toBeInstanceOf(RecoveryRequired);
   const cold=session(await ra.load(),ra);expect(cold.state.settings.language).toBe('en');expect(await cold.acceptReward(event,()=>true)).toBe('already-applied');expect(cold.state.profile.hintCredits).toBe(initialCredits+config.rewardedHintCredits);
   expect(cold.state.attempt).toEqual(b.state.attempt);
   emit('lost-ack-'+paged,{paged,committedGrantThenLaterWriter:true,ambiguousAckRequiresRecovery:true,exactlyOneGrant:true,confirmedLaterChangePreserved:true});
  }finally{release.resolve();await pending;}
 });
});
