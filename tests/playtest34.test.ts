import {describe,it,expect} from 'vitest';
import {clampDragCenter,resolveDragTarget,clipRect,trayDragCenter,trayPickup} from '../src/ui/dragTarget';
import {equationTints} from '../src/ui/equationTint';
import {createAttempt,applyCommand} from '../src/core/engine';
import {getPuzzle,boards,referenceBoards,additionalBoards} from '../src/content/catalog';
import {assertInventory} from '../src/core/types';
import type {Puzzle} from '../src/core/types';
const bounds={left:0,top:0,right:390,bottom:844};
const box=(x:number,y=100,size=20)=>({left:x-size/2,right:x+size/2,top:y-size/2,bottom:y+size/2});
describe('PT01 exact rendered-centre resolver',()=>{
 it('starts below the lowest drawn row, maps vertical travel absolutely and reverses exactly',()=>{
  const start={x:130,y:500},board={left:60,right:330,top:100,bottom:388};
  const pickup=trayPickup(start,32,board,bounds,440,372,40)!;
  expect(pickup.origin).toEqual({x:130,y:388});
  expect(pickup.gain).toBe(1.8);
  for(const delta of [0,-20,-60,-100,-60,0]){
   expect(trayDragCenter({x:142,y:500+delta},pickup)).toEqual({x:142,y:388+1.8*delta});
  }
  expect(trayDragCenter({x:999,y:0},pickup)).toEqual({x:314,y:116});
  expect(trayDragCenter({x:0,y:880},pickup)).toEqual({x:76,y:388});
  expect(trayPickup({x:120,y:165},32,board,bounds,440,372,40)?.gain).toBe(2.8);
 });
 it('measures the row instead of empty board padding and preserves a four-pixel tray gap',()=>{
  const board={left:10,right:310,top:160,bottom:280};
  const oneRow=trayPickup({x:190,y:330},40,board,bounds,310,188,40)!;
  expect(oneRow.origin.y).toBe(204);
  const tight=trayPickup({x:190,y:285},40,board,bounds,274,250,40)!;
  expect(tight.origin.y).toBe(250);
  expect(tight.bounds.bottom).toBe(270);
  expect(trayPickup({x:190,y:205},40,board,bounds,200,188,40)).toBeNull();
 });
 it('clips for scrolling/insets/banner and preserves direct pointers inside that geometry',()=>{
  const b=clipRect(bounds,{left:8,top:64,right:382,bottom:740})!;
  expect(clampDragCenter({x:0,y:40},20,b)).toEqual({x:18,y:74});
  expect(clampDragCenter({x:100,y:500},20,b)).toEqual({x:100,y:500});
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
describe('PT64 directional horizontal pickup',()=>{
 it('keeps the half-pitch fine zone, accelerates toward the far edge and reverses without drift',()=>{
  const board={left:30,right:360,top:100,bottom:388},size=30,pitch=40;
  const left=trayPickup({x:45,y:500},size,board,bounds,440,372,pitch)!;
  const right=trayPickup({x:345,y:500},size,board,bounds,440,372,pitch)!;
  for(const sign of [-1,1]){
   const p=sign>0?left:right;
   const x=(d:number)=>trayDragCenter({x:p.start.x+sign*d,y:p.start.y},p).x;
   for(const d of [0,1,10,20])expect(x(d)).toBe(p.origin.x+sign*d);
   expect(Math.abs(x(40)-p.origin.x)).toBeGreaterThan(40);
   expect(Math.abs(x(200)-p.origin.x)).toBeCloseTo(300,6);
   const stopped=x(100);x(150);expect(x(100)).toBe(stopped);
   expect(x(0)).toBe(p.origin.x);
   let last=0;
   for(let d=0;d<=300;d+=.5){
    const current=sign*(x(d)-p.origin.x);expect(current).toBeGreaterThanOrEqual(last-1e-9);expect(current).toBeLessThanOrEqual(300);last=current;
   }
  }
  const middle=trayPickup({x:90,y:500},size,board,bounds,440,372,pitch)!;
  const near=middle.origin.x-trayDragCenter({x:60,y:500},middle).x;
  const far=trayDragCenter({x:120,y:500},middle).x-middle.origin.x;
  expect(far).toBeGreaterThan(near);
  expect(near).toBeLessThan(31);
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
