import assert from 'node:assert/strict';
export async function scrollSettled(page,selector){
 await page.locator(selector).evaluate(async n=>{
  let previous=n.scrollTop,stable=0;
  for(let i=0;i<90&&stable<6;i++){
   await new Promise(requestAnimationFrame);
   const current=n.scrollTop;
   stable=Math.abs(current-previous)<.25?stable+1:0;previous=current;
  }
 });
}
export async function swipeScroll(page,selector,direction=1){
 const port=page.locator(selector),r=await port.boundingBox();
 assert.ok(r&&r.height>30,selector+' scrollport');
 const before=await port.evaluate(n=>n.scrollTop);
 const x=Math.round(r.x+Math.min(10,r.width/4)),y=Math.round(r.y+r.height*(direction>0?.82:.18)),end=Math.round(r.y+r.height*(direction>0?.18:.82));
 const client=await page.context().newCDPSession(page);
 try{
  await client.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
  for(let i=1;i<=10;i++){
   await client.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y+(end-y)*i/10}]});
   await page.waitForTimeout(24);
  }
  await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  await scrollSettled(page,selector);
 }finally{await client.detach();}
 return {before,after:await port.evaluate(n=>n.scrollTop)};
}
export async function reachBySwipe(page,selector,portSelector='#hub'){
 const target=page.locator(selector);await target.waitFor({state:'attached'});
 const moves=[];
 for(let i=0;i<=8;i++){
  const geometry=await target.evaluate((n,portSelector)=>{
   const r=n.getBoundingClientRect(),p=document.querySelector(portSelector).getBoundingClientRect();
   const hit=n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   return {full:r.top>=p.top-1&&r.bottom<=Math.min(p.bottom,innerHeight)+1&&r.left>=0&&r.right<=innerWidth+1,hit,dir:r.top<p.top?-1:1,r:r.toJSON(),p:p.toJSON()};
  },portSelector);
  if(geometry.full&&geometry.hit)return moves;
  assert.ok(i<8,JSON.stringify({selector,geometry,moves}));
  const move=await swipeScroll(page,portSelector,geometry.dir);
  moves.push(move);assert.ok(Math.abs(move.after-move.before)>.5,JSON.stringify({selector,geometry,moves}));
 }
 throw Error('Unreachable '+selector);
}
export async function reachTrayToken(page,selector){
 const token=page.locator(selector);
 for(let i=0;i<20;i++){
  const state=await token.evaluate(n=>{const r=n.getBoundingClientRect(),t=document.querySelector('#tray').getBoundingClientRect();
   return {hit:r.width>0&&r.height>0&&r.y>=t.y-1&&r.bottom<=t.bottom+1&&n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),above:r.y<t.y};});
  if(state.hit)return;
  const arrow=page.locator(state.above?'#tray-prev':'#tray-next');
  assert.ok(await arrow.isEnabled(),'Tray arrow cannot reach '+selector);
  await arrow.tap();await scrollSettled(page,'#tray');
 }
 throw Error('Token unreachable '+selector);
}
