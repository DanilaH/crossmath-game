import {describe,it,expect} from 'vitest';
import {createAnalyticsPreferences} from '../src/analytics/preferences';
import type {AnalyticsConfiguration} from '../src/analytics/android';
const ready:AnalyticsConfiguration={health:'ready',channel:'production',generation:2,allowed:true};
const off:AnalyticsConfiguration={health:'off',channel:'disabled',generation:1,allowed:false};
describe('analytics preference status (offline, mock bridge)',()=>{
 it('shows the saved default-on choice without enabling delivery in a keyless build, and keeps explicit off',async()=>{
  const noKey:AnalyticsConfiguration={health:'unconfigured',channel:'disabled',generation:1,allowed:true};
  let saved=noKey;
  const states:Parameters<Parameters<typeof createAnalyticsPreferences>[1]>[0][]=[];
  const applied:(AnalyticsConfiguration|undefined)[]=[];
  const choices:boolean[]=[];
  let stopped=0;
  const bridge={
   stop(){++stopped;},
   async configuration(){return saved;},
   async setConsent(choice:boolean){choices.push(choice);saved=choice?noKey:off;return saved;}
  };
  const p=createAnalyticsPreferences(()=>bridge,s=>states.push(s),s=>applied.push(s));
  await p.refresh();
  expect(states.at(-1)?.configuration).toEqual(noKey);
  expect(applied.at(-1)).toBeUndefined();
  expect(stopped).toBeGreaterThan(0);
  expect(choices).toEqual([]);
  await p.choose(false);
  expect(choices).toEqual([false]);
  expect(states.at(-1)?.configuration?.allowed).toBe(false);
  expect(applied.at(-1)).toBeUndefined();
  await p.retry();
  expect(states.at(-1)?.configuration?.allowed).toBe(false);
  expect(choices).toEqual([false]);
  expect(applied.every(value=>value===undefined)).toBe(true);
 });
 it('handles late bridge, query failure, explicit opt-in and failed withdrawal without implicit re-enable',async()=>{
  let bridge:Parameters<typeof createAnalyticsPreferences>[0] extends ()=>infer B?B:never;
  const states:Parameters<Parameters<typeof createAnalyticsPreferences>[1]>[0][]=[];
  const applied:(AnalyticsConfiguration|undefined)[]=[],calls:(string|boolean)[]=[];
  let time=0;
  const p=createAnalyticsPreferences(()=>bridge,s=>states.push(s),s=>applied.push(s),()=>time);
  await p.refresh();expect(states.at(-1)?.error).toBe('bridge_unavailable');expect(states.at(-1)?.busy).toBe(false);
  bridge={stop(){},async configuration(){calls.push('config');throw Error('unavailable')},async setConsent(choice){calls.push(choice);return choice?ready:off}};
  await p.retry();expect(states.at(-1)?.error).toBe('request_failed');expect(states.at(-1)?.busy).toBe(false);
  bridge.configuration=async()=>{calls.push('config');return off};
  await p.retry();expect(states.at(-1)?.configuration?.allowed).toBe(false);
  await p.choose(true);expect(applied.at(-1)).toEqual(ready);
  bridge.setConsent=async choice=>{calls.push(choice);if(!choice)throw Error('transport');return ready};
  await p.choose(false);expect(applied.at(-1)).toBeUndefined();
  expect(states.at(-1)?.error).toBe('request_failed');
  const n=calls.length;time+=6000;await p.refresh();expect(calls.length).toBe(n);
  bridge.setConsent=async choice=>{calls.push(choice);return off};
  await p.retry();expect(calls.at(-1)).toBe(false);expect(states.at(-1)?.configuration?.allowed).toBe(false);
  bridge.configuration=async()=>{calls.push('config');throw Error('offline')};
  time+=6000;await p.refresh();time+=6000;await p.refresh();const m=calls.length;
  time+=6000;await p.refresh();expect(calls.length).toBe(m);
  await p.retry();expect(calls.length).toBe(m+1);
  p.dispose();await p.choose(true);expect(applied.at(-1)).toBeUndefined();
 });
});

import {Measurements} from '../src/analytics/events';
import type {ProductEvent} from '../src/analytics/events';
import {createSave} from '../src/app/model';
import {vi} from 'vitest';
describe('delivery epoch (offline)',()=>{
 it('never resurrects an old pending hash after suspend/resume; keeps dedup on same instance',async()=>{
   const rows:ProductEvent[]=[],m=new Measurements({send:e=>{rows.push(e)}});
   const save=createSave('synthetic-epoch-profile','2026-12-30T10:00:00Z','UTC','synthetic-epoch-first');
   const releases:(()=>void)[]=[];
   const original=crypto.subtle.digest.bind(crypto.subtle);
   const spy=vi.spyOn(crypto.subtle,'digest').mockImplementation((algorithm,data)=>new Promise((resolve,reject)=>{releases.push(()=>{void original(algorithm,data).then(resolve,reject)})}));
   try{
     m.emit(save,'conscious_play_day','old-key',{},'system',null);
     expect(releases.length).toBe(2);
     m.suspendDelivery();expect(m.enabled).toBe(false);m.resumeDelivery();expect(m.enabled).toBe(true);
     releases.splice(0).forEach(run=>run());
     await vi.waitFor(()=>expect((m as unknown as {inFlight:number}).inFlight).toBe(0));
     expect(rows).toHaveLength(0);
     m.emit(save,'conscious_play_day','old-key',{},'system',null);
     expect(releases).toHaveLength(0);
     m.emit(save,'conscious_play_day','fresh-key',{},'system',null);
     releases.splice(0).forEach(run=>run());
     await vi.waitFor(()=>expect(rows).toHaveLength(1));
   }finally{spy.mockRestore()}
 });
});

it('does not claim complete attempt measurement through a suspended observer gap',async()=>{
 const events:ProductEvent[]=[],m=new Measurements({send:e=>{events.push(e)}});
 const before=createSave('synthetic-gap-profile','2026-12-30T10:00:00Z','UTC','synthetic-gap-first');
 m.playable(before);
 await vi.waitFor(()=>expect(events.some(e=>e.name==='first_playable_open')).toBe(true));
 m.suspendDelivery();m.resumeDelivery();
 const after=structuredClone(before);
 after.attempt.id='synthetic-gap-restart';
 m.committed(before,after,{type:'restart'},0);
 await vi.waitFor(()=>expect(events.some(e=>e.name==='puzzle_summary')).toBe(true));
 const summary=events.find(e=>e.name==='puzzle_summary')!;
 expect(summary.params).toMatchObject({coverage:'unavailable',mistakes:null,undo:null,explain:null,reveal:null});
});
