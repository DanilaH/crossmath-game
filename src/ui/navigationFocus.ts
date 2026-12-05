/** Suppress the keyboard ring on scripted focus after a pointer action. */
let pointerInput=false;
let pointerFocus:HTMLElement|undefined;

document.addEventListener('pointerdown',()=>{pointerInput=true;},true);
document.addEventListener('keydown',()=>{
  pointerInput=false;
  if(pointerFocus)delete pointerFocus.dataset.pointerFocus;
  pointerFocus=undefined;
},true);

export function navigationFocus(target:HTMLElement|null|undefined,options:FocusOptions={preventScroll:true}):void {
  if(!target)return;
  if(pointerFocus)delete pointerFocus.dataset.pointerFocus;
  pointerFocus=pointerInput?target:undefined;
  if(pointerFocus){
    pointerFocus.dataset.pointerFocus='';
    target.addEventListener('blur',()=>{
      delete target.dataset.pointerFocus;
      if(pointerFocus===target)pointerFocus=undefined;
    },{once:true});
  }
  target.focus(options);
}
