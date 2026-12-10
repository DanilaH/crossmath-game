package com.danilah.crossmath;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;

/** Local, opt-in diagnostics on the releaseCheck acceptance device. */
final class StartupQa {
  private static final String TAG = "CrossmathStartupQA";
  private final Handler main = new Handler(Looper.getMainLooper());
  private final AtomicLong posted = new AtomicLong();
  private final ScheduledExecutorService sampler = Executors.newSingleThreadScheduledExecutor(r -> {
    Thread thread = new Thread(r, "crossmath-startup-diagnostics");
    thread.setDaemon(true);
    return thread;
  });
  private final Runnable heartbeat = () -> posted.set(0);

  StartupQa() {
    sampler.scheduleWithFixedDelay(this::sample, 0, 250, TimeUnit.MILLISECONDS);
    sampler.schedule(this::close, 75, TimeUnit.SECONDS);
  }

  void mark(String message) {
    Log.i(TAG, "at=" + SystemClock.uptimeMillis() + " " + message);
  }

  private void sample() {
    long now = SystemClock.uptimeMillis();
    if (posted.compareAndSet(0, now)) {
      main.post(heartbeat);
      return;
    }
    long since = posted.get();
    if (since == 0 || now - since <= 1000) return;
    Thread thread = Looper.getMainLooper().getThread();
    StringBuilder trace = new StringBuilder("heartbeat delayed=" + (now - since) + " state=" + thread.getState());
    for (StackTraceElement frame : thread.getStackTrace()) trace.append("\n  at ").append(frame);
    mark(trace.toString());
  }

  void close() {
    sampler.shutdownNow();
    main.removeCallbacks(heartbeat);
  }
}
