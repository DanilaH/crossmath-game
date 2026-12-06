import {afterEach,describe,expect,it,vi} from 'vitest';
import {GameSession} from '../src/app/session';
import {SaveRepository} from '../src/app/saveRepository';
import {createSave,decodeSave} from '../src/app/model';
import {AndroidReview} from '../src/platform/androidReview';
import {recentPlaySeconds,recordReviewSession,reviewEligible,reviewMayPrepare} from '../src/platform/reviewPolicy';

const now='2026-12-02T12:00:00Z',at=Date.parse(now);
const process1='00000000-0000-4000-8000-000000000001',process2='00000000-0000-4000-8000-000000000002';
const lastMove={type:'PlaceFromTray',tokenId:'t0',cellId:2} as const;
let revision=0;

async function fixture(){
  const memory=new Map<string,string>();
  const seed=createSave('rv59',now,'UTC','first');
  recordReviewSession(seed,process1,320);
  recordReviewSession(seed,process1,10);
  const repo=new SaveRepository({
    getItem:async key=>memory.get(key)??null,
    setItem:async(key,value)=>{memory.set(key,value);},
    removeItem:async key=>{memory.delete(key);},
  },()=>seed);
  const newSession=async()=>new GameSession(await repo.load(),repo,()=>String(++revision),()=>now);
  expect((await repo.load()).meta.review?.sessions).toBe(1);
  const session=await newSession();
  session.reviewProcess=process2;
  recordReviewSession(session.state,process2,280);
  expect((await session.command(lastMove,280)).cue).toBe('win');
  return {session,repo,id:session.state.result!.id};
}

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();});
describe('RuStore review preparation and launch have separate durable budgets',()=>{
  it('does not count an idle foreground board or time spent before the first move',()=>{
    expect(recentPlaySeconds(100_000,150_000,10)).toBe(0);
    expect(recentPlaySeconds(100_000,105_000,15)).toBe(5);
    expect(recentPlaySeconds(100_000,135_000,10)).toBe(5);
  });
  it('counts distinct active sessions; a confirmed preparation only starts the preparation cooldown',async()=>{
    const {session,id,repo}=await fixture();
    expect(reviewMayPrepare(session.state,at)).toBe(true);
    expect(await session.updateReview(id,'prepare',at)).toBe(true);
    expect(await session.updateReview(id,'prepare',at)).toBe(false);
    expect((await repo.load()).meta.review).toMatchObject({sessions:2,prepareAt:at,launches:[]});
    expect(reviewEligible(session.state,at)).toBe(true);
    expect(await session.updateReview(id,'launch',at)).toBe(true);
    expect(await session.updateReview(id,'launch',at+1)).toBe(false);
    const later=at+30*86_400_000;
    expect(await session.updateReview(id,'launch',later)).toBe(true);
    expect(reviewEligible(decodeSave(session.state),later+30*86_400_000)).toBe(false);
  });

  it('reverses a proven unopened reservation and stops on a real exists outcome',async()=>{
    const {session,id}=await fixture();
    await session.updateReview(id,'prepare',at);
    await session.updateReview(id,'launch',at);
    await session.navigate('home');
    expect(await session.updateReview(id,'cancel',at-1)).toBe(false);
    expect(await session.updateReview(id,'cancel',at)).toBe(true);
    expect(await session.updateReview(id,'exists',at)).toBe(true);
    expect(reviewEligible(session.state,at)).toBe(false);
  });

  it('does not open an SDK window for an old result after prepare was interrupted',async()=>{
    const {session,id}=await fixture();
    let safe=true,complete!:(value:{status:'ready';token:string})=>void;
    const launch=vi.fn(async()=>({status:'finished',dispatched:true} as const)),block=vi.fn();
    const review=new AndroidReview(session,{
      configuration:async()=>({available:true,process:process2}),
      prepare:()=>new Promise(resolve=>{complete=resolve;}),
      launch,status:async()=>({pending:true}),
    },()=>safe,block);
    vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>setTimeout(()=>fn(performance.now()),0));
    review.won(id);review.consider();
    await vi.waitFor(()=>expect(complete).toBeDefined());
    safe=false;complete({status:'ready',token:'prepared'});
    await vi.waitFor(()=>expect(session.state.meta.review?.prepareAt).toBeDefined());
    expect(launch).not.toHaveBeenCalled();
    expect(block).not.toHaveBeenCalled();
    expect(session.state.meta.review?.launches).toEqual([]);
    review.dispose();
  });

  it('holds the UI until native confirms the launch window is gone after a lost bridge reply',async()=>{
    const {session,id}=await fixture();
    const block=vi.fn();
    const status=vi.fn().mockResolvedValueOnce({pending:true}).mockResolvedValue({status:'unknown',dispatched:true});
    const review=new AndroidReview(session,{
      configuration:async()=>({available:true,process:process2}),
      prepare:async()=>({status:'ready',token:'prepared'}),
      launch:()=>new Promise(()=>{}),
      status,
    },()=>true,block);
    vi.useFakeTimers();
    vi.setSystemTime(at);
    vi.stubGlobal('requestAnimationFrame',(fn:FrameRequestCallback)=>setTimeout(()=>fn(performance.now()),0));
    review.won(id);review.consider();
    await vi.advanceTimersByTimeAsync(5);
    expect(block.mock.calls).toEqual([[true]]);
    await vi.advanceTimersByTimeAsync(32_000);
    expect(status).toHaveBeenCalledTimes(1);
    expect(block.mock.calls).toEqual([[true]]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(block.mock.calls).toEqual([[true],[false]]);
    expect(session.state.meta.review?.launches).toHaveLength(1);
    review.dispose();
  });
});
