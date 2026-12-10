import {parsePuzzle} from '../content/validator';
import type {Puzzle} from '../core/types';

/** Reuse the production topology validator. The larger value range is laboratory-only. */
export function parseWideLabPuzzle(input:unknown):Puzzle {
  const p=input as Puzzle;
  const kind=p&&typeof p.puzzleId==='string'&&p.puzzleId.match(/^cm-lab-wide-(expert|daily)-([12])-\d{2}$/);
  if(!kind||p.contentVersion!==4||p.difficulty!=='expert'||p.bucket!==(kind[1]==='daily'?'daily':'hell-short')
    ||!Array.isArray(p.cells)||!Array.isArray(p.tray)||!Array.isArray(p.equations)
    ||p.equations.length<(kind[1]==='daily'?15:16)||p.tray.length<(kind[1]==='daily'?16:18)){
    throw Error('Invalid large laboratory board');
  }
  const values=[...p.tray,...p.cells.filter(c=>c?.given!==undefined).map(c=>c.given!)];
  if(values.some(v=>!Number.isSafeInteger(v)||v<1||v>200)
    ||values.filter(v=>v>120).length!==Number(kind[2])){
    throw Error('Invalid laboratory values');
  }
  parsePuzzle({...p,puzzleId:'cm-own-04-9999',
    cells:p.cells.map(c=>c?.given!==undefined?{...c,given:Math.min(c.given,99)}:c),
    tray:p.tray.map(v=>Math.min(v,99))});
  return p;
}
