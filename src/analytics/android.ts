import {Capacitor,registerPlugin} from '@capacitor/core';
import {Measurements} from './events';
import type {ProductEvent} from './events';

interface AnalyticsConfiguration {
  channel: 'disabled' | 'test' | 'production';
  allowed: boolean;
}

interface NativeAnalytics {
  configuration(): Promise<AnalyticsConfiguration>;
  setConsent(input: {allowed: boolean}): Promise<AnalyticsConfiguration>;
  report(input: {event: Readonly<ProductEvent>}): Promise<void>;
}

/** Native configuration is authoritative. Web and unprovisioned builds are off. */
export function androidAnalytics() {
  if (Capacitor.getPlatform() !== 'android' || !Capacitor.isPluginAvailable('CrossmathAnalytics')) return;
  const bridge = registerPlugin<NativeAnalytics>('CrossmathAnalytics');
  return {
    configuration: () => bridge.configuration(),
    setConsent: (allowed: boolean) => bridge.setConsent({allowed}),
    measurements({channel}: AnalyticsConfiguration): Measurements | undefined {
      if (channel !== 'disabled') return new Measurements({send: event => bridge.report({event})}, channel);
    },
  };
}
