/** PT01 candidate policy, CSS pixels; deliberately consumer-owned. */
export interface Point {x:number;y:number}
export interface Rect {left:number;top:number;right:number;bottom:number}
export interface DragCell {id:number;rect:Rect;enabled:boolean}
export const contains=(r:Rect,p:Point):boolean=>p.x>=r.left&&p.x<=r.right&&p.y>=r.top&&p.y<=r.bottom;
export function clipRect(a:Rect,b:Rect):Rect|null{
 const r={left:Math.max(a.left,b.left),top:Math.max(a.top,b.top),right:Math.min(a.right,b.right),bottom:Math.min(a.bottom,b.bottom)};
 return r.right>r.left&&r.bottom>r.top?r:null;
}
export function ghostCenter(pointer:Point,start:Point,type:string,size:number,bounds:Rect):Point{
 const lift=type==='touch'?44+Math.max(0,Math.min(44,.35*(start.y-pointer.y))):0;
 const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v));
 return {x:clamp(pointer.x,bounds.left+size/2,bounds.right-size/2),y:clamp(pointer.y-lift,bounds.top+size/2,bounds.bottom-size/2)};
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
