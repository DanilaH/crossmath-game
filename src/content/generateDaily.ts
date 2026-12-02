import {applyCommand,createAttempt} from '../core/engine';
import {tokenValue} from '../core/types';
import type {Operator,Puzzle} from '../core/types';
import {prepareExplanation,verifyExplanation} from '../help/logic';
import {dailyExceptions,dailyOperators,dailyRandom,dailySeed,dailyShapes,readDailyRecipe,shuffleDaily} from './generatedDailyRecord';
import type {DailyRecipe} from './generatedDailyRecord';
import {countSolutions} from './validator';

type Row={values:[number,number,number];op:Operator;key:string};
type Pick=(limit:number)=>number;
const maxAttempts=48;
const catalogCap=200;
const ordinaryCap=120;

function row(op:Operator,a:number,b:number,c:number):Row {
  const pair=op==='+'||op==='*'?[Math.min(a,b),Math.max(a,b)]:[a,b];
  return {values:[a,b,c],op,key:op+pair.join(',')+','+c};
}

let rowIndex:Map<number,Row[]>|undefined;
const rowIndexKey=(slot:number,value:number)=>slot*(catalogCap+1)+value;
function indexedRows():Map<number,Row[]> {
  if(rowIndex)return rowIndex;
  const index=new Map<number,Row[]>();
  const add=(r:Row)=>{
    for(const [slot,n] of r.values.entries()){
      const key=rowIndexKey(slot,n),list=index.get(key);
      if(list)list.push(r);
      else index.set(key,[r]);
    }
  };
  for(let a=2;a<=catalogCap;a++){
    for(let b=2;a+b<=catalogCap;b++){
      add(row('+',a,b,a+b));
      add(row('-',a+b,a,b));
    }
    for(let b=2;a*b<=catalogCap;b++){
      if(a<11||b<11)add(row('*',a,b,a*b));
      add(row('/',a*b,a,b));
    }
  }
  return rowIndex=index;
}

const heavyRows:Row[]=[];
for(let a=11;a<=15;a++)for(let b=11;b<=15;b++)if(a*b<=catalogCap)heavyRows.push(row('*',a,b,a*b));

function hiddenCells(lines:number[][],size:number,total:number,forced:number[],pick:Pick):number[]|undefined {
  const other=shuffleDaily(Array.from({length:total},(_,i)=>i).filter(i=>!forced.includes(i)),pick);
  const hidden=[...forced,...other.slice(0,size-forced.length)].sort((a,b)=>a-b);
  const mask=new Set(hidden);
  return lines.some(line=>line.filter(cell=>mask.has(cell)).length===1)?hidden:undefined;
}

function numbers(lines:number[][],size:number,anchors:number[],degree:number[],pick:Pick):{values:number[];ops:string}|undefined {
  const values=Array<number>(size).fill(0),placed=Array<boolean>(lines.length).fill(false),ops=Array<Operator>(lines.length);
  const used=new Set<string>(),repeats=Array<number>(catalogCap+1).fill(0);
  const quota:Record<Operator,number>={'+':Math.floor(lines.length*.37),'-':0,'*':Math.max(anchors.length,Math.floor(lines.length*.19)),'/':Math.max(1,Math.floor(lines.length*.14))};
  quota['-']=lines.length-quota['+']-quota['*']-quota['/'];
  const repeatLimit=Math.max(2,Math.ceil(size*.12));
  function place(index:number,r:Row,fresh:number[]):void {
    for(const slot of fresh){values[lines[index]![slot]!]=r.values[slot]!;repeats[r.values[slot]!]=repeats[r.values[slot]!]!+1;}
    quota[r.op]--;placed[index]=true;ops[index]=r.op;used.add(r.key);
  }
  for(const anchor of anchors){
    const choices=heavyRows.filter(r=>!used.has(r.key)&&!values.includes(r.values[2]));
    place(anchor,choices[pick(choices.length)]!,[0,1,2]);
  }
  const index=indexedRows();
  let visits=0;
  function fill(left:number):boolean {
    if(!left)return true;
    if(++visits>220)return false;
    let selected=-1,priority=-1;
    for(const [i,line] of lines.entries())if(!placed[i]){
      const score=line.reduce((sum,c)=>sum+8*Number(values[c]!==0)+degree[c]!,0);
      if(score>priority){priority=score;selected=i;}
    }
    const cells=lines[selected]!,known=cells.map(c=>values[c]!);
    const fixed=known.findIndex(Boolean);
    const fresh=[0,1,2].filter(slot=>!known[slot]);
    if(fixed<0)return false;
    const options=(index.get(rowIndexKey(fixed,known[fixed]!))??[]).filter(r=>
      quota[r.op]>0&&!used.has(r.key)&&r.values.every((n,i)=>known[i]?known[i]===n:n<=ordinaryCap&&
        repeats[n]!+fresh.filter(slot=>r.values[slot]===n).length<=repeatLimit));
    const spread=shuffleDaily(options,pick).slice(0,24).map(r=>({
      r,score:fresh.reduce((sum,slot)=>sum+6*repeats[r.values[slot]!]!,0)+pick(12)-quota[r.op],
    })).sort((a,b)=>a.score-b.score);
    for(const {r} of spread.slice(0,12)){
      place(selected,r,fresh);
      if(fill(left-1))return true;
      for(const slot of fresh){values[cells[slot]!]=0;repeats[r.values[slot]!]=repeats[r.values[slot]!]!-1;}
      quota[r.op]++;placed[selected]=false;used.delete(r.key);
      if(visits>220)return false;
    }
    return false;
  }
  if(!anchors.length){
    const start=pick(lines.length), op=dailyOperators[pick(2)]!, selected=index.get(rowIndexKey(0,4+pick(35)))!.filter(r=>r.op===op&&r.values.every(n=>n<=ordinaryCap));
    place(start,selected[pick(selected.length)]!,[0,1,2]);
  }
  return fill(lines.length-Math.max(1,anchors.length))?{values,ops:ops.join('')}:undefined;
}

function hintsReachWin(puzzle:Puzzle):boolean {
  let attempt=createAttempt(puzzle,'generated-daily-proof','daily');
  for(let i=0;i<puzzle.tray.length&&attempt.status==='playing';i++){
    const step=prepareExplanation(puzzle,attempt);
    if(step.outcome!=='ready'||step.plan.returns.length||!verifyExplanation(puzzle,attempt,step.plan))return false;
    const assignment=step.plan.assignments[0]!;
    const used=Object.values(attempt.placements);
    const tokenId=attempt.trayOrder.find(id=>!used.includes(id)&&tokenValue(puzzle,id)===assignment.value);
    if(!tokenId)return false;
    const move=applyCommand(puzzle,attempt,{type:'PlaceFromTray',tokenId,cellId:assignment.cellId,
      commandId:'verify-'+i,expectedRevision:attempt.boardRevision});
    if(move.outcome!=='applied')return false;
    attempt=move.state;
  }
  return attempt.status==='won'&&attempt.lives===3;
}

export function generateDailyRecipe(day:string):DailyRecipe|null {
  const pick=dailyRandom(dailySeed('board/v1/'+day)),exceptions=dailyExceptions(day);
  const shapes=dailyShapes.map((shape,id)=>({shape,id})).filter(({shape})=>
    exceptions?shape.lines.length>=15&&shape.holes>=16:shape.lines.length<=15);
  for(let attempt=0;attempt<maxAttempts;attempt++){
    const {shape,id}=shapes[pick(shapes.length)]!;
    const degree=Array<number>(shape.cells.length).fill(0);
    for(const line of shape.lines)for(const cell of line)degree[cell]=degree[cell]!+1;
    const eligible=shuffleDaily(shape.lines.map((line,i)=>degree[line[2]!]===2?i:-1).filter(i=>i>=0),pick);
    const anchors:number[]=[];
    for(const i of eligible){
      if(anchors.length===exceptions)break;
      if(anchors.every(previous=>!shape.lines[i]!.some(cell=>shape.lines[previous]!.includes(cell))))anchors.push(i);
    }
    if(anchors.length!==exceptions)continue;
    const holes=hiddenCells(shape.lines,shape.holes,shape.cells.length,anchors.map(i=>shape.lines[i]![2]!),pick);
    if(!holes)continue;
    const assignment=numbers(shape.lines,shape.cells.length,anchors,degree,pick);
    if(!assignment||new Set(holes.map(i=>assignment.values[i])).size<holes.length*.67)continue;
    const recipe={shape:id,holes,...assignment};
    const puzzle=readDailyRecipe(day,recipe);
    const result=countSolutions(puzzle);
    if(!result.exhausted&&result.count===1&&hintsReachWin(puzzle))return recipe;
  }
  return null;
}
