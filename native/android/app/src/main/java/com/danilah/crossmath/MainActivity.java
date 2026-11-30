package com.danilah.crossmath;

import android.content.res.Configuration;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

/** The native content root owns safe insets and paints behind them. */
public class MainActivity extends BridgeActivity {
  private boolean dark;

  @Override protected void load() {
    WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
    webView.getSettings().setTextZoom(100);
    webView.setBackgroundColor(dark ? 0xff263143 : 0xffffffff);
    super.load();
  }

  @Override public void onCreate(Bundle savedInstanceState) {
    dark = getPreferences(MODE_PRIVATE).getBoolean("darkDesk", false);
    SplashScreen.installSplashScreen(this);
    registerPlugin(GameStoragePlugin.class);
    registerPlugin(CrossmathAdsPlugin.class);
    registerPlugin(CrossmathHapticsPlugin.class);
    registerPlugin(CrossmathWindowPlugin.class);
    super.onCreate(savedInstanceState);
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    View content = findViewById(android.R.id.content);
    paintDesk(dark);
    ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
      // Transient bars overlay the window. Stable cutout and navigation gesture
      // boundaries are safe once, including when the system bars are hidden.
      Insets safe = Insets.max(
          insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.displayCutout()),
          insets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures()));
      if (view.getPaddingLeft() != safe.left || view.getPaddingTop() != safe.top
          || view.getPaddingRight() != safe.right || view.getPaddingBottom() != safe.bottom) {
        view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
      }
      return WindowInsetsCompat.CONSUMED;
    });
    ViewCompat.requestApplyInsets(content);
    restoreImmersive();
  }

  @Override public void onResume() {
    super.onResume();
    restoreImmersive();
  }

  @Override public void onConfigurationChanged(Configuration configuration) {
    super.onConfigurationChanged(configuration);
    ViewCompat.requestApplyInsets(findViewById(android.R.id.content));
    restoreImmersive();
  }

  @Override public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused) restoreImmersive();
  }

  void paintDesk(boolean useDark) {
    if (dark != useDark) {
      dark = useDark;
      getPreferences(MODE_PRIVATE).edit().putBoolean("darkDesk", dark).apply();
    }
    int color = dark ? 0xff263143 : 0xffffffff;
    getWindow().setBackgroundDrawable(new android.graphics.drawable.ColorDrawable(color));
    View content = findViewById(android.R.id.content);
    if (content != null) content.setBackgroundColor(color);
    View webView = findViewById(com.getcapacitor.android.R.id.webview);
    if (webView != null) webView.setBackgroundColor(color);
    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    controller.setAppearanceLightStatusBars(!dark);
    controller.setAppearanceLightNavigationBars(!dark);
  }

  private void restoreImmersive() {
    if (!hasWindowFocus()) return;
    View decor = getWindow().getDecorView();
    WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(decor);
    if (insets != null && insets.isVisible(WindowInsetsCompat.Type.ime())) return;
    WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), decor);
    controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
    controller.hide(WindowInsetsCompat.Type.systemBars());
  }
}
