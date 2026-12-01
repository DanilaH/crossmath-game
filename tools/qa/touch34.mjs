// Independent inverse of the current touch contract, measured in the packaged page.
export async function pickupGeometry(page,start,legacy=false){
 return page.evaluate(({start,legacy})=>{
  const grid=document.querySelector('#board');
  const board=grid.getBoundingClientRect(),clip=grid.parentElement.getBoundingClientRect();
  const left=Math.max(0,board.left,clip.left),right=Math.min(innerWidth,board.right,clip.right);
  const top=Math.max(0,board.top,clip.top),bottom=Math.min(innerHeight,board.bottom,clip.bottom);
  const size=Math.min(grid.querySelector('.tile,.given').getBoundingClientRect().width,right-left,bottom-top);
  let y=bottom-size/2,floor=bottom,lowest;
  if(!legacy){
   const play=grid.closest('.play-area').getBoundingClientRect();
   const trayTop=document.querySelector('#traybox').getBoundingClientRect().top;
   const tileRows=[...grid.querySelectorAll('.tile,.given')].map(n=>n.getBoundingClientRect())
    .filter(r=>r.bottom>top&&r.top<bottom&&r.right>left&&r.left<right);
   lowest=Math.max(...tileRows.map(r=>Math.max(top,Math.min(bottom,r.top+r.height/2))));
   const pitch=parseFloat(grid.style.getPropertyValue('--step'));
   const limit=Math.min(innerHeight,play.bottom,trayTop-4);
   y=Math.max(top+size/2,Math.min(limit-size/2,lowest+.40*pitch));
   floor=Math.min(limit,Math.max(bottom,y+size/2));
  }
  const origin={x:Math.max(left+size/2,Math.min(right-size/2,start.x)),y};
  const gain=Math.min(2.8,Math.max(1.8,(y-top-size/2)/Math.max(80,start.y-top)));
  return {left,right,top,bottom:floor,size,origin,gain,lowest};
 },{start,legacy});
}
export async function fingerForGhost(page,point,start){
 const {origin,gain}=await pickupGeometry(page,start);
 return {x:start.x+point.x-origin.x,y:start.y+(point.y-origin.y)/gain};
}
