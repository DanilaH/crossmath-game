import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {it,expect} from 'vitest';
import {parsePuzzle,countSolutions} from '../src/content/validator';
import {createAttempt,applyCommand,applyHelpLayout} from '../src/core/engine';
import {assertInventory,tokenValue,isSolved} from '../src/core/types';
import {prepareExplanation,verifyExplanation} from '../src/help/logic';
import {materializeHelp} from '../src/help/reveal';
import {boardShape} from '../src/content/freeIssuance';
import {boards,referenceBoards,additionalBoards} from '../src/content/catalog';
import type {Puzzle} from '../src/core/types';

const out='.test-output/content04';
const read=(n:string)=>JSON.parse(readFileSync(out+'/'+n,'utf8'));
const save=(n:string,v:unknown)=>{const raw=JSON.stringify(v,null,2)+'\n';writeFileSync(out+'/'+n,raw);return createHash('sha256').update(raw).digest('hex');};
function prove(p:Puzzle,answer:number[],prefix:boolean){
 let a=createAttempt(p,'content04-'+p.puzzleId);
 if(prefix){a.trayOrder.reverse();for(const cell of p.cells.filter(c=>c.given===undefined).filter((_,i)=>i%3===1)){
   const token=a.trayOrder.find(t=>tokenValue(p,t)===answer[cell.id]&&!Object.values(a.placements).includes(t));
   assert(token,'prefix inventory');const result=applyCommand(p,a,{type:'PlaceFromTray',cellId:cell.id,tokenId:token,commandId:'prefix-'+cell.id,expectedRevision:a.boardRevision});
   assert.equal(result.outcome,'applied');a=result.state;
 }}
 let n=0,nonDirect=0,advanced=0,maxUnits=0;
 while(a.status==='playing'){
  const snapshot=JSON.stringify(a),result=prepareExplanation(p,a); // production defaults, not increased budgets
  assert.equal(result.outcome,'ready');
  if(result.outcome!=='ready')throw Error('no plan');
  assert.equal(JSON.stringify(a),snapshot);
  assert(verifyExplanation(p,a,result.plan),'independent proof verifier');
  const step=result.plan.assignments[0];assert(step);assert.equal(result.plan.assignments.length,1);assert.equal(step.value,answer[step.cellId]);
  const layout=materializeHelp(p,a,result.plan);assert(layout);assertInventory(p,layout);
  for(const [id,token] of Object.entries(a.placements))assert.equal(layout.placements[id],token);
  if(!result.plan.rule.startsWith('direct_'))nonDirect++;
  if(['propagation','contradiction'].includes(result.plan.rule))advanced++;
  maxUnits=Math.max(maxUnits,result.proofSearchUnits??0);a=applyHelpLayout(p,a,layout,'content04-step-'+n++);assert(n<=p.tray.length);
 }
 assert(isSolved(p,a));
 return {steps:n,nonDirect,advanced,maxUnits};
}
it.runIf(process.env.CONTENT04_PILOT==='1')('admits the numeric-variety bank using actual production parser, independent count and default-budget Explain',()=>{
 const candidates=read('candidates.json') as unknown[],answers=read('candidateAnswers.json') as Record<string,{answer:number[]}>;
 const provenance=read('provenance.json') as Record<string,{group:string;stratum:string;template:string;one:boolean;directClass:boolean;newShape:boolean;cap:number;targetMax:number}>;
 const generation=read('generation.json') as {target:Record<string,number>;strata:Record<string,Record<string,number>>};const wanted=generation.target;
 const shapeLimit=wanted.daily===undefined?8:5;
 const old=new Map([...boards,...referenceBoards,...additionalBoards].map(p=>[p.puzzleId,p]));
 assert.equal(old.size,605);
 const rejected:unknown[]=[],passed:unknown[]=[],selected:Puzzle[]=[],selectedAnswers:Record<string,{answer:number[]}>= {},quota=new Map<string,number>(),shapes=new Map<string,number>();
 for(const raw of candidates){
  const id=(raw as {puzzleId:string}).puzzleId;
  try{
   const p=parsePuzzle(raw),answer=answers[id]!.answer,meta=provenance[id]!;
   assert(!old.has(id),'existing ID');assert.equal(answer.length,p.cells.length);
   assert.equal(answer.filter(v=>v===1).length,Number(meta.one));
   const template=old.get(meta.template);
   assert(template,'existing numeric template');
   const templateMax=Math.max(...template.tray,...template.cells.map(cell=>cell.given??0));
   assert.equal(meta.targetMax,Math.min(meta.cap,Math.ceil(.9*templateMax)));
   const maximum=Math.max(...answer);
   assert(maximum>=meta.targetMax&&maximum<=meta.cap,'template numeric range');
   assert.deepEqual([...p.tray].sort((a,b)=>a-b),p.cells.filter(c=>c.given===undefined).map(c=>answer[c.id]!).sort((a,b)=>a-b));
   for(const c of p.cells)if(c.given!==undefined)assert.equal(c.given,answer[c.id]);
   const equations=new Set<string>();
   for(const {cells,op} of p.equations){
    const [a,b,c]=cells.map(id=>answer[id]!) as [number,number,number];
    assert(({'+':a+b===c,'-':a-b===c,'*':a*b===c,'/':b*c===a})[op]);
    if(op==='*'||op==='/')assert(![a,b,c].includes(1));
    const operands=op==='+'||op==='*'?[Math.min(a,b),Math.max(a,b)]:[a,b];
    const key=[op,...operands,c].join(':');
    assert(!equations.has(key),'repeated arithmetic within a field');
    equations.add(key);
   }
   const unique=countSolutions(p);assert.deepEqual(unique,{count:1,exhausted:false},'runtime independent uniqueness');
   const empty=prove(p,answer,false),prefix=prove(p,answer,true);
   if(meta.directClass)assert.equal(empty.nonDirect,0,'direct class');else assert(empty.nonDirect>0,'non-direct class retained');
   passed.push({id,group:meta.group,one:meta.one,stratum:meta.stratum,newShape:meta.newShape,shape:boardShape(p),empty,prefix});
   const key=meta.group+':'+meta.stratum+':'+meta.one;const total=generation.strata[meta.group]![meta.stratum]!;const ones=Math.round(total*.2);const limit=meta.one?ones:total-ones;
   const sk=meta.group+':'+boardShape(p);if((quota.get(key)??0)>=limit||(shapes.get(sk)??0)>=shapeLimit)continue;
   quota.set(key,(quota.get(key)??0)+1);shapes.set(sk,(shapes.get(sk)??0)+1);selected.push(p);selectedAnswers[id]=answers[id]!;
  }catch(e){rejected.push({id,group:provenance[id]?.group,reason:String(e)});}
 }
 const summary=Object.entries(wanted).map(([g,target])=>{
  const ps=selected.filter(p=>provenance[p.puzzleId]!.group===g),values=ps.flatMap(p=>selectedAnswers[p.puzzleId]!.answer),ops=ps.flatMap(p=>p.equations.map(e=>e.op)),hist:Record<string,number>={};for(const v of values)hist[v]=(hist[v]??0)+1;
  return {group:g,target,strata:Object.fromEntries(Object.entries(generation.strata[g]!).map(([s,n])=>[s,{target:n,actual:ps.filter(p=>provenance[p.puzzleId]!.stratum===s).length}])),accepted:ps.length,oneBoards:ps.filter(p=>provenance[p.puzzleId]!.one).length,maxOne:Math.max(0,...ps.map(p=>selectedAnswers[p.puzzleId]!.answer.filter(v=>v===1).length)),shapes:new Set(ps.map(boardShape)).size,newShapeBoards:ps.filter(p=>provenance[p.puzzleId]!.newShape).length,operations:Object.fromEntries(['+','-','*','/'].map(op=>[op,ops.filter(v=>v===op).length])),histogram:hist};
 });
 // Deliver only fields which passed both independent solvers and both proof paths.
 const hashes={boards:save('boards.json',selected),answers:save('author_solutions.json',selectedAnswers)};
 const report={baseline:'14da569b 0.5.55',status:summary.every(x=>x.target===x.accepted&&x.oneBoards===x.target*.2&&Object.values(x.strata).every(s=>s.target===s.actual))?'PASS':'PARTIAL',generated:candidates.length,runtimeVerified:passed.length,admitted:selected.length,summary,hashes,rejected,passed};
 save('runtime-report.json',report);console.log(JSON.stringify({...report,passed:undefined,rejected:rejected.slice(0,12),rejectedCount:rejected.length}));
 expect(selected.length).toBe(Object.values(wanted).reduce((a,b)=>a+b,0));
 expect(summary.every(x=>x.oneBoards===x.target*.2&&x.maxOne<=1&&Object.values(x.strata).every(s=>s.target===s.actual))).toBe(true);
},300_000);
