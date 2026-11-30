// Independent inverse of the current touch contract, measured in the packaged page.
export async function pickupGeometry(page,start){
 return page.evaluate(start=>{
  const grid=document.querySelector('#board');
  const board=grid.getBoundingClientRect(),clip=grid.parentElement.getBoundingClientRect();
  const left=Math.max(0,board.left,clip.left),right=Math.min(innerWidth,board.right,clip.right);
  const top=Math.max(0,board.top,clip.top),bottom=Math.min(innerHeight,board.bottom,clip.bottom);
  const size=Math.min(grid.querySelector('.tile,.given').getBoundingClientRect().width,right-left,bottom-top);
  const origin={x:Math.max(left+size/2,Math.min(right-size/2,start.x)),y:bottom-size/2};
  const gain=Math.min(2.8,Math.max(1.8,(bottom-top-size)/Math.max(80,start.y-top)));
  return {left,right,top,bottom,size,origin,gain};
 },start);
}
export async function fingerForGhost(page,point,start){
 const {origin,gain}=await pickupGeometry(page,start);
 return {x:start.x+point.x-origin.x,y:start.y+(point.y-origin.y)/gain};
}
