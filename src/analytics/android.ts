import {Capacitor,registerPlugin} from '@capacitor/core';
import {Measurements} from './events';
import type {ProductEvent} from './events';

export interface AnalyticsConfiguration {
  channel: 'disabled' | 'test' | 'production';
  allowed: boolean | null;
  health: string;
  generation: number;
}

interface NativeAnalytics {
  configuration(): Promise<AnalyticsConfiguration>;
  setConsent(input: {allowed: boolean}): Promise<AnalyticsConfiguration>;
  report(input: {event: Readonly<ProductEvent>;generation:number}): Promise<void>;
}

/** Native configuration is authoritative. Web and unprovisioned builds are off. */
export function androidAnalytics() {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('CrossmathAnalytics')) return;
  const bridge = registerPlugin<NativeAnalytics>('CrossmathAnalytics');
  let activeGeneration:number|undefined;
  let cached:{generation:number;channel:AnalyticsConfiguration["channel"];measurements:Measurements}|undefined;
  const stop=()=>{activeGeneration=undefined;cached?.measurements.suspendDelivery();};
  return {
    stop,
    configuration: () => bridge.configuration(),
    setConsent: (allowed: boolean) => {if(!allowed)stop();return bridge.setConsent({allowed});},
    measurements({channel,health,generation}: AnalyticsConfiguration): Measurements | undefined {
      if (health === 'ready' && channel !== 'disabled') {
        if(cached?.generation===generation&&cached.channel===channel){
          activeGeneration=generation;cached.measurements.resumeDelivery();return cached.measurements;
        }
        stop();activeGeneration=generation;
        const measurements=new Measurements({send: event => activeGeneration===generation ? bridge.report({event,generation}):Promise.resolve()}, channel);
        cached={generation,channel,measurements};return measurements;
      }
      stop();
    },
  };
}
