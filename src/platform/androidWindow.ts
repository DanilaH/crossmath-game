import { Capacitor, registerPlugin } from '@capacitor/core';

const windowBridge = registerPlugin<{paintDesk(options:{dark:boolean}):Promise<void>}>('CrossmathWindow');

export function paintAndroidDesk(dark:boolean):void {
  if (Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('CrossmathWindow')) {
    void windowBridge.paintDesk({dark}).catch(() => {});
  }
}
