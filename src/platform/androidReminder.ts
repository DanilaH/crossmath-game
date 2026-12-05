import {Capacitor,registerPlugin} from '@capacitor/core';
import type {PluginListenerHandle} from '@capacitor/core';

export interface AndroidReminder {
  initialEntry():Promise<{open:boolean}>;
  requestPermission():Promise<{granted:boolean}>;
  addListener(event:'dailyOpen',listener:()=>void):Promise<PluginListenerHandle>;
}

export function androidReminder():AndroidReminder|undefined{
  if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('CrossmathReminder'))return;
  return registerPlugin<AndroidReminder>('CrossmathReminder');
}
