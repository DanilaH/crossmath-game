import type {EquationState,Puzzle} from '../core/types';

export const squareKey=(x:number,y:number):string=>`${x},${y}`;
export const paintMs=130;
const stepMs=45;
const lastStepMs=180;

interface EquationSquares {
  cells:readonly number[];
  squares:readonly string[];
  neighbors:readonly number[];
}

export interface SolvedWave {
  steps:ReadonlyMap<string,number>;
  components:readonly {squares:ReadonlySet<string>;mass:number;endsAt:number}[];
}

export function solvedTopology(puzzle:Puzzle) {
  const cells=new Map(puzzle.cells.map(cell=>[cell.id,squareKey(cell.x,cell.y)]));
  const footprint=puzzle.equations.map(eq=>{
    const [a,b,c]=eq.cells.map(id=>puzzle.cells.find(cell=>cell.id===id)!);
    return [cells.get(a!.id)!,squareKey((a!.x+b!.x)/2,(a!.y+b!.y)/2),cells.get(b!.id)!,
      squareKey((b!.x+c!.x)/2,(b!.y+c!.y)/2),cells.get(c!.id)!];
  });
  const equations:EquationSquares[]=puzzle.equations.map((eq,i)=>({
    cells:eq.cells,squares:footprint[i]!,
    neighbors:puzzle.equations.flatMap((other,j)=>i!==j&&eq.cells.some(id=>other.cells.includes(id))?[j]:[]),
  }));
  const total=new Set([...cells.values(),...footprint.flat()]).size;
  const painted=(states:readonly EquationState[])=>new Set(equations.flatMap((eq,i)=>states[i]==='valid'?eq.squares:[]));

  function wave(before:readonly EquationState[],after:readonly EquationState[],affected:readonly number[]):SolvedWave {
    const fresh=equations.flatMap((_,i)=>after[i]==='valid'&&before[i]!=='valid'?[i]:[]);
    const retained=painted(before.map((state,i)=>after[i]==='valid'?state:'neutral'));
    const touched=new Set<number>();
    const steps=new Map<string,number>();
    const components:SolvedWave['components'][number][]=[];
    const newEquations=new Set(fresh);
    for(const root of fresh){
      if(touched.has(root))continue;
      const group=[root];
      touched.add(root);
      for(const i of group)for(const neighbor of equations[i]!.neighbors){
        if(after[neighbor]!=='valid'||touched.has(neighbor))continue;
        touched.add(neighbor);
        group.push(neighbor);
      }
      const squares=new Set(group.flatMap(i=>equations[i]!.squares));
      const edges=new Map<string,Set<string>>();
      const sources=new Set<string>();
      for(const i of group){
        if(!newEquations.has(i))continue;
        const eq=equations[i]!;
        const anchors=eq.squares.filter(key=>retained.has(key));
        if(anchors.length)for(const key of anchors)sources.add(key);
        else {
          const cell=affected.find(id=>eq.cells.includes(id))??eq.cells[0]!;
          sources.add(cells.get(cell)!);
        }
        for(const [j,key] of eq.squares.entries()){
          const next=edges.get(key)??new Set<string>();
          if(j>0)next.add(eq.squares[j-1]!);
          if(j+1<eq.squares.length)next.add(eq.squares[j+1]!);
          edges.set(key,next);
        }
      }
      const distance=new Map([...sources].map(key=>[key,0]));
      const queue=[...sources];
      let endsAt=0;
      for(const key of queue){
        const depth=distance.get(key)!;
        if(!retained.has(key)){
          const delay=Math.min(lastStepMs,depth*stepMs);
          steps.set(key,delay);
          endsAt=Math.max(endsAt,delay+paintMs);
        }
        for(const next of edges.get(key)??[]){
          if(distance.has(next))continue;
          distance.set(next,depth+1);
          queue.push(next);
        }
      }
      components.push({squares,mass:squares.size/total,endsAt});
    }
    return {steps,components};
  }
  return {painted,wave};
}
