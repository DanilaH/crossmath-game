import { Capacitor, registerPlugin } from '@capacitor/core';

const windowBridge = registerPlugin<{paintDesk(options:{dark:boolean;top:string;bottom:string}):Promise<void>}>('CrossmathWindow');
let pixel:CanvasRenderingContext2D|null|undefined;

function tint(color:string,overlays:readonly string[]):string {
  if(!overlays.length)return color==='#fff'?'#ffffff':color;
  pixel??=Object.assign(document.createElement('canvas'),{width:1,height:1}).getContext('2d',{willReadFrequently:true});
  if(!pixel)return color;
  pixel.clearRect(0,0,1,1);
  for(const layer of [color,...overlays]){
    pixel.fillStyle='transparent';
    pixel.fillStyle=layer;
    pixel.fillRect(0,0,1,1);
  }
  const channels=pixel.getImageData(0,0,1,1).data;
  return '#'+Array.from(channels.slice(0,3),v=>v.toString(16).padStart(2,'0')).join('');
}

export function paintAndroidDesk(dark:boolean,home:boolean,hasTabs:boolean,modal:Element|null,resultVisible:boolean):void {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('CrossmathWindow'))return;
  const palette=getComputedStyle(document.body);
  const desk=palette.getPropertyValue('--desk').trim();
  const paper=palette.getPropertyValue('--home-paper').trim()||desk;
  const backdrop=modal?[getComputedStyle(modal,'::backdrop').backgroundColor]:[];
  const resultDim=resultVisible?[getComputedStyle(document.getElementById('result-dim')!).backgroundColor]:[];
  const top=tint(home?paper:desk,backdrop);
  const bottom=tint(hasTabs?paper:desk,[...resultDim,...backdrop]);
  void windowBridge.paintDesk({dark,top,bottom}).catch(() => {});
}
