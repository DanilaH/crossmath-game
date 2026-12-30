import type {AnalyticsConfiguration} from './android';

type Bridge={configuration():Promise<AnalyticsConfiguration>;setConsent(allowed:boolean):Promise<AnalyticsConfiguration>;stop():void};
type RenderState={busy:boolean;configuration:AnalyticsConfiguration|undefined;error:'bridge_unavailable'|'request_failed'|undefined};
export function createAnalyticsPreferences(
  resolveBridge:()=>Bridge|undefined,
  render:(state:RenderState)=>void,
  apply:(state:AnalyticsConfiguration|undefined)=>void,
  now=()=>Date.now(),
) {
  let bridge:Bridge|undefined;
  let disposed=false,busy=false,configuration:AnalyticsConfiguration|undefined;
  let error:RenderState['error'],lastAutomatic=-Infinity,automaticFailures=0;
  let explicitFailedChoice:boolean|undefined;
  function paint(){if(!disposed)render({busy,configuration,error});}
  function disable(){bridge?.stop();apply(undefined);}
  async function request(kind:'automatic'|'retry'|'choice',choice?:boolean){
    if(disposed||busy)return;
    if(kind==='automatic'){
      // A failed explicit choice (especially withdrawal) must not be reset by a foreground query.
      if(explicitFailedChoice!==undefined)return;
      if(automaticFailures>=2||now()-lastAutomatic<5000)return;
      lastAutomatic=now();
    }else automaticFailures=0;
    bridge=resolveBridge();
    if(!bridge){error='bridge_unavailable';disable();paint();return;}
    busy=true;error=undefined;
    if(kind==='choice'&&choice===false)disable();
    paint();
    try{
      const next=kind==='choice'||kind==='retry'&&explicitFailedChoice!==undefined
        ? await bridge.setConsent(kind==='choice'?choice!:explicitFailedChoice!)
        : await bridge.configuration();
      if(disposed)return;
      configuration=next;
      if(kind==='choice')explicitFailedChoice=next.health==='preference_failed'?choice:undefined;
      if(kind==='retry'&&next.health!=='preference_failed')explicitFailedChoice=undefined;
      if(next.health==='ready'||next.health==='off')automaticFailures=0;
      else if(kind==='automatic')++automaticFailures;
      if(next.health==='ready'&&next.channel!=='disabled')apply(next);
      else disable();
    }catch{
      if(disposed)return;
      if(kind==='choice')explicitFailedChoice=choice;
      if(kind==='automatic')++automaticFailures;
      error='request_failed';disable();
    }finally{busy=false;paint();}
  }
  return {
    refresh:()=>request('automatic'),
    retry:()=>request('retry'),
    choose:(choice:boolean)=>request('choice',choice),
    dispose:()=>{disposed=true;disable();}
  };
}
