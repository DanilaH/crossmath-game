import { Capacitor, registerPlugin } from '@capacitor/core';

const windowBridge = registerPlugin<{paintDesk(options:{dark:boolean;top:string;bottom:string}):Promise<void>}>('CrossmathWindow');

export function paintAndroidDesk(dark:boolean,hub:boolean,hasTabs:boolean):void {
  if (Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('CrossmathWindow')) {
    const palette=getComputedStyle(document.body);
    const desk=palette.getPropertyValue('--desk').trim();
    const paper=palette.getPropertyValue('--home-paper').trim();
    const top=hub?paper||desk:desk;
    const bottom=hasTabs?paper||desk:top;
    const hex=(color:string)=>color==='#fff'?'#ffffff':color;
    void windowBridge.paintDesk({dark,top:hex(top),bottom:hex(bottom)}).catch(() => {});
  }
}
