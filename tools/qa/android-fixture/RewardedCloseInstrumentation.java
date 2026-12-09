package com.danilah.crossmath.qa;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** Closes the live SDK activity in the same process, before any reward is earned. */
public final class RewardedCloseInstrumentation extends Instrumentation {
    private static final String ACTION = "com.danilah.crossmath.qa.CLOSE_REWARDED";
    private static final String SDK_ACTIVITY = "com.yandex.mobile.ads.common.AdActivity";
    private static final String TAG = "CrossmathBannerCheck";
    private String nonce;
    private Activity resumedAd;

    @Override public void onCreate(Bundle arguments) {
        super.onCreate(arguments);
        nonce = arguments == null ? null : arguments.getString("nonce");
        start();
    }

    @Override public void callActivityOnResume(Activity activity) {
        super.callActivityOnResume(activity);
        if (SDK_ACTIVITY.equals(activity.getClass().getName())) resumedAd = activity;
    }

    @Override public void callActivityOnPause(Activity activity) {
        if (resumedAd == activity) resumedAd = null;
        super.callActivityOnPause(activity);
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        if (Build.VERSION.SDK_INT < 33 || !"user".equals(Build.TYPE)
                || !("ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE))
                || !"com.danilah.crossmath.releasecheck".equals(getTargetContext().getPackageName())
                || nonce == null || !nonce.matches("[0-9]{1,24}")) {
            result.putString("error", "Expected a nonce and the demo APK on a disposable USER emulator");
            finish(Activity.RESULT_CANCELED, result);
            return;
        }
        Context app = getTargetContext().getApplicationContext();
        BroadcastReceiver control = new BroadcastReceiver() {
            @Override public void onReceive(Context context, Intent intent) {
                if (!nonce.equals(intent.getStringExtra("nonce"))) return;
                Activity active = resumedAd;
                if (active == null || active.isFinishing()) {
                    Log.i(TAG, "QA_REWARDED_CLOSE_NO_ACTIVITY_" + nonce);
                    return;
                }
                Log.i(TAG, "QA_REWARDED_CLOSE_FINISH_" + nonce);
                active.finish();
            }
        };
        try {
            runOnMainSync(() -> app.registerReceiver(control, new IntentFilter(ACTION),
                    "android.permission.DUMP", null, Context.RECEIVER_EXPORTED));
            Log.i(TAG, "QA_REWARDED_CLOSE_ARMED_" + nonce);
            // The runner stops this process after observing the SDK terminal
            // callback and inspecting the balance written by the game.
            new CountDownLatch(1).await(240, TimeUnit.SECONDS);
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
        } finally {
            runOnMainSync(() -> app.unregisterReceiver(control));
        }
        finish(Activity.RESULT_OK, result);
    }
}
