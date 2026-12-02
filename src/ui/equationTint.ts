import {evaluate} from '../core/types';
import type {Attempt,EquationState,Puzzle} from '../core/types';
/** Evaluate is the sole authority; axes remain separate at shared cells. */
export function equationTints(p:Puzzle,a:Attempt,evaluated?:readonly EquationState[]):Map<number,{row?:EquationState;column?:EquationState}>{
 const result=new Map<number,{row?:EquationState;column?:EquationState}>(p.cells.map(c=>[c.id,{}]));
 if(a.mode==='endless'&&a.status!=='won')return result;
 const states=evaluated??evaluate(p,a);
 p.equations.forEach((eq,i)=>{const first=p.cells.find(c=>c.id===eq.cells[0])!,last=p.cells.find(c=>c.id===eq.cells[2])!;
  const axis=first.y===last.y?'row':'column';for(const id of eq.cells)result.get(id)![axis]=states[i]!;
 });return result;
}
