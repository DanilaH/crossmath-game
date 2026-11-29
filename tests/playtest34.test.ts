import {describe,it,expect} from 'vitest';
import {ghostCenter,resolveDragTarget,clipRect} from '../src/ui/dragTarget';
import {equationTints} from '../src/ui/equationTint';
import {createAttempt,applyCommand} from '../src/core/engine';
import {getPuzzle,boards,referenceBoards,additionalBoards} from '../src/content/catalog';
import {assertInventory} from '../src/core/types';
import type {Puzzle} from '../src/core/types';
const bounds={left:0,top:0,right:390,bottom:844};
const box=(x:number,y=100,size=20)=>({left:x-size/2,right:x+size/2,top:y-size/2,bottom:y+size/2});
describe('PT01 exact rendered-centre resolver',()=>{
 it('uses 44/65/88 CSS px, continuous reverse travel and direct mouse/pen',()=>{
  const start={x:100,y:500};
  for(const [up,lift] of [[0,44],[60,65],[126,88],[60,65],[0,44],[-60,44]]){
   const pointer={x:100,y:500-up!};expect(ghostCenter(pointer,start,'touch',48,bounds).y).toBeCloseTo(pointer.y-lift!);
  }
  for(const type of ['mouse','pen'])expect(ghostCenter(start,start,type,48,bounds)).toEqual(start);
  expect(ghostCenter({x:1,y:1},start,'touch',48,bounds)).toEqual({x:24,y:24});
 });
 it('clips for scrolling/insets/banner and uses the clamped rendered centre',()=>{
  const b=clipRect(bounds,{left:8,top:64,right:382,bottom:740})!;
  expect(ghostCenter({x:0,y:40},{x:100,y:500},'touch',20,b)).toEqual({x:18,y:74});
  expect(clipRect(box(100),{left:0,top:0,right:90,bottom:80})).toBeNull();
 });
 it('prioritizes interiors, stable IDs, radius threshold and neighbour hysteresis',()=>{
  const cells=[{id:2,rect:box(100),enabled:true},{id:1,rect:box(140),enabled:true}];
  expect(resolveDragTarget({x:100,y:100},cells,[],40)).toBe(2);
  expect(resolveDragTarget({x:120,y:100},cells,[],40)).toBe(1);
  expect(resolveDragTarget({x:120,y:100},cells,[],40,2)).toBe(2);
  expect(resolveDragTarget({x:125,y:100},cells,[],40,2)).toBe(1);
  expect(resolveDragTarget({x:69,y:100},cells,[],40)).toBeUndefined();
  expect(resolveDragTarget({x:72,y:100},cells,[],40)).toBe(2);
  expect(resolveDragTarget({x:116,y:100},[cells[0]!],[],20,2)).toBe(2);
  expect(resolveDragTarget({x:118,y:100},[cells[0]!],[],20,2)).toBeUndefined();
 });
 it('never captures fixed/operator/disabled zones or hidden clipped cells',()=>{
  const cells=[{id:2,rect:box(100),enabled:true},{id:1,rect:box(140),enabled:false}];
  expect(resolveDragTarget({x:120,y:100},cells,[box(120)],40,2)).toBeUndefined();
  expect(resolveDragTarget({x:140,y:100},cells,[],40,2)).toBeUndefined();
  expect(resolveDragTarget({x:140,y:100},[],[],40)).toBeUndefined();
  const grid=Array.from({length:25},(_,id)=>({id,enabled:true,rect:box(20+(id%5)*40,20+Math.floor(id/5)*40)}));
  for(const cell of grid)expect(resolveDragTarget({x:(cell.rect.left+cell.rect.right)/2,y:(cell.rect.top+cell.rect.bottom)/2},grid,[],20)).toBe(cell.id);
 });
});
describe('PT11 packed stable physical IDs',()=>{
 const p={...getPuzzle('cm-own-01-007'),tray:[9,7,2,6,2]} as Puzzle;
 it('sorts only unplaced IDs, appends placed IDs, and restores exact Undo',()=>{
  const a=createAttempt(p,'sort');a.placements={'0':'t1','1':'t3'};
  const b=applyCommand(p,a,{type:'SortTray',commandId:'sort',expectedRevision:0});
  expect(b.state.trayOrder).toEqual(['t2','t4','t0','t1','t3']);expect(b.state.placements).toEqual(a.placements);
  expect(applyCommand(p,b.state,{type:'SortTray',commandId:'again',expectedRevision:1}).outcome).toBe('no_change');
  expect(applyCommand(p,b.state,{type:'ReturnToTray',cellId:0,commandId:'return',expectedRevision:1}).state.placements).toEqual({'1':'t3'});
  const undo=applyCommand(p,b.state,{type:'Undo',commandId:'undo',expectedRevision:1});expect(undo.state.trayOrder).toEqual(a.trayOrder);expect(undo.state.placements).toEqual(a.placements);
 });
 it('compacts ascending values with a hole and preserves equal-value order',()=>{
  const a=createAttempt(p,'sort');a.trayOrder=['t4','t1','t2','t0','t3'];a.placements={'0':'t1','1':'t3'};
  expect(applyCommand(p,a,{type:'SortTray',commandId:'s',expectedRevision:0}).state.trayOrder).toEqual(['t4','t2','t0','t1','t3']);
 });
 it('preserves inventory and exact layout through sort/Undo on all 605 boards',()=>{
  for(const p of [...boards,...referenceBoards,...additionalBoards]){
   const a=createAttempt(p,'all');const holes=p.cells.filter(c=>c.given===undefined);
   holes.slice(0,Math.floor(holes.length/2)).forEach((c,i)=>a.placements[c.id]='t'+i);
   const b=applyCommand(p,a,{type:'SortTray',commandId:'s',expectedRevision:0});assertInventory(p,b.state);
   if(b.outcome==='applied'){const c=applyCommand(p,b.state,{type:'Undo',commandId:'u',expectedRevision:1});expect(c.state.placements).toEqual(a.placements);expect(c.state.trayOrder).toEqual(a.trayOrder);}
  }
 });
});
describe('PT09 axis state from evaluate',()=>{
 const p=getPuzzle('cm-own-01-012');
 it('keeps each crossing axis, neutral on incomplete and concealed Endless',()=>{
  const a=createAttempt(p,'tint');for(const [cell,id] of [[0,'t0'],[1,'t1'],[3,'t2']] as const)a.placements[cell]=id;
  const t=equationTints(p,a),cross=p.cells.find(c=>p.equations.filter(e=>e.cells.includes(c.id)).length===2)!;
  expect(new Set(Object.values(t.get(cross.id)!))).toEqual(new Set(['valid','invalid']));
  a.mode='endless';expect([...equationTints(p,a).values()].every(x=>!Object.keys(x).length)).toBe(true);
  a.mode='daily';delete a.placements[3];expect(Object.values(equationTints(p,a).get(cross.id)!)).toContain('neutral');
 });
});
