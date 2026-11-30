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
export interface TrayPickup { origin:Point; start:Point; gain:number; size:number; bounds:Rect }
export function trayPickup(start:Point,size:number,bounds:Rect):TrayPickup {
 const origin=clampDragCenter({x:start.x,y:bounds.bottom},size,bounds);
 const required=Math.max(0,bounds.bottom-bounds.top-size);
 const available=Math.max(80,start.y-bounds.top);
 return {origin,start,gain:clamp(required/available,1.8,2.8),size,bounds};
}
export function trayDragCenter(pointer:Point,pickup:TrayPickup):Point {
 const {origin,start,gain,size,bounds}=pickup;
 return clampDragCenter({x:origin.x+pointer.x-start.x,y:origin.y+(pointer.y-start.y)*gain},size,bounds);
}
export function resolveDragTarget(point:Point,cells:readonly DragCell[],blocked:readonly Rect[],pitch:number,previous?:number,held?:number):number|undefined{
 const allowed=cells.filter(c=>c.enabled);
 if(held!==undefined&&allowed.some(c=>c.id===held))return held;
 if(blocked.some(r=>contains(r,point))||cells.some(c=>!c.enabled&&contains(c.rect,point)))return;
 const distance=(c:DragCell)=>Math.hypot(point.x-(c.rect.left+c.rect.right)/2,point.y-(c.rect.top+c.rect.bottom)/2);
 const radius=Math.min(.72*pitch,36),inside=allowed.filter(c=>contains(c.rect,point));
 const candidates=(inside.length?inside:allowed.filter(c=>distance(c)<=radius)).sort((a,b)=>distance(a)-distance(b)||a.id-b.id);
 const prior=allowed.find(c=>c.id===previous);
 const best=candidates[0];if(!best)return prior&&distance(prior)<=radius+3?prior.id:undefined;
 if(prior&&prior.id!==best.id&&distance(prior)<=radius+3&&distance(prior)-distance(best)<Math.max(3,.12*pitch))return prior.id;
 return best.id;
}
