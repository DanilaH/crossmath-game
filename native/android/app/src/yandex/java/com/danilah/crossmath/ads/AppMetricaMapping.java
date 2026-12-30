package com.danilah.crossmath.ads;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import com.danilah.crossmath.BuildConfig;
import io.appmetrica.analytics.AppMetrica;
import io.appmetrica.analytics.AppMetricaConfig;

/** Production activation follows the durable privacy preference; unknown upgrades remain off. */
public final class AppMetricaMapping {
    private static boolean activated;
    private static boolean activationAttempted;
    private static final AnalyticsInitialPreference.Guard preferenceGuard=new AnalyticsInitialPreference.Guard();

    private AppMetricaMapping() {}

    public static boolean hasKey(){return !BuildConfig.INTERNAL_ANALYTICS_KEY.isEmpty();}

    public static synchronized boolean consent(Context context) {
        preferenceGuard.requireReadable();
        SharedPreferences prefs=settings(context);
        if(prefs.contains("analytics_allowed"))return prefs.getBoolean("analytics_allowed", false);
        long first=0, updated=0;
        try {
            PackageInfo info=context.getPackageManager().getPackageInfo(context.getPackageName(),0);
            first=info.firstInstallTime;
            updated=info.lastUpdateTime;
        } catch(PackageManager.NameNotFoundException|RuntimeException ignored) {
            // Missing or suspect installation metadata is not evidence of a fresh installation.
        }
        boolean allowed=AnalyticsInitialPreference.resolve(null,first,updated);
        preferenceGuard.beginWrite();
        boolean saved=prefs.edit().putBoolean("analytics_allowed", allowed).commit();
        preferenceGuard.finishWrite(saved);
        if(!saved)
            throw new IllegalStateException("Preference unavailable");
        return allowed;
    }

    public static synchronized boolean setConsent(Context context, boolean allowed) {
        // Commit explicit choice before SDK operations. Revocation also suspends immediately.
        preferenceGuard.beginWrite();
        boolean saved=settings(context).edit().putBoolean("analytics_allowed", allowed).commit();
        preferenceGuard.finishWrite(saved);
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
                    .withNativeCrashReporting(false).withRevenueAutoTrackingEnabled(false)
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
