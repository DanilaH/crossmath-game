package com.danilah.crossmath;

import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewTreeObserver;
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
  private int top, bottom;
  private GradientDrawable decorPaint, contentPaint;
  private final ViewTreeObserver.OnPreDrawListener appearanceGuard=()->{
    repairAppearance();
    return true;
  };

  @Override protected void load() {
    WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
    webView.getSettings().setTextZoom(100);
    webView.setBackgroundColor(dark ? 0xff263143 : Color.WHITE);
    super.load();
  }

  @Override public void onCreate(Bundle savedInstanceState) {
    dark = getPreferences(MODE_PRIVATE).getBoolean("darkDesk", false);
    top=bottom=dark?0xff263143:Color.WHITE;
    SplashScreen.installSplashScreen(this);
    registerPlugin(GameStoragePlugin.class);
    registerPlugin(CrossmathAdsPlugin.class);
    registerPlugin(CrossmathAnalyticsPlugin.class);
    registerPlugin(CrossmathReviewPlugin.class);
    registerPlugin(CrossmathReminderPlugin.class);
    registerPlugin(CrossmathHapticsPlugin.class);
    registerPlugin(CrossmathWindowPlugin.class);
    super.onCreate(savedInstanceState);
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
    View content = findViewById(android.R.id.content);
    getWindow().getDecorView().getViewTreeObserver().addOnPreDrawListener(appearanceGuard);
    paintDesk(dark,top,bottom);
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
    repairAppearance();
    restoreImmersive();
  }

  @Override public void onStart(){super.onStart();DailyReminder.visible(true);}
  @Override public void onStop(){DailyReminder.visible(false);super.onStop();}

  @Override public void onConfigurationChanged(Configuration configuration) {
    super.onConfigurationChanged(configuration);
    ViewCompat.requestApplyInsets(findViewById(android.R.id.content));
    repairAppearance();
    restoreImmersive();
  }

  @Override public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused) { repairAppearance(); restoreImmersive(); }
  }

  void paintDesk(boolean useDark,int topColor,int bottomColor) {
    if (dark != useDark) {
      dark = useDark;
      getPreferences(MODE_PRIVATE).edit().putBoolean("darkDesk", dark).apply();
    }
    if(decorPaint==null||top!=topColor||bottom!=bottomColor){
      top=topColor;bottom=bottomColor;
      decorPaint=edgePaint();contentPaint=edgePaint();
      View content=findViewById(android.R.id.content);
      if(content!=null)setBackgroundPreservingPadding(content,contentPaint);
      WebView web=findViewById(com.getcapacitor.android.R.id.webview);
      if(web!=null)web.setBackgroundColor(top);
    }
    if(Build.VERSION.SDK_INT>=29){
      getWindow().setStatusBarContrastEnforced(false);
      getWindow().setNavigationBarContrastEnforced(false);
    }
    repairAppearance();
  }

  private GradientDrawable edgePaint(){
    return new GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,new int[]{top,top,bottom,bottom});
  }

  private void repairAppearance(){
    if(decorPaint==null)return;
    View decor=getWindow().getDecorView();
    if(decor.getBackground()!=decorPaint)setBackgroundPreservingPadding(decor,decorPaint);
    WindowInsetsControllerCompat controller=WindowCompat.getInsetsController(getWindow(),decor);
    if(controller.isAppearanceLightStatusBars()==dark)controller.setAppearanceLightStatusBars(!dark);
    if(controller.isAppearanceLightNavigationBars()==dark)controller.setAppearanceLightNavigationBars(!dark);
  }

  private static void setBackgroundPreservingPadding(View view,android.graphics.drawable.Drawable paint){
    int left=view.getPaddingLeft(),top=view.getPaddingTop(),right=view.getPaddingRight(),bottom=view.getPaddingBottom();
    view.setBackground(paint);
    view.setPadding(left,top,right,bottom);
  }

  @Override public void onDestroy(){
    ViewTreeObserver observer=getWindow().getDecorView().getViewTreeObserver();
    if(observer.isAlive())observer.removeOnPreDrawListener(appearanceGuard);
    super.onDestroy();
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
