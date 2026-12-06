/** Touch mapping and target resolution in CSS pixels. */
export interface Point {x:number;y:number}
export interface Rect {left:number;top:number;right:number;bottom:number}
export interface DragCell {id:number;rect:Rect;enabled:boolean}
export const contains=(r:Rect,p:Point):boolean=>p.x>=r.left&&p.x<=r.right&&p.y>=r.top&&p.y<=r.bottom;
export function clipRect(a:Rect,b:Rect):Rect|null{
 const r={left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)};
 return r.right>r.left&&r.bottom>r.top?r:null;
}
const clamp=(v:number,min:number,max:number):number=>Math.max(min,Math.min(max,v));
export function clampDragCenter(point:Point,size:number,bounds:Rect):Point {
 return {x:clamp(point.x,bounds.left+size/2,bounds.right-size/2),
   y:clamp(point.y,bounds.top+size/2,bounds.bottom-size/2)};
}
export interface TrayPickup { origin:Point; start:Point; gain:number; size:number; bounds:Rect; pitch:number }
export function trayPickup(start:Point,size:number,board:Rect,usable:Rect,trayTop:number,lowest:number,pitch:number):TrayPickup|null {
 const floor=Math.min(usable.bottom,trayTop-4);
 if(floor-board.top<size)return null;
 const originY=clamp(lowest+.40*pitch,board.top+size/2,floor-size/2);
 const bounds={...board,bottom:Math.min(floor,Math.max(board.bottom,originY+size/2))};
 const origin=clampDragCenter({x:start.x,y:originY},size,bounds);
 const required=origin.y-(bounds.top+size/2);
 const gain=clamp(required/Math.max(80,start.y-bounds.top),1.8,2.8);
 return {origin,start,gain,size,bounds,pitch};
}
// Integral of smoothstep: position and its derivative remain continuous.
export function horizontalDrag(delta:number,pitch:number,reach:number,span:number):number {
 const distance=Math.abs(delta),dead=pitch/2,ramp=Math.max(1,1.5*pitch);
 const extra=Math.max(0,distance-dead),t=Math.min(1,extra/ramp);
 const integral=ramp*(t*t*t-.5*t*t*t*t)+Math.max(0,extra-ramp);
 const gain=Math.max(0,Math.min(1,reach/Math.max(1,span)));
 return Math.sign(delta)*(distance+gain*integral);
}
export function trayDragCenter(pointer:Point,pickup:TrayPickup):Point {
 const {origin,start,gain,size,bounds,pitch}=pickup;
 const delta=pointer.x-start.x,left=origin.x-(bounds.left+size/2),right=bounds.right-size/2-origin.x;
 const dx=horizontalDrag(delta,pitch,delta<0?left:right,left+right);
 return clampDragCenter({x:origin.x+dx,y:origin.y+(pointer.y-start.y)*gain},size,bounds);
}
export function resolveDragTarget(point:Point,cells:readonly DragCell[],blocked:readonly Rect[],pitch:number,previous?:number,held?:number):number|undefined{
 if(held!==undefined&&cells.some(c=>c.enabled&&c.id===held))return held;
 if(blocked.some(r=>contains(r,point)))return;
 const radius=Math.min(.72*pitch,36);
 let best:DragCell|undefined,bestDistance=Infinity,bestInside=false,priorDistance=Infinity;
 for(const cell of cells){
  const inside=contains(cell.rect,point);
  if(!cell.enabled){if(inside)return;continue;}
  const distance=Math.hypot(point.x-(cell.rect.left+cell.rect.right)/2,point.y-(cell.rect.top+cell.rect.bottom)/2);
  if(cell.id===previous)priorDistance=distance;
  if(!inside&&(bestInside||distance>radius))continue;
  if(!best||(inside&&!bestInside)||distance<bestDistance||(distance===bestDistance&&cell.id<best.id)){
   best=cell;bestDistance=distance;bestInside=inside;
  }
 }
 if(priorDistance<=radius+3&&(!best||priorDistance-bestDistance<Math.max(3,.12*pitch)))return previous;
 return best?.id;
}
