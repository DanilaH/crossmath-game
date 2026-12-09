import {Capacitor, registerPlugin} from '@capacitor/core';

type Color = readonly [number, number, number, number];
type Sample = (x:number,y:number)=>Color;
type Surface = {rect:DOMRect;color:Color;opacity:number};
type EdgePaint = {dark:boolean;top:string[];bottom:string[];left:string[];right:string[]};

const windowBridge = registerPlugin<{
  prepareDesk(options:{revision:number}):Promise<void>;
  paintDesk(options:EdgePaint&{revision:number}):Promise<void>;
  layout():Promise<{top:number;qa:boolean}>;
  qaTrace(options:{phase:string;detail:string}):Promise<void>;
}>('CrossmathWindow');
const supported=Capacitor.getPlatform()==='android'&&Capacitor.isPluginAvailable('CrossmathWindow');
let revision=Math.floor(performance.timeOrigin*1000);
let qa=false;
const startupMarks:{phase:string;detail:string}[]=[];
const sendQa=(entry:{phase:string;detail:string})=>void windowBridge.qaTrace(entry).catch(()=>undefined);
function nativeLayout(){
  return windowBridge.layout().then(layout=>{
    if(!layout)return;
    document.documentElement.toggleAttribute('data-native-top-inset',layout.top>0);
    qa=layout.qa;
    const marks=startupMarks.splice(0);
    if(qa)marks.forEach(sendQa);
  }).catch(()=>undefined);
}
export function markAndroidStartup(phase:string):void {
  if(!supported)return;
  const entry={phase,detail:'webMs='+Math.round(performance.now())};
  if(qa)sendQa(entry);else startupMarks.push(entry);
  if(phase==='startup')void nativeLayout();
}
export function androidWindowQaEnabled():boolean { return qa; }
export function traceAndroidWindow(phase:string,detail:unknown):void {
  if(qa)sendQa({phase,detail:JSON.stringify(detail)});
}
const samples = 33;
const clear:Color=[0,0,0,0];

function composite(under:Color, over:Color, opacity=1):Color {
  const alpha=over[3]*opacity;
  const result=alpha+under[3]*(1-alpha);
  if(!result)return clear;
  const channel=(i:0|1|2)=>(over[i]*alpha+under[i]*under[3]*(1-alpha))/result;
  return [channel(0),channel(1),channel(2),result];
}

function readSurface(node:Element|null, color:(value:string)=>Color):Surface|undefined {
  if(!node?.getClientRects().length)return;
  const style=getComputedStyle(node);
  if(style.visibility!=='visible'||Number(style.opacity)===0)return;
  return {rect:node.getBoundingClientRect(),color:color(style.backgroundColor),opacity:Number(style.opacity)};
}

function covers(rect:DOMRect,x:number,y:number):boolean {
  return x>=rect.left && x<rect.right && y>=rect.top && y<rect.bottom;
}

/** Sample the design surfaces only. Decorations, text, controls and SDK pixels aren't edge paint. */
export class AndroidWindowPaint {
  private frame:number|undefined;
  private last='';
  private lastLayout='';
  private reservedRevision=0;
  private preparingRevision=0;
  private readonly nativeInsetsObserver=supported?new MutationObserver(()=>this.request()):undefined;
  private readonly dialogs:HTMLDialogElement[]=[];
  private readonly enabled=supported;
  private readonly colors=new Map<string,Color>();
  private readonly pixel=this.enabled?Object.assign(document.createElement('canvas'),{width:1,height:1})
    .getContext('2d',{willReadFrequently:true}):null;

  constructor(){
    if(!this.enabled)return;
    this.nativeInsetsObserver?.observe(document.documentElement,{attributes:true,attributeFilter:['data-native-top-inset']});
    this.dialogs.push(...document.querySelectorAll<HTMLDialogElement>('dialog:modal'));
    window.addEventListener('resize',this.request);
    window.addEventListener('focus',this.resume);
    document.addEventListener('visibilitychange',this.resume);
  }

  mutations(records:MutationRecord[]):void {
    if(!this.enabled)return;
    for(const {target,attributeName,oldValue} of records){
      if(!(target instanceof HTMLDialogElement)||attributeName!=='open'||oldValue!==null)continue;
      const index=this.dialogs.indexOf(target);
      if(index>=0)this.dialogs.splice(index,1);
      this.dialogs.push(target);
    }
    this.flush();
  }

  request=():void=>{
    if(!this.enabled||this.frame!==undefined)return;
    this.frame=requestAnimationFrame(()=>{
      this.frame=undefined;
      this.paint();
    });
  };

  async prepare():Promise<void> {
    if(!this.enabled)return;
    const reserved=++revision;
    this.preparingRevision=reserved;
    try{
      await windowBridge.prepareDesk({revision:reserved});
      this.reservedRevision=Math.max(this.reservedRevision,reserved);
    }catch{/* An older native window bridge still paints after the DOM update. */}
    finally{if(this.preparingRevision===reserved)this.preparingRevision=0;}
  }

  coordinate(change:()=>void):void {
    if(!this.enabled){change();return;}
    void this.prepare().then(()=>{
      try{change();}
      finally{queueMicrotask(()=>this.flush());}
    });
  }

  flush():void {
    if(!this.enabled)return;
    if(this.frame!==undefined)cancelAnimationFrame(this.frame);
    this.frame=undefined;
    this.paint();
  }

  private readonly resume=()=>{
    if(document.hidden)return;
    this.last='';
    this.request();
  };

  dispose():void{
    this.nativeInsetsObserver?.disconnect();
    if(this.frame!==undefined)cancelAnimationFrame(this.frame);
    window.removeEventListener('resize',this.request);
    window.removeEventListener('focus',this.resume);
    document.removeEventListener('visibilitychange',this.resume);
  }

  private color=(value:string):Color=>{
    const existing=this.colors.get(value);
    if(existing)return existing;
    const pixel=this.pixel;
    if(!pixel)return clear;
    pixel.clearRect(0,0,1,1);
    pixel.fillStyle='transparent';
    pixel.fillStyle=value;
    pixel.fillRect(0,0,1,1);
    const [r,g,b,a]=pixel.getImageData(0,0,1,1).data;
    const color:Color=[r!,g!,b!,a!/255];
    this.colors.set(value,color);
    return color;
  };

  private scene(width:number,height:number):Sample {
    const body=getComputedStyle(document.body);
    const background=this.color(body.backgroundColor);
    const glow=body.backgroundImage.startsWith('radial-gradient(')?this.color(body.getPropertyValue('--desk-glow').trim()):clear;
    const root=document.documentElement.getBoundingClientRect();
    // These are the same tokens the CSS radial gradient consumes. Its canvas is anchored to the root box.
    const ratio=(name:string)=>parseFloat(body.getPropertyValue('--desk-glow-'+name))/100;
    const canvasWidth=root.width||width,canvasHeight=root.height||height;
    const originX=root.left+canvasWidth*ratio('x'),originY=root.top+canvasHeight*ratio('y');
    const radiusX=canvasWidth*ratio('rx'),radiusY=canvasHeight*ratio('ry'),fade=ratio('fade');
    const coversheet=readSurface(document.getElementById('startup'),this.color);
    const header=readSurface(document.getElementById('screen-header'),this.color);
    const tabs=readSurface(document.getElementById('root-tabs'),this.color);
    const resultDim=readSurface(document.getElementById('result-dim'),this.color);
    const resultPanel=readSurface(document.getElementById('result-surface'),this.color);
    const terminals=[header,tabs,resultDim,resultPanel,coversheet].filter((s):s is Surface=>s!==undefined);
    // Mutation records preserve top-layer insertion order even when dialog DOM order differs.
    for(let i=this.dialogs.length-1;i>=0;i--){
      if(!this.dialogs[i]!.matches('dialog:modal'))this.dialogs.splice(i,1);
    }
    const modals=this.dialogs.flatMap(dialog=>{
      const surface=readSurface(dialog,this.color);
      return surface?[{surface,backdrop:this.color(getComputedStyle(dialog,'::backdrop').backgroundColor)}]:[];
    });
    return (x,y)=>{
      const distance=glow[3]?Math.hypot((x-originX)/radiusX,(y-originY)/radiusY):fade;
      let color=composite(background,glow,Math.max(0,1-distance/fade));
      for(const layer of terminals){
        if(covers(layer.rect,x,y))color=composite(color,layer.color,layer.opacity);
      }
      for(const {surface,backdrop} of modals){
        color=composite(color,backdrop);
        if(covers(surface.rect,x,y))color=composite(color,surface.color,surface.opacity);
      }
      return color;
    };
  }

  private paint():void {
    const width=innerWidth,height=innerHeight;
    if(this.preparingRevision||!this.pixel||width<2||height<2)return;
    const scene=this.scene(width,height);
    const colors=(horizontal:boolean,edge:number)=>Array.from({length:samples},(_,i)=>{
      const along=.5+i*((horizontal?width:height)-1)/(samples-1);
      const [r,g,b]=horizontal?scene(along,edge):scene(edge,along);
      return '#'+[r,g,b].map(value=>Math.round(value).toString(16).padStart(2,'0')).join('');
    });
    const paint:EdgePaint={dark:document.body.classList.contains('dark'),top:colors(true,.5),bottom:colors(true,height-.5),
      left:colors(false,.5),right:colors(false,width-.5)};
    const key=JSON.stringify(paint);
    if(this.last!==key||this.reservedRevision){
      this.last=key;
      this.reservedRevision=0;
      const sent=++revision;
      document.documentElement.dataset.windowRevision=String(sent);
      void windowBridge.paintDesk({...paint,revision:sent}).catch(()=>{if(revision===sent)this.last='';});
    }
    if(qa){
      const bounds=(id:string)=>{
        const node=document.getElementById(id);
        if(!node?.getClientRects().length)return null;
        const {x,y,width,height}=node.getBoundingClientRect();return [x,y,width,height];
      };
      const layout={padding:getComputedStyle(document.getElementById('shell')!).padding,
        viewport:[width,height],header:bounds('screen-header'),back:bounds('home'),wallet:bounds('wallet'),pause:bounds('pause'),
        board:bounds('board'),tray:bounds('tray')};
      const signature=JSON.stringify(layout);
      if(this.lastLayout!==signature){
        this.lastLayout=signature;
        traceAndroidWindow('layout',{revision,...layout});
      }
    }
  }
}
