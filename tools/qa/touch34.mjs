// Independent inverse of the current touch contract, measured in the packaged page.
export async function pickupGeometry(page,start,legacy=false){
 return page.evaluate(({start,legacy})=>{
  const grid=document.querySelector('#board');
  const board=grid.getBoundingClientRect(),clip=grid.parentElement.getBoundingClientRect();
  const left=Math.max(0,board.left,clip.left),right=Math.min(innerWidth,board.right,clip.right);
  const top=Math.max(0,board.top,clip.top),bottom=Math.min(innerHeight,board.bottom,clip.bottom);
  const size=Math.min(grid.querySelector('.tile,.given').getBoundingClientRect().width,right-left,bottom-top);
  const pitch=parseFloat(grid.style.getPropertyValue('--step'));
  let y=bottom-size/2,floor=bottom,lowest;
  if(!legacy){
   const play=grid.closest('.play-area').getBoundingClientRect();
   const trayTop=document.querySelector('#traybox').getBoundingClientRect().top;
   const tileRows=[...grid.querySelectorAll('.tile,.given')].map(n=>n.getBoundingClientRect())
    .filter(r=>r.bottom>top&&r.top<bottom&&r.right>left&&r.left<right);
   lowest=Math.max(...tileRows.map(r=>Math.max(top,Math.min(bottom,r.top+r.height/2))));
   const limit=Math.min(innerHeight,play.bottom,trayTop-4);
   y=Math.max(top+size/2,Math.min(limit-size/2,lowest+.40*pitch));
   floor=Math.min(limit,Math.max(bottom,y+size/2));
  }
  const origin={x:Math.max(left+size/2,Math.min(right-size/2,start.x)),y};
  const gain=Math.min(2.8,Math.max(1.8,(y-top-size/2)/Math.max(80,start.y-top)));
  return {left,right,top,bottom:floor,size,origin,gain,lowest,pitch,legacy};
 },{start,legacy});
}
// Independent inverse of the documented integral of the directional gain.
export function fingerForTarget(point,start,g,legacyHorizontal=g.legacy){
 const {origin,gain,pitch,size,left,right}=g;
 const displacement=point.x-origin.x,sign=Math.sign(displacement);
 const reach=sign<0?origin.x-left-size/2:right-size/2-origin.x;
 const span=right-left-size,dead=pitch/2,ramp=Math.max(1,1.5*pitch);
 let distance=Math.abs(displacement);
 if(!legacyHorizontal&&distance>dead){
  const project=d=>{
   const extra=Math.max(0,d-dead),fraction=Math.min(1,extra/ramp);
   const area=ramp*(fraction**3-fraction**4/2)+Math.max(0,extra-ramp);
   return d+Math.max(0,Math.min(1,reach/Math.max(1,span)))*area;
  };
  let low=0,high=distance;
  for(let i=0;i<32;i++){const mid=(low+high)/2;if(project(mid)<distance)low=mid;else high=mid;}
  distance=high;
 }
 return {x:start.x+sign*distance,y:start.y+(point.y-origin.y)/gain};
}
export async function fingerForGhost(page,point,start){
 return fingerForTarget(point,start,await pickupGeometry(page,start));
}
