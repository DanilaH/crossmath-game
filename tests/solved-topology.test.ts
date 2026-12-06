import {describe,expect,it} from 'vitest';
import type {EquationState,Puzzle} from '../src/core/types';
import {paintMs,solvedTopology} from '../src/ui/solvedTopology';

const grid=[
  [[0,2],[2,2],[4,2]], [[2,0],[2,2],[2,4]], [[4,2],[4,4],[4,6]],
  [[4,6],[6,6],[8,6]], [[0,8],[2,8],[4,8]],
] as const;
const coordinates=[...new Set(grid.flat().map(cell=>cell.join(',')))];
const cells=coordinates.map((position,id)=>{
  const [x,y]=position.split(',').map(Number);
  return {id,x:x!,y:y!};
});
const equations=grid.map(line=>({
  op:'+' as const,cells:line.map(cell=>coordinates.indexOf(cell.join(','))) as [number,number,number],
}));
const board:Puzzle={puzzleId:'topology',contentVersion:1,rulesetVersion:'test',width:9,height:9,cells,equations,
  tray:[],difficulty:'easy',campaignPosition:1,decisionTags:[]};
const topology=solvedTopology(board);
const states=(...valid:number[]):EquationState[]=>equations.map((_,i)=>valid.includes(i)?'valid':'neutral');

describe('solved square projection',()=>{
  it('runs a single front from the placed endpoint across numbers and signs',()=>{
    const wave=topology.wave(states(),states(0),[0]);
    expect([...wave.steps]).toEqual([['0,2',0],['1,2',45],['2,2',90],['3,2',135],['4,2',180]]);
    expect(wave.components[0]?.endsAt).toBe(180+paintMs);
  });

  it('branches in both directions from a still-painted center',()=>{
    const wave=topology.wave(states(0),states(0,1,4),[4]);
    expect(wave.steps.get('2,1')).toBe(45);
    expect(wave.steps.get('2,3')).toBe(45);
    expect(wave.steps.get('2,0')).toBe(90);
    expect(wave.steps.get('2,4')).toBe(90);
    expect(wave.steps.has('2,2')).toBe(false);
    expect(wave.components.map(component=>component.squares.size)).toEqual([9,5]);
    expect(wave.components[0]!.mass).toBeGreaterThan(wave.components[1]!.mass);
  });

  it('does not double-paint colliding fronts and includes both sides of a joined area',()=>{
    const wave=topology.wave(states(1,2,3,4),states(0,1,2,3,4),[0]);
    expect([...wave.steps].sort()).toEqual([['0,2',90],['1,2',45],['3,2',45]]);
    expect(wave.components).toHaveLength(1);
    expect(wave.components[0]!.squares.size).toBe(17);
    expect(wave.components[0]!.squares.has('0,8')).toBe(false);
  });

  it('handles two new axes in one move and a crossing invalidated on the same commit',()=>{
    const both=topology.wave(states(),states(0,1),[1]);
    expect(both.steps.size).toBe(9);
    expect(both.steps.get('2,2')).toBe(0);
    expect(both.components).toHaveLength(1);
    const invalid:EquationState[]=['invalid','valid','neutral','neutral','neutral'];
    const switched=topology.wave(states(0),invalid,[3]);
    expect(switched.steps.get('2,0')).toBe(0);
    expect(topology.painted(invalid).has('2,2')).toBe(true);
    expect(topology.painted(invalid).has('1,2')).toBe(false);
    expect(topology.wave(invalid,invalid,[]).components).toEqual([]);
    expect(topology.painted([]).size).toBe(0);
  });
});
