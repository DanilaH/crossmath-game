import {Capacitor,registerPlugin} from '@capacitor/core';
import {Measurements} from './events';
import type {ProductEvent} from './events';

interface NativeAnalytics {
  configuration():Promise<{channel:'disabled'|'test'}>;
  report(input:{event:Readonly<ProductEvent>}):Promise<void>;
}

/** Native configuration is authoritative. The default demo, web and production are off. */
export async function connectAndroidAnalytics():Promise<Measurements|undefined>{
  if(Capacitor.getPlatform()!=='android'||!Capacitor.isPluginAvailable('CrossmathAnalytics'))return;
  const bridge=registerPlugin<NativeAnalytics>('CrossmathAnalytics');
  try{
    if((await bridge.configuration()).channel==='test')return new Measurements({send:event=>bridge.report({event})},'test');
  }catch{/* telemetry cannot delay startup or recovery */}
}
