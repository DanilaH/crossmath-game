import {generatedDailyVersion,readDailyRecipe,registerDailyRecipe} from './generatedDailyRecord';
import type {DailyAssignment,DailyRecipe} from './generatedDailyRecord';

function inWorker(day:string):Promise<DailyRecipe|null> {
  return new Promise((resolve,reject)=>{
    const worker=new Worker(new URL('./generatedDailyWorker.ts',import.meta.url),{type:'module'});
    worker.onmessage=(event:MessageEvent<DailyRecipe|null>)=>{worker.terminate();resolve(event.data);};
    worker.onerror=event=>{worker.terminate();event.preventDefault();reject(Error('Daily generation worker failed'));};
    worker.onmessageerror=()=>{worker.terminate();reject(Error('Unreadable Daily generation result'));};
    worker.postMessage(day);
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
