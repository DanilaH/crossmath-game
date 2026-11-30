package com.danilah.crossmath.ads;
import java.util.Map;
import io.appmetrica.analytics.AppMetrica;
/** Compile-only exact8.6 API mapping. No caller can obtain or invoke the SDK reporter here.
 * Later activation/consent/key handling requires a separately reviewed implementation. */
public final class AppMetricaMapping {
 private interface Reporter {void report(String name,Map<String,Object> fields);}
 @SuppressWarnings("unused") private static final Reporter SDK_API=AppMetrica::reportEvent;
 private AppMetricaMapping(){}
 public static ProductAnalytics disabled(){return ProductAnalytics.DISABLED;}
}
