import {createHash} from 'node:crypto';
import {describe,expect,it,vi} from 'vitest';
import {generateDailyRecipe} from '../src/content/generateDaily';
import {dailyWorkerTimeoutMs,prepareGeneratedDaily} from '../src/content/prepareGeneratedDaily';
import type {DailyRecipe} from '../src/content/generatedDailyRecord';
import {dailyExceptions,generatedDailyStart,generatedDailyVersion,readDailyRecipe} from '../src/content/generatedDailyRecord';
import {GameSession} from '../src/app/session';
import {createSave,decodeSave} from '../src/app/model';
import {SaveRepository,SAVE_KEY} from '../src/app/saveRepository';
import {config,getPuzzle,routes} from '../src/content/catalog';
import {calendarPuzzle,dayFromIndex,generatedDailyFallback,usesGeneratedDaily} from '../src/meta/calendar';
import {countSolutions} from '../src/content/validator';
import {tokenValue} from '../src/core/types';

const cutover=Date.parse(generatedDailyStart)/86_400_000;
const ordinaryDay='2026-12-02',largeDay='2026-12-06';
const now=largeDay+'T12:00:00.000Z';

describe('seeded Daily content',()=>{
  it('covers a full year with unique grids and deterministic recipes in either order',()=>{
    const days=Array.from({length:365},(_,i)=>dayFromIndex(cutover+i));
    const special=[0,0,0];
    const masks=new Set<string>(),ids=new Set<string>();
    for(const day of days){
      const recipe=generateDailyRecipe(day);
      expect(recipe,day).not.toBeNull();
      const p=readDailyRecipe(day,recipe!);
      expect(countSolutions(p),day).toEqual({count:1,exhausted:false});
      const exceptions=dailyExceptions(day);
      special[exceptions]!++;
      expect(recipe!.values.filter(v=>v>120)).toHaveLength(exceptions);
      masks.add(recipe!.shape+':'+recipe!.holes.join(','));
      ids.add(p.puzzleId);
    }
    expect(special).toEqual([313,39,13]);
    expect(masks.size).toBe(365);
    expect(createHash('sha256').update([...ids].join('\n')).digest('hex'))
      .toBe('efc369523f7a8e3e9880692217b310cc18d2071d7fedbb03e6d2b9141126a1b3');
    for(const day of [...days.slice(0,30),'2028-02-29'].reverse()){
      const a=generateDailyRecipe(day);
      expect(a).toEqual(generateDailyRecipe(day));
      if(day!=='2028-02-29')expect(ids.has(readDailyRecipe(day,a!).puzzleId)).toBe(true);
    }
    expect(readDailyRecipe(ordinaryDay,generateDailyRecipe(ordinaryDay)!).puzzleId).toBe('cm-daily-v1-2026-12-02-9f0b0768');
    expect(readDailyRecipe(largeDay,generateDailyRecipe(largeDay)!).puzzleId).toBe('cm-daily-v1-2026-12-06-4f888df3');
  },20_000);

  it('expires a silent worker and ignores a late response without changing the recipe',async()=>{
    const worker={
      onmessage:null as ((message:{data:DailyRecipe|null})=>void)|null,
      onerror:null,onmessageerror:null,
      postMessage:vi.fn(),terminate:vi.fn(),
    };
    vi.stubGlobal('Worker',class {constructor(){return worker;}});
    vi.useFakeTimers();
    try{
      const pending=prepareGeneratedDaily(largeDay,generatedDailyFallback(largeDay));
      const late=worker.onmessage!;
      expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith(largeDay);
      await vi.advanceTimersByTimeAsync(dailyWorkerTimeoutMs-1);
      expect(worker.terminate).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      late({data:null});
      const recipe=generateDailyRecipe(largeDay)!;
      expect(await pending).toEqual({puzzleId:readDailyRecipe(largeDay,recipe).puzzleId,calendarVersion:generatedDailyVersion,recipe});
      expect(worker.terminate).toHaveBeenCalledTimes(1);
      expect([worker.onmessage,worker.onerror,worker.onmessageerror]).toEqual([null,null,null]);
      expect(vi.getTimerCount()).toBe(0);
      const empty=prepareGeneratedDaily(ordinaryDay,generatedDailyFallback(ordinaryDay));
      worker.onmessage!({data:null});
      expect(await empty).toEqual({puzzleId:generatedDailyFallback(ordinaryDay),calendarVersion:generatedDailyVersion});
      expect(worker.terminate).toHaveBeenCalledTimes(2);
      expect(vi.getTimerCount()).toBe(0);

    }finally{vi.useRealTimers();vi.unstubAllGlobals();}
  });

  it('rejects altered recipes and validates only the shared fallback',()=>{
    const day=largeDay,recipe=generateDailyRecipe(day)!;
    const save=createSave('daily',now,'UTC','campaign');
    save.meta.assignments[day]={puzzleId:readDailyRecipe(day,recipe).puzzleId,calendarVersion:generatedDailyVersion,recipe};
    expect(decodeSave(save).meta.assignments).toEqual(save.meta.assignments);
    const wrongIdentity=structuredClone(save);
    wrongIdentity.meta.assignments[day]!.puzzleId+='-wrong';
    expect(()=>decodeSave(wrongIdentity)).toThrow();
    const wrongCell=structuredClone(save);
    wrongCell.meta.assignments[day]!.recipe!.values[0]=201;
    expect(()=>decodeSave(wrongCell)).toThrow();
    const wrongDay=structuredClone(save);
    wrongDay.meta.assignments[ordinaryDay]=wrongDay.meta.assignments[day]!;
    expect(()=>decodeSave(wrongDay)).toThrow();
    save.meta.assignments[day]={puzzleId:generatedDailyFallback(day),calendarVersion:generatedDailyVersion};
    expect(decodeSave(save).meta.assignments).toEqual(save.meta.assignments);
    save.meta.assignments[day]!.puzzleId=generatedDailyFallback(ordinaryDay);
    expect(()=>decodeSave(save)).toThrow();
  });

  it.skipIf(!usesGeneratedDaily(largeDay))('pins existing dates and keeps generated games and rewards across reopen and retry',async()=>{
    const old='2026-12-05',initial=createSave('daily',now,'UTC','campaign');
    initial.meta.screen='calendar';
    initial.profile.solvedIds=routes.campaignSequence.slice(0,6);
    initial.meta.assignments[old]={puzzleId:calendarPuzzle(old),calendarVersion:'calendar-v3'};
    const storage=new Map([[SAVE_KEY,JSON.stringify(initial)]]);
    const repo=new SaveRepository({
      getItem:async key=>storage.get(key)??null,
      setItem:async (key,value)=>{storage.set(key,value);},
      removeItem:async key=>{storage.delete(key);},
    },()=>initial);
    let id=0;
    const loaded=async()=>new GameSession(await repo.load(),repo,()=>String(++id),()=>now);
    let game=await loaded();
    expect(await game.openDaily('2026-12-07')).toBe('unavailable');
    expect(await game.openDaily(old)).toBe('opened');
    expect(game.state.attempt.puzzleId).toBe(initial.meta.assignments[old]!.puzzleId);
    expect(await game.openDaily(largeDay)).toBe('opened');
    const onDay=structuredClone(game.state.meta.assignments[largeDay]!);
    const board=getPuzzle(onDay.puzzleId);
    const answer=onDay.recipe!.values;
    const play=async(cellId:number)=>{
      const held=Object.values(game.state.attempt.placements);
      const tokenId=game.state.attempt.trayOrder.find(t=>!held.includes(t)&&tokenValue(board,t)===answer[cellId])!;
      expect((await game.command({type:'PlaceFromTray',tokenId,cellId})).outcome).toBe('applied');
    };
    const [first,...rest]=onDay.recipe!.holes;
    await play(first!);
    const beforeReload=structuredClone(game.state.attempt);
    game=await loaded();
    expect(game.state.attempt).toEqual(beforeReload);
    expect(game.prepareHelp('reveal')).not.toBeNull();
    expect(game.prepareExplanation().outcome).toBe('ready');
    for(const cell of rest)await play(cell);
    expect(game.state.attempt.status).toBe('won');
    expect(game.state.result?.dailyCoins).toBe(config.dailyBonusCoins);
    const wallet=game.state.profile.coins;
    game=await loaded();
    expect(await game.openDaily(largeDay)).toBe('opened');
    expect(game.state.profile.coins).toBe(wallet);
    expect(game.state.meta.assignments[largeDay]).toEqual(onDay);
    expect(game.state.meta.assignments[old]).toEqual(initial.meta.assignments[old]);
  },20_000);
});
