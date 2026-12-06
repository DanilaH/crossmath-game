import {generatedDailyVersion,readDailyRecipe,registerDailyRecipe} from './generatedDailyRecord';
import type {DailyAssignment,DailyRecipe} from './generatedDailyRecord';

// Cold browser runs of the released worker took 51–148 ms. Allow headroom on slower devices.
export const dailyWorkerTimeoutMs=1_500;

function inWorker(day:string):Promise<DailyRecipe|null> {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./generatedDailyWorker.ts',import.meta.url),{type:'module'});
    let settled=false;
    const finish=(deliver:()=>void)=>{
      if(settled)return;
      settled=true;
      clearTimeout(timeout);
      worker.onmessage=worker.onerror=worker.onmessageerror=null;
      worker.terminate();
      deliver();
    };
    const fail=(reason:unknown)=>finish(()=>reject(reason));
    const timeout=setTimeout(()=>fail(Error('Daily generation worker timed out')),dailyWorkerTimeoutMs);
    worker.onmessage=(event:MessageEvent<DailyRecipe|null>)=>finish(()=>resolve(event.data));
    worker.onerror=event=>{event.preventDefault();fail(Error('Daily generation worker failed'));};
    worker.onmessageerror=()=>fail(Error('Unreadable Daily generation result'));
    try{worker.postMessage(day);}
    catch(error){fail(error);}
  });
}

export async function prepareGeneratedDaily(day:string,fallback:string):Promise<DailyAssignment> {
  let recipe:DailyRecipe|null;
  try { recipe=await inWorker(day); }
  catch {
    // Older runtimes use the same search and retry count as the worker.
    const {generateDailyRecipe}=await import('./generateDaily');
    recipe=generateDailyRecipe(day);
  }
  if(!recipe)return {puzzleId:fallback,calendarVersion:generatedDailyVersion};
  const {puzzleId}=readDailyRecipe(day,recipe);
  const assignment={puzzleId,calendarVersion:generatedDailyVersion,recipe};
  registerDailyRecipe(day,assignment);
  return assignment;
}
