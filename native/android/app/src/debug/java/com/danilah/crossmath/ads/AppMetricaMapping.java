package com.danilah.crossmath.ads;

import android.content.Context;

public final class AppMetricaMapping {
 private AppMetricaMapping(){}
 public static boolean hasKey(){return false;}
 public static boolean consent(Context context){return false;}
 public static boolean setConsent(Context context,boolean allowed){return false;}
 public static void suspend(){}
 public static ProductAnalytics connect(Context context){return ProductAnalytics.DISABLED;}
}
