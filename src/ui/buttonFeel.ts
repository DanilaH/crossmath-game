import {OwnedDomMotion} from '@danilah/mini-games-kit/feel';
interface Intent {node:HTMLElement;deferred:boolean;done:boolean;before:string;generation:number}
const semantic=new Set(['sort','undo','return','submit','apply-help','reveal','next','result-replay','retry','reload','replace-reload','ad-continue','ad-coins','ad-hint','win-bonus']);
/** Capture intent only. The existing click fence and handlers retain activation ownership. */
export class ButtonFeel {
 private motion=new OwnedDomMotion();private intent:Intent|undefined;private generation=0;
 private cancelledClick=false;
 private down:{id:number;x:number;y:number;node:HTMLElement;faces:HTMLElement[]}|undefined;
 private remove:(()=>void)[]=[];
 constructor(private readonly reduced:()=>boolean,private readonly cue:()=>void,private readonly canActivate:()=>boolean=()=>true){
  this.on('pointerdown',this.pointerDown);this.on('pointermove',this.pointerMove);this.on('pointerup',this.pointerUp);this.on('pointercancel',this.cancel);
  this.on('scroll',this.cancel);this.on('click',this.click);this.on('change',this.change);
  this.on('keydown',this.keyDown);this.on('keyup',this.keyUp);
 }
 private on<K extends keyof DocumentEventMap>(type:K,handler:(event:DocumentEventMap[K])=>void):void{document.addEventListener(type,handler,true);this.remove.push(()=>document.removeEventListener(type,handler,true));}
 private control(target:EventTarget|null):HTMLElement|undefined {
  if(!(target instanceof Element))return;
  const node=target.closest<HTMLElement>('button,summary,input[type=checkbox],select');
  if(!node||node.closest('#board,#tray')||node.matches(':disabled,[aria-disabled=true]')||node.closest('[inert]'))return;
  return node;
 }
 private faces(node:HTMLElement):HTMLElement[]{
  if(node.matches('input,select'))return [];
  // Wrap only anonymous text. Preserve named leaves, listeners and stable outer hitboxes.
  for(const child of [...node.childNodes])if(child.nodeType===Node.TEXT_NODE&&child.textContent?.trim()){
   const face=document.createElement('span');face.className='button-text-face';child.replaceWith(face);face.append(child);
  }
  return [...node.children].filter((n):n is HTMLElement=>n instanceof HTMLElement||n instanceof SVGElement) as HTMLElement[];
 }
 private press(node:HTMLElement,id:number,x=0,y=0):void {
  this.cancel();const faces=this.faces(node);this.down={id,x,y,node,faces};node.dataset.feelPressed='';
  if(!this.reduced())for(const face of faces)this.motion.animate(face,[{transform:'scale(1) translateY(0)'},{transform:`scale(${node.matches('.primary,.home-primary')?'.97':'.96'}) translateY(1px)`}],{duration:75,easing:'ease-out'});
  window.dispatchEvent(new CustomEvent('crossmath-button-feel',{detail:{phase:'down',id:node.id}}));
 }
 private release(animate:boolean):void {
  const down=this.down;if(!down)return;const current=down.faces.map(face=>getComputedStyle(face).transform);this.down=undefined;delete down.node.dataset.feelPressed;
  for(const [index,face] of down.faces.entries()){if(animate&&!this.reduced())this.motion.animate(face,[{transform:current[index]},{transform:'scale(1) translateY(0)'}],{duration:135,easing:'ease-out',fill:'none'},{fromCurrent:'always'});else this.motion.cancel(face);}
  window.dispatchEvent(new CustomEvent('crossmath-button-feel',{detail:{phase:animate?'up':'cancel',id:down.node.id}}));
 }
 private pointerDown=(e:PointerEvent):void=>{if(!e.isPrimary||e.button!==0){this.cancelledClick=true;this.cancel();return;}this.cancelledClick=false;const node=this.control(e.target);if(node)this.press(node,e.pointerId,e.clientX,e.clientY);};
 private pointerMove=(e:PointerEvent):void=>{if(this.down&&(e.pointerId!==this.down.id||Math.hypot(e.clientX-this.down.x,e.clientY-this.down.y)>12)){this.cancelledClick=true;this.cancel();}};
 private pointerUp=(e:PointerEvent):void=>{
  const down=this.down;if(down?.id!==e.pointerId)return;this.release(true);
  // The existing kit dock activates with .click() on this trusted pointerup.
  // Observe its intent; leave activation and its compatibility-click fence untouched.
  if(e.isTrusted&&e.isPrimary&&!this.cancelledClick&&this.canActivate()&&(e.pointerType==='touch'||e.pointerType==='pen')
   &&down.node.closest('.tools')&&this.control(document.elementFromPoint(e.clientX,e.clientY))===down.node)this.begin(down.node,e);
 };
 private cancel=():void=>{this.release(false);};
 private keyDown=(e:KeyboardEvent):void=>{if(!e.repeat&&(e.key===' '||e.key==='Enter')){const node=this.control(e.target);if(node)this.press(node,-1);}};
 private keyUp=(e:KeyboardEvent):void=>{if(e.key===' '||e.key==='Enter')this.release(true);};
 private signature():string{return document.body.innerHTML;}
 private begin(node:HTMLElement,event:Event):void {
  const intent:Intent={node,deferred:false,done:false,before:this.signature(),generation:this.generation};this.intent=intent;
  setTimeout(()=>{if(this.intent===intent)this.intent=undefined;if(!intent.deferred)this.accept(intent,!event.defaultPrevented&&this.signature()!==intent.before);},0);
 }
 private click=(e:MouseEvent):void=>{
  if(!e.isTrusted||!this.canActivate()||e.detail>0&&this.cancelledClick)return;const node=this.control(e.target);if(!node||node.matches('select,input'))return;
  this.begin(node,e);
 };
 private change=(e:Event):void=>{if(!e.isTrusted||!this.canActivate())return;const node=this.control(e.target);if(node?.matches('select,input'))this.begin(node,e);};
 /** Called synchronously by GameUi.run, including an inherited nested preview .click(). */
 defer():((accepted:boolean)=>void)|undefined {
  const intent=this.intent;if(!intent)return;intent.deferred=true;
  return accepted=>this.accept(intent,accepted);
 }
 private accept(intent:Intent,accepted:boolean):void {
  if(intent.done)return;intent.done=true;
  if(!accepted||intent.generation!==this.generation||semantic.has(intent.node.id)||intent.node.id.startsWith('ad-')||intent.node.closest('[data-cell],[data-token]'))return;
  this.cue();
 }
 suspend():void{++this.generation;this.cancel();this.motion.cancelAll();}
 dispose():void{this.suspend();for(const remove of this.remove)remove();}
}
