package com.danilah.crossmath.qa;

import android.app.Activity;
import android.app.Application;
import android.app.Instrumentation;
import android.database.ContentObserver;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.util.Log;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Closes the live SDK activity in the same process, before any reward is earned. */
public final class RewardedCloseInstrumentation extends Instrumentation {
    private static final String SETTING = "crossmath_qa_close_rewarded";
    private static final String SDK_ACTIVITY = "com.yandex.mobile.ads.common.AdActivity";
    private static final String TAG = "CrossmathBannerCheck";
    private String nonce;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        nonce = arguments == null ? null : arguments.getString("nonce");
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        if (!"user".equals(Build.TYPE) || !("ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE))
                || !"com.danilah.crossmath.releasecheck".equals(getTargetContext().getPackageName())
                || nonce == null || !nonce.matches("[0-9]{1,24}")) {
            result.putString("error", "Expected a nonce and the demo APK on a disposable USER emulator");
            finish(Activity.RESULT_CANCELED, result);
            return;
        }
        Application app = (Application) getTargetContext().getApplicationContext();
        Monitor monitor = new Monitor();
        CountDownLatch lifetime = new CountDownLatch(1);
        ContentObserver signal = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override public void onChange(boolean selfChange) {
                if (!nonce.equals(Settings.Global.getString(app.getContentResolver(), SETTING))) return;
                Activity active = monitor.resumedAd;
                if (active == null || !active.hasWindowFocus() || active.isFinishing()) return;
                Log.i(TAG, "QA_REWARDED_CLOSE_FINISH_" + nonce);
                active.finish();
            }
        };
        try {
            runOnMainSync(() -> {
                app.registerActivityLifecycleCallbacks(monitor);
                app.getContentResolver().registerContentObserver(Settings.Global.getUriFor(SETTING), false, signal);
            });
            Log.i(TAG, "QA_REWARDED_CLOSE_ARMED_" + nonce);
            // The outer runner stops the instrumented process once the game's
            // actual SDK dismissal and durable balance have been observed.
            lifetime.await(240, TimeUnit.SECONDS);
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
        } finally {
            runOnMainSync(() -> {
                app.getContentResolver().unregisterContentObserver(signal);
                app.unregisterActivityLifecycleCallbacks(monitor);
            });
        }
        finish(Activity.RESULT_OK, result);
    }

    private static final class Monitor implements Application.ActivityLifecycleCallbacks {
        private Activity resumedAd;
        @Override public void onActivityResumed(Activity activity) {
            if (SDK_ACTIVITY.equals(activity.getClass().getName())) resumedAd = activity;
        }
        @Override public void onActivityPaused(Activity activity) {
            if (resumedAd == activity) resumedAd = null;
        }
        @Override public void onActivityCreated(Activity activity, Bundle state) {}
        @Override public void onActivityStarted(Activity activity) {}
        @Override public void onActivityStopped(Activity activity) {}
        @Override public void onActivitySaveInstanceState(Activity activity, Bundle state) {}
        @Override public void onActivityDestroyed(Activity activity) {}
    }
}
