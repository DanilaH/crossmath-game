import {Capacitor,registerPlugin} from '@capacitor/core';
import type {PluginListenerHandle} from '@capacitor/core';
import type {ReminderEntry} from '../meta/notifications';
import type {ReminderChannel} from '../meta/dailyEngagement';

export interface AndroidReminder {
  capabilities():Promise<{league:boolean}>;
  initialEntry():Promise<{open:boolean;entry?:ReminderEntry}>;
  requestPermission(options:{channel:ReminderChannel}):Promise<{granted:boolean}>;
  addListener(event:'dailyOpen'|'leagueOpen',listener:(entry?:ReminderEntry)=>void):Promise<PluginListenerHandle>;
}

export function androidReminder():AndroidReminder|undefined{
  if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('CrossmathReminder'))return;
  return registerPlugin<AndroidReminder>('CrossmathReminder');
}
