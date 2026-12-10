package com.danilah.crossmath.ads;
import android.content.Context;
import com.danilah.crossmath.BuildConfig;
import io.appmetrica.analytics.AppMetrica;
import io.appmetrica.analytics.AppMetricaConfig;

/** Only the explicitly provisioned internal test APK can activate this adapter. */
public final class AppMetricaMapping {
 private AppMetricaMapping(){}

 public static ProductAnalytics connect(Context context){
  if(BuildConfig.INTERNAL_ANALYTICS_KEY.isEmpty())return ProductAnalytics.DISABLED;
  var configuration=AppMetricaConfig.newConfigBuilder(BuildConfig.INTERNAL_ANALYTICS_KEY)
      .withLocationTracking(false).withAppOpenTrackingEnabled(false).withCrashReporting(false)
      .withAdvIdentifiersTracking(false).build();
  AppMetrica.activate(context.getApplicationContext(),configuration);
  return (name,fields)->{AppMetrica.reportEvent(name,fields);return true;};
 }
}
