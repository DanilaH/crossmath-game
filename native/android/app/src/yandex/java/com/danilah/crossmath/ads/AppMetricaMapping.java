package com.danilah.crossmath.ads;

import android.content.Context;
import android.content.SharedPreferences;
import com.danilah.crossmath.BuildConfig;
import io.appmetrica.analytics.AppMetrica;
import io.appmetrica.analytics.AppMetricaConfig;

/** Production activation is optional and starts only after the user enables it. */
public final class AppMetricaMapping {
    private static boolean activated;
    private static boolean activationAttempted;

    private AppMetricaMapping() {}

    public static boolean hasKey(){return !BuildConfig.INTERNAL_ANALYTICS_KEY.isEmpty();}

    public static boolean consent(Context context) {
        return settings(context).getBoolean("analytics_allowed", false);
    }

    public static synchronized boolean setConsent(Context context, boolean allowed) {
        // Commit explicit choice before SDK operations. Revocation also suspends immediately.
        boolean saved=settings(context).edit().putBoolean("analytics_allowed", allowed).commit();
        if(!allowed) suspend();
        return saved;
    }

    public static synchronized void suspend() {
        if (activated || activationAttempted) AppMetrica.setDataSendingEnabled(false);
    }

    public static synchronized ProductAnalytics connect(Context context) {
        if (BuildConfig.INTERNAL_ANALYTICS_KEY.isEmpty()
                || BuildConfig.STORE_RELEASE && !consent(context)) return ProductAnalytics.DISABLED;
        if (!activated) {
            // If activate threw after a partial SDK startup, retry only after process restart.
            if(activationAttempted) throw new IllegalStateException("SDK activation unavailable");
            activationAttempted=true;
            var configuration = AppMetricaConfig.newConfigBuilder(BuildConfig.INTERNAL_ANALYTICS_KEY)
                    .withLocationTracking(false).withAppOpenTrackingEnabled(false).withCrashReporting(false)
                    .withAdvIdentifiersTracking(false).build();
            AppMetrica.activate(context.getApplicationContext(), configuration);
            activated = true;
        } else if (BuildConfig.STORE_RELEASE) {
            AppMetrica.setDataSendingEnabled(true);
        }
        return (name, fields) -> {
            AppMetrica.reportEvent(name, fields);
            return true;
        };
    }

    private static SharedPreferences settings(Context context) {
        return context.getSharedPreferences("crossmath_privacy_v1", Context.MODE_PRIVATE);
    }
}
