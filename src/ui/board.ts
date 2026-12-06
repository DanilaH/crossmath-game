import { expressionSignature } from '../core/engine';
import { conflictText, localize, operatorGlyph } from './locale';
import type { Language } from './locale';
import { OwnedDomMotion,installTouchActivation } from '@danilah/mini-games-kit/feel';
import { cellValue, evaluate, tokenValue } from '../core/types';
import type { Attempt, BoardAction, EquationState, Puzzle } from '../core/types';
import type { Feedback } from './feedback';
import { moveIsCurrent } from './playFeedback';
import type { MoveFeedback } from './playFeedback';
import {clampDragCenter,clipRect,contains,resolveDragTarget,trayDragCenter,trayPickup} from './dragTarget';
import type {DragCell,Point,Rect,TrayPickup} from './dragTarget';
import {equationTints} from './equationTint';
import {paintMs,solvedTopology,squareKey} from './solvedTopology';
import type {SolvedWave} from './solvedTopology';

interface SolvedImpact {
  squares:ReadonlySet<string>;
  mass:number;
  at:number;
  victory:boolean;
}
const impactSpacingMs=85;
const impactSettleMs=105;
const victoryDurationMs=330;
const ordinaryVictoryDurationMs=245;
const victoryContact=.65;
const victoryLift=1.065;
const victoryEffectReach=.54;
const svgNamespace='http://www.w3.org/2000/svg';
const boardMarkerGutter=26;

type Source={kind:'token'|'cell';id:string};
type Target=Source|{kind:'return';id:string};
interface DragGeometry {
  watched: readonly {node:HTMLElement;rect:Rect}[];
  usable:Rect; screen:Rect; board:Rect|null; tray:Rect|null;
  grid:Rect; pitch:number; hit:number; face:number;
  targets?: {cells:readonly DragCell[];blocked:readonly Rect[]};
}
interface Gesture {
  pointer:number; source:Source; piece:HTMLElement; start:Point; point:Point;
  drag:boolean; revision:number; type:string; size:number;
  sourceRect:Rect; geometry:DragGeometry; pickup:TrayPickup|null; leftSource:boolean;
  target:number|undefined; center?:Point; frame:number|undefined;
}
interface PendingDrop {
  cell:number; revision:number; commandId:string; piece:HTMLElement;
  center:Point; size:number;
}
export const equationText=(p:Puzzle,a:Attempt,index:number):string=>{const eq=p.equations[index]!;const [left,right,result]=eq.cells.map(id=>cellValue(p,a,id)??'□');return `${left} ${operatorGlyph[eq.op]} ${right} = ${result}`;};
export class BoardView {
  private puzzle!:Puzzle;private attempt!:Attempt;private selected:Source|null=null;private gesture:Gesture|null=null;
  private readonly sortMotion=new OwnedDomMotion();
  private readonly motion=new OwnedDomMotion();private readonly cells=new Map<number,HTMLElement>();private signs:HTMLElement[][]=[];
  private signPoints:Point[]=[];
  private readonly cellEquations=new Map<number,number[]>();
  private equationLines: HTMLElement[] = [];
  private readonly solvedMotion=new OwnedDomMotion();
  private readonly victoryMotion=new OwnedDomMotion();
  private topology!:ReturnType<typeof solvedTopology>;
  private painted=new Set<string>();
  private evaluated:readonly EquationState[]=[];
  private readonly squarePaint=new Map<string,HTMLElement>();
  private readonly squareRecess=new Map<string,HTMLElement>();
  private readonly squareFaces=new Map<string,HTMLElement[]>();
  private impactTimer:ReturnType<typeof setTimeout>|undefined;
  private pendingImpacts:SolvedImpact[]=[];
  private lastImpactAt=-Infinity;
  private victoryImpact:{effect:SVGSVGElement;puffs:SVGGElement[];cracks:SVGGElement}|undefined;
  private victoryShadow:SVGSVGElement|undefined;
  private pending: PendingDrop | undefined;
  private hovered: HTMLElement|null=null;
  private paintedSelection:HTMLElement|undefined;
  private linkedSelection=new Set<number>();
  private pendingPlacement:HTMLElement|undefined;
  private lastFeedbackCommand: string | undefined;
  private consumedPointerClick = false;
  private freshErrors: number[] = [];
  private preferredAxis: 'row' | 'column' | undefined;
  private explanation='';private supportIndices:number[]=[];
  private hintedCell:number|undefined;
  private proofDetail='';
  private readonly why=document.querySelector<HTMLButtonElement>('#hint-why')!;
  private readonly proof=document.querySelector<HTMLElement>('#hint-proof')!;
  private tutorialTimer:ReturnType<typeof setTimeout>|null=null;private tutorialShown=false;
  private readonly boardScroll: HTMLElement;
  private readonly boardMore = document.querySelector<HTMLElement>('#board-more')!;
  private readonly playArea: HTMLElement;
  private readonly tools: HTMLElement;
  private readonly disposeToolTouch:()=>void;
  private readonly boardSize: ResizeObserver;
  private readonly trayViewport = document.querySelector<HTMLElement>('#traybox')!;
  private readonly trayNavigation = document.querySelector<HTMLElement>('#tray-nav')!;
  private readonly trayPrev = document.querySelector<HTMLButtonElement>('#tray-prev')!;
  private readonly trayNext = document.querySelector<HTMLButtonElement>('#tray-next')!;
  private readonly ghost=document.querySelector<HTMLElement>('#ghost')!;
  constructor(private readonly board:HTMLElement,private readonly tray:HTMLElement,private readonly note:HTMLElement,private readonly feedback:Feedback,
    private readonly disabled:()=>boolean,private readonly reduced:()=>boolean,
    private readonly action:(command:BoardAction,metadata:{commandId:string;expectedRevision:number})=>void,private readonly language:()=>Language){
    this.why.onclick=()=>{
      this.proof.hidden=!this.proof.hidden;
      this.why.setAttribute('aria-expanded',String(!this.proof.hidden));
    };
    this.boardScroll = board.closest<HTMLElement>('.board-scroll')!;
    this.boardScroll.style.setProperty('--board-marker-gutter',`${boardMarkerGutter}px`);
    this.playArea = board.closest<HTMLElement>('.play-area')!;
    this.tools = this.playArea.querySelector<HTMLElement>('.tools')!;
    this.disposeToolTouch=installTouchActivation(this.tools,{resolveButton:target=>target instanceof Element?target.closest<HTMLButtonElement>('button'):null});
    this.boardSize = new ResizeObserver(this.resize);
    for (const element of [this.playArea, this.boardScroll, this.board, this.note.parentElement!, this.trayViewport, this.tools]) {
      this.boardSize.observe(element);
    }
    this.tray.addEventListener('scroll', this.updateTrayButtons);
    this.boardScroll.addEventListener('scroll', this.updateBoardEdges, {passive:true});
    this.trayPrev.onclick = () => this.pageTray(-1);
    this.trayNext.onclick = () => this.pageTray(1);
    document.addEventListener('pointerdown',this.down);document.addEventListener('pointermove',this.move);document.addEventListener('pointerup',this.up);
    document.addEventListener('pointercancel',this.pointerCancel);document.addEventListener('lostpointercapture',this.pointerCancel);document.addEventListener('click',this.click,true);
    window.addEventListener('resize',this.windowResize);window.addEventListener('blur',this.blur);document.addEventListener('visibilitychange',this.visibility);document.addEventListener('scroll',this.scroll,true);
  }
  private t(ru:string,en:string):string {return localize(this.language(),ru,en);}
  get hasGesture():boolean{return this.gesture!==null;}
  get hasPendingDrop():boolean{return this.pending!==undefined;}
  update(puzzle: Puzzle, attempt: Attempt, move?: MoveFeedback): void {
    const before = this.attempt;
    const previousStates=this.evaluated;
    const sorting=move?.cue==='sort'&&moveIsCurrent(move,attempt)&&this.lastFeedbackCommand!==move.commandId;
    const positions=sorting&&!this.reduced()?new Map([...this.tray.querySelectorAll<HTMLElement>('[data-token]:not([hidden])')].map(e=>[e.dataset.token!,e.getBoundingClientRect()])):undefined;
    if(sorting||this.reduced())this.sortMotion.cancelAll();
    const changed = this.puzzle?.puzzleId !== puzzle.puzzleId || before.id !== attempt.id;
    this.puzzle = puzzle;
    this.attempt = attempt;
    if (changed) {
      this.clearPending();
      this.endPlacement();
      this.lastFeedbackCommand = undefined;
      this.cancel();
      this.selected = null;
      this.clearExplanation();
      this.tutorialShown = false;
      this.freshErrors = [];
      this.preferredAxis = undefined;
      this.build();
    }
    const moved = !changed && before.boardRevision !== attempt.boardRevision;
    if(changed||moved||before.status!==attempt.status)this.evaluated=this.equationStates(attempt);
    if (moved && attempt.mode !== 'endless') {
      this.freshErrors = this.evaluated.flatMap((state, index) =>
        state === 'invalid' && expressionSignature(puzzle,before,index) !== expressionSignature(puzzle,attempt,index) ? [index] : []);
    }
    if(changed||moved&&(!move||this.disabled()))this.applySolved(this.topology.painted(this.evaluated));
    this.render();
    if(sorting)this.tray.scrollTop=0;
    if(move?.cue==='return'&&moveIsCurrent(move,attempt)&&this.lastFeedbackCommand!==move.commandId){
      const returned=Object.values(move.before.placements).find(id=>!Object.values(attempt.placements).includes(id));
      const token=returned?this.tray.querySelector<HTMLElement>(`[data-token="${returned}"]`):null;
      if(token){const r=token.getBoundingClientRect(),view=this.tray.getBoundingClientRect();if(r.bottom>view.bottom)this.tray.scrollTop+=r.bottom-view.bottom;else if(r.top<view.top)this.tray.scrollTop+=r.top-view.top;
        if(!this.reduced())this.sortMotion.animate(token.firstElementChild,[{opacity:.5,translate:'0 -5px'},{opacity:1,translate:'0 0'}],{duration:140,easing:'ease-out'});}
    }
    this.updateTrayButtons();
    if (this.disabled()) return;
    const landing = this.pending;
    this.clearPending();
    if (changed || !move || !moveIsCurrent(move, attempt) || this.lastFeedbackCommand === move.commandId) return;
    this.lastFeedbackCommand = move.commandId;
    this.motion.cancelAll();
    if(positions)for(const piece of this.tray.querySelectorAll<HTMLElement>('[data-token]:not([hidden])')){
      const old=positions.get(piece.dataset.token!),now=piece.getBoundingClientRect();
      const visible=(r:DOMRect)=>r.top>=this.tray.getBoundingClientRect().top-1&&r.bottom<=this.tray.getBoundingClientRect().bottom+1;
      if(old&&visible(old)&&visible(now)&&(old.x!==now.x||old.y!==now.y))this.sortMotion.animate(piece.firstElementChild,[
        {translate:`${old.x-now.x}px ${old.y-now.y}px`},{translate:'0 0'},
      ],{duration:140,easing:'cubic-bezier(.2,.7,.3,1)'},{fromCurrent:'replace'});
    }

    const placements = move.cell === undefined ? [] : puzzle.cells.filter(cell => {
      const token = attempt.placements[cell.id];
      return token !== undefined && token !== move.before.placements[cell.id];
    });
    const beforeStates=before.boardRevision===move.before.boardRevision&&before.status===move.before.status
      ?previousStates:this.equationStates(move.before);
    const afterStates=this.evaluated;
    const affected=[...(move.cell===undefined?[]:[move.cell]),...placements.map(cell=>cell.id)];
    const wave=move.cue==='undo'||move.cue==='return'||move.cue==='sort'
      ?undefined:this.topology.wave(beforeStates,afterStates,affected);
    this.applySolved(this.topology.painted(afterStates),wave);
    const newlySolved=wave?afterStates.flatMap((state,index)=>state==='valid'&&beforeStates[index]!=='valid'?[index]:[]):[];
    const double=new Set(newlySolved.map(index=>this.equationLines[index]!.dataset.axis)).size>1;
    let contacted = false;
    const atContact = () => {
      if (contacted || !moveIsCurrent(move,this.attempt)) return;
      contacted = true;
      const contact=move.cue==='win'?'place':newlySolved.length&&move.cue==='place'?'right':move.cue;
      this.feedback.cue(contact,double?{...move.detail,double:true}:move.detail);
      if(!this.reduced())for(const index of newlySolved){
        const equals=this.signs[index]![1]!;
        this.motion.animate(equals,[
          {backgroundColor:'transparent',boxShadow:'inset 0 0 0 0 transparent'},
          {backgroundColor:'var(--action-wash)',boxShadow:'inset 0 0 0 2px var(--action-ink)',offset:.18},
          {backgroundColor:'transparent',boxShadow:'inset 0 0 0 0 transparent'},
        ],{duration:250,easing:'ease-out'});
      }
    };
    const confirmedDrop=landing?.commandId===move.commandId&&landing.revision===move.before.boardRevision?landing:undefined;
    if(confirmedDrop&&!newlySolved.length)atContact();
    let animatingContact = false;
    if (!this.reduced()) for (const cell of placements) {
      const face = this.cells.get(cell.id)!.firstElementChild as HTMLElement;
      this.motion.cancel(face);
      const released = confirmedDrop?.cell === cell.id ? confirmedDrop : undefined;
      let start:Keyframe={translate:'0 -5px',scale:'1.045'};
      if(released){
        const target=face.getBoundingClientRect();
        if(!target.width)continue;
        start={
          translate:`${released.center.x - target.left - target.width/2}px ${released.center.y - target.top - target.height/2}px`,
          scale:String(released.size / target.width),
        };
      }
      const main = cell.id === move.cell;
      const arrival = this.motion.animate(face, [start, {translate: '0 0', scale: '1'}],
        {duration: released ? 105 : 42, easing: released ? 'cubic-bezier(.24,.35,.68,1)' : 'linear', fill: 'backwards'}, {
          onFinish: () => {
            if (!moveIsCurrent(move,this.attempt)) return;
            if (main) atContact();
            this.motion.animate(face, [
              {translate: '0 0', scale: '1'}, {translate: '0 1px', scale: '.975', offset: .34},
              {translate: '0 0', scale: '1'},
            ], {duration: 65, easing: 'ease-out'});
          },
        });
      if (main && arrival) animatingContact = true;
    }
    if (!animatingContact) atContact();
  }
  private equationStates(attempt:Attempt) {
    return attempt.mode==='endless'&&attempt.status!=='won'?[]:evaluate(this.puzzle,attempt);
  }

  private cancelSolved():void {
    this.solvedMotion.cancelAll();
    if(this.impactTimer!==undefined)clearTimeout(this.impactTimer);
    this.impactTimer=undefined;
    this.pendingImpacts=[];
    this.lastImpactAt=-Infinity;
  }

  private applySolved(painted:Set<string>,wave?:SolvedWave):void {
    const active=!this.reduced()&&!this.disabled();
    if(!active)this.cancelSolved();
    for(const [key,paint] of this.squarePaint){
      const before=this.painted.has(key),after=painted.has(key);
      if(before===after)continue;
      paint.classList.toggle('solved',after);
      if(!after){
        for(const face of this.squareFaces.get(key)??[])this.solvedMotion.cancel(face);
        this.solvedMotion.cancel(this.squareRecess.get(key)!);
      }
      const delay=wave?.steps.get(key);
      if(active&&(!after||delay!==undefined)){
        this.solvedMotion.animate(paint,[{opacity:before?1:0},{opacity:after?1:0}],
          {duration:after?paintMs:150,delay:delay??0,fill:'backwards',easing:'ease-out'});
      }else this.solvedMotion.cancel(paint);
    }
    this.painted=painted;
    if(!active)return;

    // A pending impact belongs only to the still-valid component that produced it.
    this.pendingImpacts=this.pendingImpacts.filter(impact=>[...impact.squares].every(key=>painted.has(key)));
    const now=performance.now();
    for(const {squares,mass,endsAt} of wave?.components??[]){
      let at=now+endsAt;
      this.pendingImpacts=this.pendingImpacts.filter(previous=>{
        if(![...previous.squares].some(key=>squares.has(key)))return true;
        at=Math.max(at,previous.at);
        return false;
      });
      this.pendingImpacts.push({squares,mass,at,victory:this.attempt.status==='won'});
    }
    this.pendingImpacts.sort((a,b)=>a.at-b.at||b.mass-a.mass);
    this.scheduleSolvedImpact();
  }

  private scheduleSolvedImpact():void {
    if(this.impactTimer!==undefined)clearTimeout(this.impactTimer);
    const next=this.pendingImpacts[0];
    if(!next){this.impactTimer=undefined;return;}
    const delay=Math.max(next.at,this.lastImpactAt+impactSpacingMs)-performance.now();
    this.impactTimer=setTimeout(this.settleSolvedImpact,Math.max(1,Math.ceil(delay)));
  }

  private settleSolvedImpact=():void=>{
    this.impactTimer=undefined;
    if(this.reduced()){this.cancelSolved();return;}
    const impact=this.pendingImpacts.shift();
    if(!impact)return;
    this.lastImpactAt=performance.now();
    const scale=.94-.055*impact.mass;
    const timing={duration:115+Math.round(45*impact.mass),easing:'ease-out'};
    for(const key of impact.squares){
      const recess=this.squareRecess.get(key)!;
      this.solvedMotion.animate(recess,[{opacity:0},{opacity:.9,offset:.34},{opacity:0}],timing);
      for(const face of this.squareFaces.get(key)??[]){
        // The cell rim and hit target stay fixed as its face recedes into the socket.
        this.solvedMotion.animate(face,[{transform:'none'},{transform:`scale(${scale})`,offset:.34},{transform:'none'}],timing);
      }
    }
    if(impact.victory)this.feedback.stoneContact(impact.mass);
    this.scheduleSolvedImpact();
  };

  beginVictory(compactOpening=false):number {
    this.endVictory();
    const lastImpact=this.pendingImpacts.reduce((previous,impact)=>Math.max(impact.at,previous+impactSpacingMs),this.lastImpactAt);
    const remaining=Math.max(0,Math.ceil(lastImpact+impactSettleMs-performance.now()));
    const delay=compactOpening?Math.min(remaining,95):remaining;
    const duration=compactOpening?ordinaryVictoryDurationMs:victoryDurationMs;
    const board=this.board.getBoundingClientRect();
    const scroll=this.boardScroll.getBoundingClientRect();
    const fitsScroll=this.boardScroll.scrollHeight<=this.boardScroll.clientHeight+1
      &&this.boardScroll.scrollWidth<=this.boardScroll.clientWidth+1;
    const corridor=fitsScroll?this.playArea.getBoundingClientRect():scroll;
    const clip=clipRect(corridor,this.visibleBounds());
    if(!clip||!board.width||!board.height)return delay;

    // Reserve enough space for both the raised slab and the dust beyond its rim.
    const step=parseFloat(this.board.style.getPropertyValue('--step'));
    const inset=(parseFloat(this.board.style.getPropertyValue('--hit'))-step)/2;
    const bleed=Math.max(0,step*victoryEffectReach-inset)*2;
    const effectWidth=Math.max(board.width*victoryLift,board.width+bleed);
    const effectHeight=Math.max(board.height*victoryLift,board.height+bleed);
    const fit=Math.min((clip.right-clip.left-6)/effectWidth,(clip.bottom-clip.top-6)/effectHeight);
    if(fit<=0)return delay;
    const ground=Math.min(1,fit);
    const peak=ground*victoryLift;
    const halfWidth=effectWidth*ground/2+3,halfHeight=effectHeight*ground/2+3;
    const centerX=board.left+board.width/2,centerY=board.top+board.height/2;
    const x=Math.max(clip.left+halfWidth,Math.min(centerX,clip.right-halfWidth))-centerX;
    const y=Math.max(clip.top+halfHeight,Math.min(centerY,clip.bottom-halfHeight))-centerY;
    const pose=(scale:number)=>`translate(${x}px,${y}px) scale(${scale})`;
    this.board.dataset.victory='';
    if(fitsScroll)this.boardScroll.dataset.victoryBleed='';
    this.board.style.setProperty('--victory-rest',pose(ground));
    this.prepareVictoryImpact(step,inset,pose(ground));
    this.victoryMotion.animate(this.board,[
      {transform:pose(ground),offset:0,easing:'ease-out'},
      {transform:pose(ground*.985),offset:.12,easing:'ease-out'},
      {transform:pose(peak),offset:.36,easing:'ease-in'},
      {transform:pose(ground),offset:victoryContact,easing:'ease-out'},
      {transform:pose(ground*.963),offset:.75,easing:'ease-out'},
      {transform:pose(ground),offset:1},
    ],{duration,delay,fill:'backwards'});
    this.addVictoryShadow(board,pose,ground,delay,duration);
    return delay+duration*victoryContact;
  }

  private addVictoryShadow(board:DOMRect,pose:(scale:number)=>string,ground:number,delay:number,duration:number):void {
    const shadow=document.createElementNS(svgNamespace,'svg');
    shadow.classList.add('board-victory-shadow');
    shadow.setAttribute('aria-hidden','true');
    shadow.setAttribute('viewBox',`0 0 ${board.width} ${board.height}`);
    Object.assign(shadow.style,{
      left:`${this.board.offsetLeft}px`,top:`${this.board.offsetTop}px`,
      width:`${board.width}px`,height:`${board.height}px`,
    });
    const step=parseFloat(this.board.style.getPropertyValue('--step'));
    const inset=(parseFloat(this.board.style.getPropertyValue('--hit'))-step)/2;
    const silhouette=document.createElementNS(svgNamespace,'path');
    const path=Array.from(this.squarePaint.values(),paint=>{
      const square=paint.parentElement!;
      const x=inset+(Number(square.style.gridColumn)-1)*step,y=inset+(Number(square.style.gridRow)-1)*step;
      return `M${x} ${y}h${step}v${step}h${-step}Z`;
    }).join('');
    silhouette.setAttribute('d',path);
    shadow.append(silhouette);
    this.board.before(shadow);
    this.victoryShadow=shadow;
    this.victoryMotion.animate(shadow,[
      {transform:pose(ground),opacity:0,offset:0},
      {transform:pose(ground*1.025),opacity:.48,offset:.36},
      {transform:pose(ground*.995),opacity:.75,offset:victoryContact},
      {transform:pose(ground),opacity:0,offset:1},
    ],{duration,delay,fill:'backwards'});
  }

  private prepareVictoryImpact(step:number,inset:number,pose:string):void {
    const effect=document.createElementNS(svgNamespace,'svg');
    effect.classList.add('board-impact');
    Object.assign(effect.style,{
      left:`${this.board.offsetLeft+inset}px`,top:`${this.board.offsetTop+inset}px`,
      width:`${this.puzzle.width*step}px`,height:`${this.puzzle.height*step}px`,transform:pose,
    });
    effect.setAttribute('viewBox',`0 0 ${this.puzzle.width*100} ${this.puzzle.height*100}`);
    effect.setAttribute('aria-hidden','true');
    const cracks=document.createElementNS(svgNamespace,'g');
    const puffs:SVGGElement[]=[];
    cracks.classList.add('impact-cracks');
    const squares=Array.from(this.squarePaint.values(),paint=>{
      const square=paint.parentElement!;
      return {x:Number(square.style.gridColumn)-.5,y:Number(square.style.gridRow)-.5};
    });
    const edges=[['top',0,-1,180],['right',1,0,270],['bottom',0,1,0],['left',-1,0,90]] as const;
    for(const [side,dx,dy,angle] of edges){
      const outermost=Math.max(...squares.map(square=>square.x*dx+square.y*dy));
      const edge=squares.filter(square=>square.x*dx+square.y*dy===outermost)
        .sort((a,b)=>dx?a.y-b.y:a.x-b.x);
      const count=Math.min(2,edge.length);
      for(let i=0;i<count;i++){
        const square=edge[Math.floor((i+.5)*edge.length/count)]!;
        const x=square.x*100+dx*56;
        const y=square.y*100+dy*56;
        const anchor=`translate(${x} ${y}) rotate(${angle})`;
        const crack=document.createElementNS(svgNamespace,'path');
        crack.dataset.edge=side;
        crack.setAttribute('transform',anchor);
        crack.setAttribute('pathLength','1');
        crack.setAttribute('d','M-10 1l5 5 10 4 3 8 13 5-2 7M-5 6l-8 5-8-2-6 7M8 18l-5 7-8 3-2 5');
        cracks.append(crack);
        const source=document.createElementNS(svgNamespace,'g');
        source.dataset.edge=side;
        source.setAttribute('transform',anchor);
        const puff=document.createElementNS(svgNamespace,'g');
        puff.classList.add('impact-dust');
        const cloud=document.createElementNS(svgNamespace,'path');
        cloud.classList.add('impact-cloud');
        cloud.setAttribute('d','M-25 10q0-6 8-5 2-5 9-3t9 4q6-4 11 1 8-2 11 4 2 7-10 8-9 4-18 1-8 2-14-2-6 0-6-8Z');
        puff.append(cloud);
        for(const [cx,cy,radius] of [[-30,12,3],[-12,24,2],[15,13,3],[28,18,2]] as const){
          const mote=document.createElementNS(svgNamespace,'circle');
          mote.setAttribute('cx',String(cx));mote.setAttribute('cy',String(cy));mote.setAttribute('r',String(radius));
          puff.append(mote);
        }
        source.append(puff);
        effect.append(source);
        puffs.push(puff);
      }
    }
    effect.prepend(cracks);
    this.board.after(effect);
    this.victoryImpact={effect,puffs,cracks};
  }

  landVictory():void {
    if(this.reduced()||this.attempt.status!=='won'||!this.victoryImpact)return;
    const {puffs,cracks}=this.victoryImpact;
    this.victoryMotion.animate(cracks,[
      {opacity:.85,strokeDashoffset:'1'},
      {opacity:.8,strokeDashoffset:'0',offset:.18},
      {opacity:0,strokeDashoffset:'0'},
    ],{duration:520,easing:'ease-out'});
    for(const puff of puffs){
      this.victoryMotion.animate(puff,[
        {opacity:.85,transform:'translateY(0px)'},
        {opacity:.65,transform:'translateY(10px)',offset:.26},
        {opacity:0,transform:'translateY(21px)'},
      ],{duration:375,easing:'ease-out'});
    }
  }

  finishVictory():void {this.cancelSolved();this.endVictory();}

  private endVictory():void {
    delete this.board.dataset.victory;
    delete this.boardScroll.dataset.victoryBleed;
    this.board.style.removeProperty('--victory-rest');
    this.victoryMotion.cancelAll();
    this.victoryShadow?.remove();
    this.victoryShadow=undefined;
    this.victoryImpact?.effect.remove();
    this.victoryImpact=undefined;
  }

  private part(tag:string,className:string,x:number,y:number):HTMLElement{const e=document.createElement(tag);e.className='part '+className;e.style.setProperty('--x',String(x));e.style.setProperty('--y',String(y));return e;}
  private build(): void {
    this.motion.cancelAll();
    this.cancelSolved();
    this.endVictory();
    this.painted.clear();
    this.squarePaint.clear();
    this.squareRecess.clear();
    this.squareFaces.clear();
    this.topology=solvedTopology(this.puzzle);
    this.playArea.classList.toggle('has-tall-board', this.puzzle.height >= 11);
    this.board.replaceChildren();
    this.tray.replaceChildren();
    this.boardScroll.scrollTo(0, 0);
    this.tray.scrollTop = 0;
    this.cells.clear();
    this.linkedSelection.clear();
    this.paintedSelection=undefined;
    this.cellEquations.clear();
    this.signs = [];
    this.signPoints = [];
    this.equationLines = [];

    const squares = new Map<string, [number, number]>();
    const key = squareKey;
    const addSquare = (x:number,y:number,face:HTMLElement)=>{
      const at=key(x,y);
      squares.set(at,[x,y]);
      const faces=this.squareFaces.get(at)??[];
      faces.push(face);
      this.squareFaces.set(at,faces);
    };

    for (const cell of this.puzzle.cells) {
      const fixed = cell.given !== undefined;
      const node = this.part(fixed ? 'span' : 'button', fixed ? 'given' : 'cell', cell.x, cell.y);
      node.dataset.raceCell=String(cell.id);
      if (fixed) {
        node.textContent = String(cell.given);
        node.classList.toggle('two-digit', node.textContent.length === 2);
        node.classList.toggle('three-digit', node.textContent.length === 3);
      } else {
        node.dataset.cell = String(cell.id);
        node.setAttribute('type', 'button');
        const tile = document.createElement('span');
        tile.className = 'tile';
        node.append(tile);
      }
      addSquare(cell.x,cell.y,fixed?node:node.firstElementChild as HTMLElement);
      this.cells.set(cell.id, node);
      this.board.append(node);
    }

    for (const [index,eq] of this.puzzle.equations.entries()) {
      for(const id of eq.cells){
        let links=this.cellEquations.get(id);
        if(!links){links=[];this.cellEquations.set(id,links);}
        links.push(index);
      }
      const nodes = eq.cells.map(id => this.puzzle.cells.find(cell => cell.id === id)!);
      const [first, , last] = nodes;
      const line = document.createElement('span');
      line.className = 'equation-line';
      line.dataset.axis = first!.y === last!.y ? 'row' : 'column';
      line.style.setProperty('--x', String(first!.x));
      line.style.setProperty('--y', String(first!.y));
      line.style.setProperty('--length', String(1 + Math.abs(last!.x - first!.x) + Math.abs(last!.y - first!.y)));
      line.setAttribute('aria-hidden', 'true');
      this.equationLines.push(line);

      const signs: HTMLElement[] = [];
      for (let i = 0; i < 2; i++) {
        const a = nodes[i]!, b = nodes[i + 1]!;
        const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
        this.signPoints.push({x,y});
        const sign = this.part('span', 'op', x, y);
        sign.textContent = i === 0 ? operatorGlyph[eq.op] : '=';
        if(i===1)sign.dataset.equalsAxis=line.dataset.axis!;
        sign.setAttribute('aria-hidden', 'true');
        addSquare(x,y,sign);
        this.board.append(sign);
        signs.push(sign);
      }
      this.signs.push(signs);
    }

    const surface = document.createElement('div');
    surface.className = 'board-surface';
    surface.setAttribute('aria-hidden', 'true');
    const edges = [
      ['top', 0, -1], ['right', 1, 0], ['bottom', 0, 1], ['left', -1, 0],
    ] as const;
    for (const [x, y] of squares.values()) {
      const square = document.createElement('span');
      square.className = 'board-square';
      square.style.gridRow = String(y + 1);
      square.style.gridColumn = String(x + 1);
      square.dataset.edges = edges
        .filter(([, dx, dy]) => !squares.has(key(x + dx, y + dy)))
        .map(([side]) => side)
        .join(' ');
      const paint=document.createElement('span');
      paint.className='board-paint';
      const recess=document.createElement('span');
      recess.className='board-recess';
      square.append(paint,recess);
      this.squarePaint.set(key(x,y),paint);
      this.squareRecess.set(key(x,y),recess);
      surface.append(square);
    }
    this.board.prepend(surface, ...this.equationLines);
    this.resize();
  }
  private renderTray():void{
    // Sorting is explicit; occupied slots keep their physical place during all other actions.
    const order=this.attempt.trayOrder,existing=[...this.tray.querySelectorAll<HTMLElement>('.slot')];
    if(existing.map(e=>e.dataset.slot).join('|')!==order.join('|')){
      const keyed=new Map(existing.map(e=>[e.dataset.slot,e]));
      for(const id of order){let slot=keyed.get(id);if(!slot){slot=document.createElement('span');slot.className='slot';slot.dataset.slot=id;
        const token=document.createElement('button');token.type='button';token.className='token';token.dataset.token=id;const face=document.createElement('span');face.className='token-face';face.textContent=String(tokenValue(this.puzzle,id));token.append(face);slot.append(token);}
        this.tray.append(slot);}
      this.tray.scrollTop=0;
    }
    const used=new Set(Object.values(this.attempt.placements));
    let last=-1;order.forEach((id,i)=>{if(!used.has(id))last=i;});
    for(const [i,slot] of [...this.tray.querySelectorAll<HTMLElement>('.slot')].entries())if(slot.hidden!==(i>last))slot.hidden=i>last;
    for(const token of this.tray.querySelectorAll<HTMLButtonElement>('button')){
      const id=token.dataset.token!,hidden=used.has(id),disabled=this.disabled()||this.attempt.status!=='playing';
      if(token.hidden!==hidden)token.hidden=hidden;
      if(token.disabled!==disabled)token.disabled=disabled;
      if(!token.hasAttribute('aria-pressed'))token.setAttribute('aria-pressed','false');
      const label=this.t(`Число ${tokenValue(this.puzzle,id)}, экземпляр ${Number(id.slice(1))+1}`,`Number ${tokenValue(this.puzzle,id)}, piece ${Number(id.slice(1))+1}`);
      if(token.getAttribute('aria-label')!==label)token.setAttribute('aria-label',label);
    }
  }
  private updateTrayButtons = (): void => {
    if (this.trayNavigation.hidden) return;
    const off = this.disabled() || this.attempt.status !== 'playing';
    this.trayPrev.disabled = off || this.tray.scrollTop <= 1;
    this.trayNext.disabled = off || this.tray.scrollTop + this.tray.clientHeight >= this.tray.scrollHeight - 1;
  };

  private pageTray(direction: -1 | 1): void {
    this.tray.scrollTop += direction * (this.tray.clientHeight + 5);
    this.updateTrayButtons();
    if (document.activeElement === (direction === 1 ? this.trayNext : this.trayPrev)) {
      const opposite = direction === 1 ? this.trayPrev : this.trayNext;
      if ((direction === 1 ? this.trayNext : this.trayPrev).disabled) opposite.focus({preventScroll:true});
    }
  }
  resetTrayPage():void {this.tray.scrollTop=0;this.updateTrayButtons();}

  private sizeTray(): void {
    const width = this.trayViewport.clientWidth;
    const columns = Math.max(1, Math.floor((width + 3) / (48 + 3)));
    const rows = Number(getComputedStyle(this.trayViewport).getPropertyValue('--tray-rows'));
    const fullPaged=this.puzzle.tray.length>columns*rows;
    const fullColumns=Math.max(1,Math.floor((width-(fullPaged?48:0)+3)/51));
    // Keep the authored tray/board allocation when only the empty tail is hidden.
    const reserved=Math.min(rows,Math.ceil(this.puzzle.tray.length/fullColumns))*53-5;
    this.tray.style.minHeight=Math.max(48,reserved)+'px';
    const trayStyle=getComputedStyle(this.trayViewport),inset=parseFloat(trayStyle.paddingTop)+parseFloat(trayStyle.paddingBottom);
    this.trayViewport.style.minHeight=Math.max(48,reserved)+inset+'px';
    const needed=[...this.tray.querySelectorAll<HTMLElement>('.slot')].filter(e=>!e.hidden).length;
    this.trayNavigation.hidden = !width || needed <= columns * rows;
    this.tray.scrollTop=Math.min(this.tray.scrollTop,Math.max(0,this.tray.scrollHeight-this.tray.clientHeight));
    this.updateTrayButtons();
  }

  render():void{
    const p=this.puzzle,a=this.attempt;if(!p)return;
    const states=this.evaluated,conceal=a.mode==='endless'&&a.status!=='won',tints=equationTints(p,a,states);
    const equations=p.equations.map((_,i)=>equationText(p,a,i));
    const descriptions=equations.map((relation,i)=>!conceal&&states[i]==='invalid'?relation.replace(' = ',' ≠ '):relation);
    const bad=new Set<number>();
    p.equations.forEach((eq,i)=>{
      if(!conceal&&states[i]==='invalid')eq.cells.forEach(id=>bad.add(id));
      const state = conceal ? 'neutral' : states[i]!;
      const equal = this.signs[i]![1]!;
      const sign=state === 'invalid' ? '≠' : '=';
      if(equal.textContent!==sign)equal.textContent=sign;
      equal.classList.toggle('invalid', state === 'invalid');
      equal.classList.toggle('right', state === 'valid');
      const line = this.equationLines[i]!;
      if (line.dataset.state === 'valid' && state !== 'valid') this.motion.cancel(line);
      if(line.dataset.state!==state)line.dataset.state=state;
    });
    for(const cell of p.cells){const e=this.cells.get(cell.id)!,v=cellValue(p,a,cell.id);
      const tint=tints.get(cell.id)!;
      const row=tint.row??tint.column??'neutral',column=tint.column??tint.row??'neutral';
      if(e.dataset.rowState!==row)e.dataset.rowState=row;
      if(e.dataset.columnState!==column)e.dataset.columnState=column;
      const relations=this.cellEquations.get(cell.id)?.map(i=>descriptions[i]).join('; ')??'';
      const type=cell.given!==undefined?this.t('Дано','Given'):v===undefined?this.t('Пустая клетка','Empty cell'):this.t('Число','Number');
      const position=this.t(`Строка ${cell.y+1}, столбец ${cell.x+1}`,`Row ${cell.y+1}, column ${cell.x+1}`);
      const warning=bad.has(cell.id)?this.t('. Проверьте равенство','. Check the equation'):'';
      const label=`${position}. ${type} ${v??''}. ${relations}${warning}`;
      if(e.getAttribute('aria-label')!==label)e.setAttribute('aria-label',label);
      if(cell.given!==undefined)continue;
      const disabled=this.disabled()||a.status!=='playing';
      if((e as HTMLButtonElement).disabled!==disabled)(e as HTMLButtonElement).disabled=disabled;
      const tile=e.firstElementChild!,value=v===undefined?'':String(v);
      if(tile.textContent!==value)tile.textContent=value;
      tile.classList.toggle('two-digit',tile.textContent.length===2);
      tile.classList.toggle('three-digit',tile.textContent.length===3);
      e.classList.toggle('placed',v!==undefined);e.classList.toggle('empty',v===undefined);
      if(!e.hasAttribute('aria-pressed'))e.setAttribute('aria-pressed','false');
    }
    this.renderTray();
    this.sizeTray();
    this.renderSelection();
  }

  private renderSelection():void {
    const p=this.puzzle,a=this.attempt,states=this.evaluated;
    const conceal=a.mode==='endless'&&a.status!=='won';
    const focused = this.selectedCell();
    const indices=focused===undefined?[]:this.cellEquations.get(focused)??[];
    const selected=this.selected?.kind==='token'
      ? this.tray.querySelector<HTMLElement>(`[data-token="${this.selected.id}"]`)??undefined
      : focused===undefined?undefined:this.cells.get(focused);
    if(selected!==this.paintedSelection){
      this.paintedSelection?.classList.remove('selected');
      this.paintedSelection?.setAttribute('aria-pressed','false');
      selected?.classList.add('selected');
      selected?.setAttribute('aria-pressed','true');
      this.paintedSelection=selected;
    }
    const linked=new Set([...indices,...this.supportIndices].flatMap(index=>p.equations[index]!.cells));
    for(const id of this.linkedSelection)if(!linked.has(id))this.cells.get(id)!.classList.remove('linked');
    for(const id of linked)if(!this.linkedSelection.has(id))this.cells.get(id)!.classList.add('linked');
    this.linkedSelection=linked;
    const axisFirst = (indices: number[]): number | undefined =>
      indices.find(index => this.equationLines[index]!.dataset.axis === this.preferredAxis) ?? indices[0];
    const wrong = conceal ? -1 : axisFirst(this.freshErrors.filter(index => states[index] === 'invalid'))
      ?? axisFirst(indices.filter(index=>states[index]==='invalid'))
      ?? states.indexOf('invalid');
    const firstMove = p.puzzleId === 'cm-own-01-001' && a.mode === 'campaign' && a.boardRevision === 0 && a.status === 'playing';
    const showGuide = firstMove && !this.tutorialShown;
    this.board.classList.toggle('first-move', showGuide);
    this.tray.classList.toggle('first-move', showGuide);
    this.note.classList.toggle('problem', wrong >= 0 && !this.explanation);
    this.why.hidden=!this.proofDetail||a.status!=='playing';
    if(this.proof.textContent!==this.proofDetail)this.proof.textContent=this.proofDetail;
    let note = this.explanation
      || (wrong >= 0 ? conflictText(this.language(), this.equationLines[wrong]!.dataset.axis === 'row', equationText(p,a,wrong))
        : focused !== undefined ? indices.map(i=>equationText(p,a,i)).join(' · ')
        : this.selected?.kind === 'token' ? (this.boardScroll.scrollWidth > this.boardScroll.clientWidth + 1
          || this.boardScroll.scrollHeight > this.boardScroll.clientHeight + 1
          ? this.t('Можно сдвинуть поле и коснуться клетки', 'Pan the board, then tap a cell')
          : this.t('Коснитесь клетки', 'Tap a cell'))
        : firstMove ? this.t('Поставьте число в пустую клетку', 'Put the number in the empty cell')
        : '');
    if (conceal && !this.explanation && !this.selected && a.lastRejectedSignature && a.status === 'playing') {
      note = this.t('Измените числа и проверьте снова', 'Change the numbers and check again');
    }
    if (this.note.textContent !== note) this.note.textContent = note;
    (document.querySelector('#return') as HTMLButtonElement).disabled =
      this.disabled() || a.status !== 'playing' || this.selected?.kind !== 'cell' || a.placements[this.selected.id] === undefined;
    if (showGuide && !this.tutorialTimer && !this.disabled() && !this.reduced()) this.tutorialTimer = setTimeout(() => this.demonstrateFirstMove(), 6000);
  }
  private dismissTutorial():void {
    if(this.tutorialShown&&!this.board.classList.contains('first-move'))return;
    this.tutorialShown = true;
    this.board.classList.remove('first-move');
    this.tray.classList.remove('first-move');
    this.stopTutorial();
  }
  private stopTutorial():void {
    if (this.tutorialTimer) clearTimeout(this.tutorialTimer);
    this.tutorialTimer = null;
    for (const node of document.querySelectorAll('.tutorial-ghost')) {
      this.motion.cancel(node);
      node.remove();
    }
  }
  private demonstrateFirstMove():void{
    this.tutorialTimer=null;if(this.disabled()||this.gesture||this.attempt.boardRevision!==0||this.reduced())return;this.tutorialShown=true;
    const token=this.tray.querySelector<HTMLElement>('[data-token]'),target=this.cells.get(2);if(!token||!target)return;
    const source=token.getBoundingClientRect(),to=target.getBoundingClientRect(),ghost=token.cloneNode(true) as HTMLElement;
    const geometry=this.measureDrag();
    const pickup=geometry&&this.pickup({x:source.x+source.width/2,y:source.y+source.height/2},geometry);
    if(!pickup)return;
    const {origin:from,size}=pickup;
    const dx=to.x+to.width/2-from.x,dy=to.y+to.height/2-from.y;
    ghost.removeAttribute('data-token');ghost.removeAttribute('aria-pressed');ghost.className='token tutorial-ghost';ghost.setAttribute('aria-hidden','true');ghost.setAttribute('tabindex','-1');
    Object.assign(ghost.style,{position:'fixed',left:from.x-size/2+'px',top:from.y-size/2+'px',width:size+'px',height:size+'px',minHeight:'0',pointerEvents:'none',zIndex:'9'});document.body.append(ghost);
    const animation=this.motion.animate(ghost,[{translate:'0 0',opacity:0,offset:0},{translate:'0 0',opacity:.7,offset:.15},{translate:`${dx}px ${dy}px`,opacity:.7,offset:.8},{translate:`${dx}px ${dy}px`,opacity:0,offset:1}],{duration:1100,easing:'ease-in-out'},{onFinish:()=>ghost.remove()});
    animation?.addEventListener('cancel',()=>ghost.remove(),{once:true});
  }
  private clearExplanation():void {
    if(this.hintedCell!==undefined)this.cells.get(this.hintedCell)?.classList.remove('hint-target');
    this.hintedCell=undefined;
    this.explanation='';
    this.supportIndices=[];
    this.proofDetail='';
    this.proof.hidden=true;
    this.why.setAttribute('aria-expanded','false');
  }
  explain(text:string,indices:number[],cellId:number,detail=''):void {
    this.clearExplanation();
    this.selected=null;
    this.explanation=text;
    this.supportIndices=indices;
    this.hintedCell=cellId;
    this.proofDetail=detail;
    this.cells.get(cellId)?.classList.add('hint-target');
  }
  selectedCell():number|undefined{return this.selected?.kind==='cell'?Number(this.selected.id):undefined;}
  returnSelected():void{if(this.selected?.kind==='cell')this.dispatch({type:'ReturnToTray',cellId:Number(this.selected.id)});}
  clearSelection(render=true):void{this.selected=null;this.clearExplanation();if(render)this.render();}
  private source(el:Element|null):Source|null{const e=el?.closest<HTMLElement>('[data-cell],[data-token]');if(!e||e.hidden||(e as HTMLButtonElement).disabled)return null;return e.dataset.cell!==undefined?{kind:'cell',id:e.dataset.cell}:{kind:'token',id:e.dataset.token!};}
  private visibleBounds():Rect{return {left:0,top:0,right:innerWidth,bottom:innerHeight};}
  private measureDrag():DragGeometry|null{
    const screen=this.playArea.closest<HTMLElement>('#play-screen')!;
    const watched=[this.playArea,screen,this.boardScroll,this.board,this.trayViewport].map(node=>({node,rect:node.getBoundingClientRect()}));
    const [area,view,scroll,grid,tray]=watched.map(entry=>entry.rect as Rect) as [Rect,Rect,Rect,Rect,Rect];
    const viewport=this.visibleBounds(),usable=clipRect(area,viewport),screenClip=clipRect(view,viewport);
    if(!usable||!screenClip)return null;
    const clippedScroll=clipRect(scroll,usable),board=clippedScroll&&clipRect(grid,clippedScroll);
    const pitch=parseFloat(this.board.style.getPropertyValue('--step'));
    const hit=parseFloat(this.board.style.getPropertyValue('--hit'));
    const face=pitch-(this.board.classList.contains('is-packed')?2:4);
    return {watched,usable,screen:screenClip,board,grid,tray:clipRect(tray,viewport),pitch,hit,face};
  }
  private dragTargets({grid,pitch,hit,face}:DragGeometry,board:Rect): NonNullable<DragGeometry['targets']> {
    const cells:DragCell[]=[],blocked:Rect[]=[];
    // Use the resting squares from the same grid as .part. A moving face must
    // not change its hit target or make pointermove synchronously lay out the DOM.
    const square=(x:number,y:number,size:number)=>{
      const half=size/2,cx=grid.left+x*pitch+hit/2,cy=grid.top+y*pitch+hit/2;
      return clipRect({left:cx-half,top:cy-half,right:cx+half,bottom:cy+half},board);
    };
    for(const {id,x,y,given} of this.puzzle.cells){
      const fixed=given!==undefined,rect=square(x,y,fixed?face:hit);
      if(!rect)continue;
      if(fixed)blocked.push(rect);
      else cells.push({id,rect,enabled:!(this.cells.get(id) as HTMLButtonElement).disabled});
    }
    for(const {x,y} of this.signPoints){
      const rect=square(x,y,pitch*.65);
      if(rect)blocked.push(rect);
    }
    return {cells,blocked};
  }
  private pickup(start:Point,geometry:DragGeometry):TrayPickup|null{
    const {board,grid,usable,tray,pitch,hit,face:size}=geometry;
    if(!board||!tray)return null;
    // The resting faces share the grid pitch. A landing animation on one face
    // must not change the position or size of the next pickup.
    const half=size/2;
    let lowest=-Infinity;
    for(const {x,y} of this.puzzle.cells){
      const cx=grid.left+x*pitch+hit/2,cy=grid.top+y*pitch+hit/2;
      if(cx+half>board.left&&cx-half<board.right&&cy+half>board.top&&cy-half<board.bottom)lowest=Math.max(lowest,cy);
    }
    if(!Number.isFinite(lowest))return null;
    return trayPickup(start,Math.min(size,board.right-board.left,board.bottom-board.top),board,usable,tray.top,
      Math.min(board.bottom,Math.max(board.top,lowest)),pitch);
  }
  private dragDrop(g:Gesture,pointer:Point):Target|null{
    const {usable,board,tray,pitch}=g.geometry;
    let intended:Point=pointer;
    if(g.type==='touch'&&g.source.kind==='cell'){
      intended={x:(g.sourceRect.left+g.sourceRect.right)/2+pointer.x-g.start.x,
        y:(g.sourceRect.top+g.sourceRect.bottom)/2+pointer.y-g.start.y};
    }
    const center=g.pickup?trayDragCenter(pointer,g.pickup):clampDragCenter(intended,g.size,usable);
    this.placeGhost(g,center);
    if(!contains(g.sourceRect,pointer))g.leftSource=true;
    const held=g.type==='touch'&&g.source.kind==='cell'&&!g.leftSource?Number(g.source.id):undefined;
    if(g.source.kind==='cell'&&tray&&contains(tray,pointer)){g.target=undefined;return {kind:'return',id:''};}
    const previous=g.target;
    g.target=undefined;
    if(board&&(held!==undefined||contains(board,center))){
      const {cells,blocked}=g.geometry.targets??=this.dragTargets(g.geometry,board);
      g.target=resolveDragTarget(center,cells,blocked,pitch,previous,held);
    }
    return g.target===undefined?null:{kind:'cell',id:String(g.target)};
  }
  private dispatch(action:BoardAction,metadata?:{commandId:string;expectedRevision:number}):void{this.selected=null;this.clearExplanation();this.action(action,metadata??{commandId:crypto.randomUUID(),expectedRevision:this.attempt.boardRevision});}
  private transfer(source:Source,target:Target,metadata:{commandId:string;expectedRevision:number}):void{
    if(target.kind==='return'){if(source.kind==='cell')this.dispatch({type:'ReturnToTray',cellId:Number(source.id)},metadata);return;}
    if(target.kind!=='cell')return;
    if(source.kind==='token')this.dispatch({type:'PlaceFromTray',tokenId:source.id,cellId:Number(target.id)},metadata);
    else this.dispatch({type:'MoveCell',from:Number(source.id),to:Number(target.id)},metadata);
  }
  private tap(source:Source,metadata:{commandId:string;expectedRevision:number}):void{
    if(this.selected?.kind===source.kind&&this.selected.id===source.id){this.selected=null;this.renderSelection();return;}
    if(this.selected?.kind==='token'&&source.kind==='cell'){this.transfer(this.selected,source,metadata);return;}
    if(this.selected?.kind==='cell'&&source.kind==='token'){this.transfer(source,this.selected,metadata);return;}
    if(this.selected?.kind==='cell'&&this.attempt.placements[this.selected.id]!==undefined&&source.kind==='cell'){this.transfer(this.selected,source,metadata);return;}
    this.freshErrors=[];
    if (source.kind === 'cell') {
      const links = this.cellEquations.get(Number(source.id));
      if (links?.length === 1) this.preferredAxis = this.equationLines[links[0]!]!.dataset.axis as 'row' | 'column';
    }
    this.selected=source;this.clearExplanation();
    this.renderSelection();
    this.feedback.cue('pick',this.movable(source) ? {grasp:true} : undefined);
  }
  private movable(source:Source):boolean{return source.kind==='token'||this.attempt.placements[source.id]!==undefined;}
  private showGhost(g:Gesture):void {
    g.piece.classList.remove('grasping');
    g.piece.classList.add('lifted');
    this.ghost.textContent=String(g.source.kind==='token'
      ?tokenValue(this.puzzle,g.source.id)
      :cellValue(this.puzzle,this.attempt,Number(g.source.id)));
    this.ghost.style.width=this.ghost.style.height=g.size+'px';
    const size=this.ghost.textContent.length===3?Math.min(24,(g.size-2)*.49):Math.max(12,Math.min(24,g.size*.5));
    this.ghost.style.fontSize=size+'px';
    this.ghost.hidden=false;
  }
  private placeGhost(g:Gesture,center:Point):void {
    if(g.center?.x===center.x&&g.center.y===center.y)return;
    g.center=center;
    this.ghost.style.transform=`translate3d(${center.x-g.size/2}px,${center.y-g.size/2}px,0)`;
  }
  private setHover(node:HTMLElement|null):void {
    if(this.hovered===node)return;
    this.hovered?.classList.remove('hover');
    this.hovered=node;
    node?.classList.add('hover');
  }
  private previewDrop(g:Gesture):void {
    const target=this.dragDrop(g,g.point);
    this.setHover(target?.kind==='cell'?this.cells.get(Number(target.id))??null
      :target?.kind==='return'?this.tray.parentElement:null);
  }
  private trackPointer(g:Gesture,x:number,y:number):void {
    g.point={x,y};
    if(!contains(g.sourceRect,g.point))g.leftSource=true;
    if(g.drag||Math.hypot(x-g.start.x,y-g.start.y)<8)return;
    g.drag=true;
    if(!g.pickup)this.showGhost(g);
    this.feedback.cue('pick',{grasp:true});
  }
  private down=(e:PointerEvent):void=>{
    if(e.pointerType==='touch'&&!e.isPrimary&&this.gesture){this.cancel();return;}
    if(e.isPrimary){this.consumedPointerClick=false;this.sortMotion.cancelAll();}
    const source=this.source(e.target as Element);
    if(!source||this.disabled()||this.pending||this.gesture||!e.isPrimary||e.button!==0)return;
    const piece=(e.target as Element).closest<HTMLElement>('[data-cell],[data-token]')!;
    const geometry=this.measureDrag();
    if(!geometry)return;
    const start={x:e.clientX,y:e.clientY},sourceRect=piece.getBoundingClientRect();
    const pickup=e.pointerType==='touch'&&source.kind==='token'?this.pickup(start,geometry):null;
    const size=pickup?.size??Math.min(48,geometry.hit);
    this.dismissTutorial();
    if(this.movable(source))piece.classList.add('grasping');
    const g:Gesture={pointer:e.pointerId,source,piece,start,point:start,drag:false,revision:this.attempt.boardRevision,
      type:e.pointerType,size,sourceRect,leftSource:false,target:undefined,geometry,pickup,frame:undefined};
    this.gesture=g;
    document.body.setPointerCapture(e.pointerId);
    if(pickup){
      this.showGhost(g);
      this.placeGhost(g,pickup.origin);
    }
  };
  private move=(e:PointerEvent):void=>{
    const g=this.gesture;
    if(!g||g.pointer!==e.pointerId||this.disabled()||!this.movable(g.source))return;
    this.trackPointer(g,e.clientX,e.clientY);
    if(g.drag&&g.frame===undefined)g.frame=requestAnimationFrame(()=>{
      g.frame=undefined;
      if(this.gesture===g&&!this.disabled())this.previewDrop(g);
    });
  };
  private up=(e:PointerEvent):void=>{const g=this.gesture;if(!g||g.pointer!==e.pointerId){
    // The tool dock activates on pointerup. Its modal can retarget the later
    // compatibility click outside the dock, so consume that click at document scope.
    if(e.isPrimary&&(e.pointerType==='touch'||e.pointerType==='pen')&&e.target instanceof Node&&this.tools.contains(e.target))this.consumedPointerClick=true;
    return;
  }
    this.consumedPointerClick=true;
    const point={x:e.clientX,y:e.clientY};
    const completed=contains(g.geometry.screen,point)&&g.revision===this.attempt.boardRevision&&!this.disabled();
    if(completed&&this.movable(g.source))this.trackPointer(g,point.x,point.y);
    let drop=g.drag&&completed?this.dragDrop(g,point):null;
    if(g.drag&&completed&&g.source.kind==='cell'&&!drop)drop={kind:'return',id:''};
    const sameCell=drop?.kind==='cell'&&g.source.kind==='cell'&&drop.id===g.source.id;
    if(g.drag&&(!completed||!drop||sameCell))this.returnGhost(g);
    const metadata={commandId:crypto.randomUUID(),expectedRevision:g.revision};
    if(completed&&!sameCell&&drop?.kind==='cell'&&g.center){
      this.pending={cell:Number(drop.id),revision:g.revision,commandId:metadata.commandId,piece:g.piece,center:g.center,size:g.size};
      this.ghost.classList.add('pending-drop');
    }
    this.stopGesture();
    if(!completed||sameCell)return;
    if(g.drag){if(drop)this.transfer(g.source,drop,metadata);return;}
    const under=this.source(document.elementFromPoint(e.clientX,e.clientY));
    if(under?.kind===g.source.kind&&under.id===g.source.id)this.tap(g.source,metadata);
  };
  private returnGhost(g:Gesture):void{if(this.reduced()||!g.center)return;
    const to=g.sourceRect,from=g.center,copy=this.ghost.cloneNode(true) as HTMLElement;copy.removeAttribute('id');copy.hidden=false;document.body.append(copy);
    const animation=this.motion.animate(copy,[{translate:'0 0',opacity:.92},{translate:`${(to.left+to.right)/2-from.x}px ${(to.top+to.bottom)/2-from.y}px`,opacity:0}],{duration:140,easing:'ease-out'},{onFinish:()=>copy.remove()});
    animation?.addEventListener('cancel',()=>copy.remove(),{once:true});
    if(!animation)copy.remove();
  }
  private stopGesture():void {
    const g=this.gesture;
    this.gesture=null;
    if(g){
      if(g.frame!==undefined)cancelAnimationFrame(g.frame);
      if(this.pending?.piece!==g.piece)g.piece.classList.remove('lifted','grasping');
      if(document.body.hasPointerCapture(g.pointer))document.body.releasePointerCapture(g.pointer);
    }
    if(!this.pending)this.ghost.hidden=true;
    this.setHover(null);
  }
  private clearPending():void {
    if(!this.pending)return;
    this.pending.piece.classList.remove('lifted','grasping');
    this.pending=undefined;
    this.ghost.hidden=true;
    this.ghost.classList.remove('pending-drop');
  }
  cancel=():void=>{this.sortMotion.cancelAll();this.stopTutorial();this.stopGesture();};
  beginPlacement(cell:number):void {
    this.renderSelection();
    if(this.pending)return;
    this.pendingPlacement=this.cells.get(cell);
    this.pendingPlacement?.classList.add('pending-placement');
  }
  endPlacement():void {
    this.pendingPlacement?.classList.remove('pending-placement');
    this.pendingPlacement=undefined;
  }
  suspend():void {this.endPlacement();this.clearPending();this.cancel();this.motion.cancelAll();this.cancelSolved();this.endVictory();}
  private pointerCancel=(e:PointerEvent):void=>{if(this.gesture?.pointer===e.pointerId)this.cancel();};
  private scroll=():void=>{if(this.gesture)this.cancel();};
  private updateBoardEdges=():void=>{
    const view=this.boardScroll;
    const show=view.clientHeight>0&&view.scrollTop+view.clientHeight<view.scrollHeight-2
      &&this.attempt?.status==='playing';
    this.boardMore.hidden=!show;
    if(show)this.board.setAttribute('aria-describedby',this.boardMore.id);
    else this.board.removeAttribute('aria-describedby');
  };
  private windowResize=():void=>{this.suspend();this.resize();};
  private blur=():void=>{this.suspend();};
  private visibility=():void=>{if(document.hidden)this.suspend();};
  private click = (e: MouseEvent): void => {
    if (e.detail !== 0) {
      // A completed touch can reveal a result under the same coordinates before the browser dispatches click.
      if (this.consumedPointerClick) {
        this.consumedPointerClick = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
      return;
    }
    if (this.disabled()) return;
    const source = this.source(e.target as Element);
    if (!source) return;
    this.dismissTutorial();
    this.tap(source, {commandId: crypto.randomUUID(), expectedRevision: this.attempt.boardRevision});
  };
  resize=():void=>{
    const p = this.puzzle;
    const width = this.playArea.clientWidth - 4;
    if (!p || width <= 0) return;
    this.sizeTray();
    if(this.gesture?.geometry.watched.some(({node,rect})=>{
      const next=node.getBoundingClientRect();
      return next.left!==rect.left||next.top!==rect.top||next.right!==rect.right||next.bottom!==rect.bottom;
    }))this.cancel();
    const roomy = p.width <= 5 && p.height <= 5 && innerHeight >= 650;
    const preferredHit = roomy ? 56 : 48;
    const widthStep = (width - preferredHit) / Math.max(1, p.width - 1);
    const heightStep = p.height > 5 ? (innerHeight>=650?46:30) : innerHeight < 650 ? 36 : roomy ? 56 : 46;
    const preferredStep = Math.max(preferredHit / 2, Math.min(widthStep, heightStep));
    // Keep the gutter in the fit calculation even before a race starts.
    const availableWidth = width - boardMarkerGutter;
    let availableHeight = Infinity;
    let step = preferredStep, hit = preferredHit;
    if (this.playArea.parentElement!.classList.contains('is-solving')) {
      const gap = parseFloat(getComputedStyle(this.playArea).rowGap);
      const toolsMargin = parseFloat(getComputedStyle(this.tools).marginTop);
      availableHeight = this.playArea.clientHeight - this.note.parentElement!.offsetHeight - this.trayViewport.offsetHeight
        - this.tools.offsetHeight - toolsMargin - 3 * gap;
    }
    if ((p.width - 1) * step + hit > availableWidth || (p.height - 1) * step + hit > availableHeight) {
      // Packed cells use non-overlapping targets and the same pitch on both axes.
      // Keep a readable minimum when an unusually small viewport still needs panning.
      step = Math.max(18, Math.min(preferredStep, availableWidth / p.width, (availableHeight - 2) / p.height));
      hit = step;
    }
    const geometry = {'--step': `${step}px`, '--hit': `${hit}px`, '--w': String(p.width), '--h': String(p.height)};
    if (Object.entries(geometry).every(([key, value]) => this.board.style.getPropertyValue(key) === value)) {
      this.updateBoardEdges();
      return;
    }
    const previousStep=parseFloat(this.board.style.getPropertyValue('--step'));
    const scroll=this.boardScroll.scrollTop;
    this.cancel();
    this.ghost.style.setProperty('--landing-size', `${Math.min(40, Math.round(step * .82))}px`);
    this.ghost.style.setProperty('--landing-clearance', `${step / 2 + 3}px`);
    this.board.classList.toggle('is-packed', hit === step && hit !== preferredHit);
    for (const [key, value] of Object.entries(geometry)) this.board.style.setProperty(key, value);
    if(scroll&&previousStep>0&&previousStep!==step)this.boardScroll.scrollTop=scroll*step/previousStep;
    this.updateBoardEdges();
  };
  dispose():void{this.suspend();this.disposeToolTouch();this.boardSize.disconnect();this.tray.removeEventListener('scroll',this.updateTrayButtons);this.boardScroll.removeEventListener('scroll',this.updateBoardEdges);this.trayPrev.onclick=this.trayNext.onclick=null;document.removeEventListener('pointerdown',this.down);document.removeEventListener('pointermove',this.move);document.removeEventListener('pointerup',this.up);document.removeEventListener('pointercancel',this.pointerCancel);document.removeEventListener('lostpointercapture',this.pointerCancel);document.removeEventListener('click',this.click,true);document.removeEventListener('scroll',this.scroll,true);document.removeEventListener('visibilitychange',this.visibility);window.removeEventListener('resize',this.windowResize);window.removeEventListener('blur',this.blur);}
}
