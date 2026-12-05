import type { Puzzle } from '../core/types';

/** Canonical numeric-cell locations modulo translation, rotation and reflection. */
export function canonicalBoardShape(puzzle: Pick<Puzzle, 'cells'>): string {
  const keys = Array.from({length:8},(_,transform)=>{
    const points = puzzle.cells.map(({x,y})=>{
      if (transform & 1) [x,y]=[y,x];
      return [transform & 2 ? -x : x, transform & 4 ? -y : y] as const;
    });
    const left=Math.min(...points.map(([x])=>x)),top=Math.min(...points.map(([,y])=>y));
    return points.map(([x,y])=>`${x-left},${y-top}`).sort().join(';');
  });
  return keys.sort()[0]!;
}
