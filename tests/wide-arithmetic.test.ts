import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {it} from 'vitest';
import {countSolutions} from '../src/content/validator';
import {applyCommand,applyHelpLayout,createAttempt} from '../src/core/engine';
import {isSolved,tokenValue} from '../src/core/types';
import type {Puzzle} from '../src/core/types';
import {prepareExplanation,verifyExplanation} from '../src/help/logic';
import {materializeHelp} from '../src/help/reveal';
import {parseWideLabPuzzle} from '../src/lab/widePuzzle';

const source='docs/experiments/wide-arithmetic';
const output='.test-output/wide-arithmetic';
const quotas=new Map([['expert-1',4],['expert-2',2],['daily-1',4],['daily-2',2]]);
const read=(path:string)=>JSON.parse(readFileSync(path,'utf8'));

function prove(p:Puzzle,answer:number[],prefix:boolean){
  let a=createAttempt(p,'wide-'+p.puzzleId);
  if(prefix){
    for(const c of p.cells.filter(c=>c.given===undefined).filter((_,i)=>i%3===1)){
      const tokenId=a.trayOrder.find(t=>!Object.values(a.placements).includes(t)&&tokenValue(p,t)===answer[c.id]);
      assert(tokenId);
      const move=applyCommand(p,a,{type:'PlaceFromTray',tokenId,cellId:c.id,commandId:'prepare-'+c.id,expectedRevision:a.boardRevision});
      assert.equal(move.outcome,'applied');
      a=move.state;
    }
  }
  for(let i=0;a.status==='playing'&&i<p.tray.length;i++){
    const result=prepareExplanation(p,a);
    assert(result.outcome==='ready',`${prefix?'prefix':'empty'}: ${result.outcome}`);
    assert(verifyExplanation(p,a,result.plan));
    const expected=result.plan.assignments[0]!;
    assert.equal(expected.value,answer[expected.cellId]);
    const layout=materializeHelp(p,a,result.plan);
    assert(layout);
    a=applyHelpLayout(p,a,layout,'help-'+i);
  }
  assert(isSolved(p,a));
}

function certify(p:Puzzle,answer:number[]){
  assert.equal(p.cells.length,answer.length);
  const resultCells=new Set<number>();
  const special=p.equations.filter(({op,cells:[a,b]})=>op==='*'&&answer[a]!>=11&&answer[b]!>=11);
  assert([1,2].includes(special.length));
  assert.equal(special.length,Number(p.puzzleId.split('-').at(-2)));
  for(const {cells:[a,b,c]} of special){
    const product=answer[a]!*answer[b]!;
    assert.equal(product,answer[c]);
    assert(product>120&&product<=200);
    assert(p.equations.filter(e=>e.cells.includes(c)).length>1);
    assert.equal(p.cells[c]!.given,undefined);
    resultCells.add(c);
  }
  assert.equal(resultCells.size,special.length);
  assert(answer.every((n,i)=>Number.isSafeInteger(n)&&n>=1&&(n<=120||resultCells.has(i))&&n<=200));
  assert.deepEqual(countSolutions(p),{count:1,exhausted:false});
  prove(p,answer,false);
  prove(p,answer,true);
}

it('keeps large examples sparse and proves all released laboratory boards',()=>{
  const generate=process.env.WIDE_LAB_GENERATE==='1';
  const boards=read(generate?`${output}/candidates.json`:`${source}/boards.json`) as unknown[];
  const answers=read(generate?`${output}/candidate-answers.json`:`${source}/answers.json`) as Record<string,{answer:number[]}>;
  const selected:Puzzle[]=[],rejected:Record<string,string>={};
  const remaining=new Map(quotas);
  for(const raw of boards){
    const p=parseWideLabPuzzle(raw);
    try {certify(p,answers[p.puzzleId]!.answer);}
    catch(error){
      if(!generate)throw error;
      rejected[p.puzzleId]=String(error);
      continue;
    }
    const key=p.puzzleId.split('-').slice(-3,-1).join('-'),count=remaining.get(key)??0;
    if(count){
      selected.push(p);
      remaining.set(key,count-1);
    }
  }
  assert.deepEqual([...remaining.values()],[0,0,0,0],JSON.stringify(rejected));
  if(!generate)assert.equal(boards.length,selected.length);
  else {
    const result=Object.fromEntries(selected.map(p=>[p.puzzleId,answers[p.puzzleId]]));
    writeFileSync(`${source}/boards.json`,JSON.stringify(selected)+'\n');
    writeFileSync(`${source}/answers.json`,JSON.stringify(result)+'\n');
    writeFileSync(`${output}/admission.json`,JSON.stringify({input:boards.length,selected:selected.length,rejected},null,2)+'\n');
  }
},120_000);
