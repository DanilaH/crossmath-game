import {calendarDayIndex,isCalendarDay} from '@danilah/mini-games-kit/core';
import {arithmetic} from '../core/types';
import type {Equation,Operator,Puzzle} from '../core/types';
import rawShapes from './generatedDailyShapes.json';

export const generatedDailyVersion='calendar-seed-v1';
export const generatedDailyStart='2026-12-02';
export interface DailyRecipe {shape:number; values:number[]; holes:number[]; ops:string}
export interface DailyAssignment {puzzleId:string;calendarVersion:string;recipe?:DailyRecipe}
interface Shape {id:string;width:number;height:number;cells:number[][];lines:number[][];holes:number}
export const dailyShapes:readonly Shape[]=rawShapes;
export const dailyOperators:readonly Operator[]=['+','-','*','/'];

export function dailyExceptions(day:string):number {
  const offset=calendarDayIndex(day)+4;
  if(offset%7!==0)return 0;
  return Math.floor(offset/7)%4===0?2:1;
}

export function dailySeed(text:string):number {
  let hash=2166136261;
  for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);
  return hash>>>0;
}

export function dailyRandom(seed:number):(limit:number)=>number {
  let state=seed;
  return limit=>{
    state=(state+0x6d2b79f5)|0;
    let v=Math.imul(state^(state>>>15),1|state);
    v=(v+Math.imul(v^(v>>>7),61|v))^v;
    return ((v^(v>>>14))>>>0)%limit;
  };
}

export function shuffleDaily<T>(source:readonly T[],pick:(limit:number)=>number):T[] {
  const shuffled=source.slice();
  for(let i=shuffled.length-1;i>0;i--){
    const j=pick(i+1);
    [shuffled[i],shuffled[j]]=[shuffled[j]!,shuffled[i]!];
  }
  return shuffled;
}

export function readDailyRecipe(day:string,recipe:DailyRecipe):Puzzle {
  if(!isCalendarDay(day)||day<generatedDailyStart||!recipe||!Number.isInteger(recipe.shape))throw Error('Invalid seeded Daily');
  const shape=dailyShapes[recipe.shape];
  if(!shape||!Array.isArray(recipe.values)||recipe.values.length!==shape.cells.length||
    recipe.values.some(v=>!Number.isInteger(v)||v<2||v>200)||
    !Array.isArray(recipe.holes)||recipe.holes.length!==shape.holes||
    recipe.holes.some((v,i)=>!Number.isInteger(v)||v<0||v>=shape.cells.length||i>0&&v<=recipe.holes[i-1]!)||
    typeof recipe.ops!=='string'||recipe.ops.length!==shape.lines.length)throw Error('Invalid seeded Daily recipe');
  const exceptions=dailyExceptions(day);
  if(exceptions&&(shape.lines.length<15||shape.holes<16))throw Error('Invalid large Daily shape');
  const holes=new Set(recipe.holes),products=new Set<number>();
  const equations=shape.lines.map((line,i):Equation=>{
    const op=recipe.ops[i] as Operator;
    const cells=line as unknown as Equation['cells'];
    const [a,b,c]=cells.map(index=>recipe.values[index]!) as [number,number,number];
    if(!dailyOperators.includes(op)||!arithmetic(op,a,b,c))throw Error('Invalid seeded Daily equation');
    if(op==='*'&&a>=11&&b>=11){
      const result=cells[2];
      if(a>15||b>15||c<=120||!holes.has(result)||shape.lines.filter(ids=>ids.includes(result)).length!==2)
        throw Error('Invalid large Daily product');
      products.add(result);
    }
    return {op,cells};
  });
  const heavy=equations.filter(e=>e.op==='*'&&e.cells.slice(0,2).every(index=>recipe.values[index]!>=11));
  if(heavy.length!==exceptions||products.size!==exceptions||
    new Set(heavy.flatMap(e=>e.cells)).size!==3*exceptions||
    recipe.values.some((v,i)=>v>120&&!products.has(i)))throw Error('Invalid Daily bounds');
  const fingerprint=dailySeed(JSON.stringify([recipe.shape,recipe.values,recipe.holes,recipe.ops])).toString(16).padStart(8,'0');
  return {
    puzzleId:'cm-daily-v1-'+day+'-'+fingerprint,contentVersion:5,rulesetVersion:'cm-integer-1',
    width:shape.width,height:shape.height,cells:shape.cells.map(([x,y],id)=>holes.has(id)?{id,x:x!,y:y!}:{id,x:x!,y:y!,given:recipe.values[id]!}),
    equations,tray:shuffleDaily(recipe.holes.map(id=>recipe.values[id]!),dailyRandom(dailySeed('tray/v1/'+day))),
    difficulty:'standard',bucket:'daily',campaignPosition:1,decisionTags:[generatedDailyVersion],
  };
}

const admitted=new Map<string,{key:string;puzzle:Puzzle;answer:readonly number[]}>();

export function registerDailyRecipe(day:string,assignment:DailyAssignment):void {
  const recipe=assignment.recipe;
  if(!recipe)throw Error('Missing seeded Daily recipe');
  const key=JSON.stringify([day,recipe.shape,recipe.values,recipe.holes,recipe.ops]);
  const existing=admitted.get(assignment.puzzleId);
  if(existing){
    if(existing.key!==key)throw Error('Conflicting seeded Daily recipe');
    return;
  }
  const puzzle=readDailyRecipe(day,recipe);
  if(assignment.puzzleId!==puzzle.puzzleId)throw Error('Unexpected seeded Daily identity');
  admitted.set(puzzle.puzzleId,{key,puzzle,answer:recipe.values.slice()});
}

export const generatedDailyPuzzle=(id:string)=>admitted.get(id)?.puzzle;
export const generatedDailyAnswer=(id:string)=>admitted.get(id)?.answer;
