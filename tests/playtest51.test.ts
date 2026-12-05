import {describe,expect,it} from 'vitest';
import {createSave,decodeSave} from '../src/app/model';
import type {Save} from '../src/app/model';
import {GameSession} from '../src/app/session';
import {SAVE_KEY,SaveRepository} from '../src/app/saveRepository';
import {beginInterstitial,canShowInterstitial,settleInterstitial,storeCoinClaimed} from '../src/platform/adState';
import {product} from '../src/product/releaseProfile';
import {boards} from '../src/content/catalog';

const today='2026-11-30T12:00:00Z',tomorrow='2026-12-01T12:00:00Z';
const fresh=()=>createSave('p3-commerce',today,'UTC','start');
async function storeSession(seed=fresh()){
  const state=new Map([[SAVE_KEY,JSON.stringify(seed)]]);let serial=0,now=today,rejectWrite=false;
  const repo=new SaveRepository({
    getItem:async key=>state.get(key)??null,
    setItem:async(key,value)=>{if(key===SAVE_KEY&&rejectWrite)throw Error('Disk write rejected');state.set(key,value);},
    removeItem:async key=>{state.delete(key);},
  },fresh);
  const open=async()=>new GameSession(await repo.load(),repo,()=>`ad-${++serial}`,()=>now);
  return {session:await open(),open,clock:(value:string)=>{now=value;},fail:(value:boolean)=>{rejectWrite=value;}};
}

describe.skipIf(!product.demoCommerce)('P3 demo commerce',()=>{
  it('persists a request-day cap, accepts late earnings, and makes duplicate receipts harmless',async()=>{
    const s=await storeSession(),game=s.session,initial=game.state.profile.coins;
    const first=(await game.beginReward('store-coin'))!;
    expect(first.store).toEqual({policy:'p3-demo-1',day:'2026-11-30',amount:10});
    expect(await game.beginReward('store-hint')).toBeNull();
    const event={id:first.id,profileId:first.profileId,outcome:'cancelled' as const};
    await game.acceptReward(event,()=>true);
    expect(game.state.profile.coins).toBe(initial);
    const second=(await game.beginReward('store-coin'))!;
    expect(second.id).not.toBe(first.id);
    await game.acceptReward({...event,outcome:'earned'},()=>true);
    await game.acceptReward({...event,id:second.id,outcome:'earned'},()=>true);
    expect(game.state.ads.requests[second.id]!.settlement).toBe('expired');
    const restored=await s.open();
    expect(restored.state.profile.coins).toBe(initial+10);
    expect(storeCoinClaimed(restored.state,'2026-11-30')).toBe(true);
    expect(await restored.acceptReward({...event,outcome:'earned'},()=>true)).toBe('already-applied');
    expect(await restored.beginReward('store-coin')).toBeNull();
    s.clock(tomorrow);
    const newDay=(await restored.beginReward('store-coin'))!;
    expect(newDay.store?.day).toBe('2026-12-01');
    s.clock(today);
    await restored.acceptReward({...event,id:newDay.id,outcome:'earned'},()=>true);
    expect(restored.state.profile.coins).toBe(initial+20);
    expect(restored.state.meta.effectiveDay).toBe('2026-12-01');
    expect(await restored.beginReward('store-coin')).toBeNull();
  });

  it('isolates the sheet hint and retries a durable grant after a failed write or unknown profile',async()=>{
    const seed=fresh();seed.meta.screen='home';
    const s=await storeSession(seed),game=s.session,initial=game.state.profile.hintCredits;
    const request=(await game.beginReward('store-hint'))!;
    expect(request.store?.amount).toBe(1);
    const event={id:request.id,profileId:request.profileId,outcome:'earned' as const};
    await expect(game.acceptReward({...event,profileId:'wrong'},()=>true)).rejects.toThrow('Unmatched');
    s.fail(true);
    await expect(game.acceptReward(event,()=>true)).rejects.toThrow();
    expect(game.state.profile.hintCredits).toBe(initial);
    s.fail(false);
    const restored=await s.open();
    await restored.acceptReward(event,()=>true);
    expect(restored.state.profile.hintCredits).toBe(initial+1);
    const bad=structuredClone(restored.state);bad.ads.requests[request.id]!.request.store!.amount=10;
    expect(()=>decodeSave(bad)).toThrow('Invalid ad request');
    expect(restored.state.profile.coins).toBe(seed.profile.coins);
  });

  it('protects five wins and an existing 180-second deadline before adopting the 60-second cadence',async()=>{
    const {session}=await storeSession();
    await session.command({type:'PlaceFromTray',tokenId:'t0',cellId:2});
    const s=session.state,receipt=s.result!.id;
    s.profile.solvedIds=boards.slice(0,5).map(x=>x.puzzleId);
    s.career.modes.campaign.seconds=200;
    expect(canShowInterstitial(s)).toBe(false);
    s.profile.solvedIds=boards.slice(0,6).map(x=>x.puzzleId);
    s.ads.lastInterstitial=100;
    s.career.modes.campaign.seconds=279;
    expect(canShowInterstitial(s)).toBe(false);
    s.career.modes.campaign.seconds=280;
    expect(beginInterstitial(s,receipt)).toBe(true);
    expect(settleInterstitial(s,'stale','shown')).toBe(false);
    expect(settleInterstitial(s,receipt,'shown')).toBe(true);
    expect(s.ads.interstitialGate!.nextEligibleAtMs).toBe(340000);
    expect(s.ads.interstitialPolicy).toBe('p3-demo-60-v1');
    expect(canShowInterstitial(s)).toBe(false);
  });
});

it.skipIf(product.demoCommerce)('keeps new sheet credits unavailable outside demo while decoding installed receipts',async()=>{
  const {session}=await storeSession();
  expect(await session.beginReward('store-hint')).toBeNull();
  expect(await session.beginReward('store-coin')).toBeNull();
  const save:Save=structuredClone(session.state);
  save.ads.requests.old={request:{id:'old',kind:'store-coin',profileId:save.profile.id,store:{policy:'p3-demo-1',day:save.meta.effectiveDay,amount:10}},settlement:'earned'};
  expect(decodeSave(save).ads.requests.old).toEqual(save.ads.requests.old);
});
