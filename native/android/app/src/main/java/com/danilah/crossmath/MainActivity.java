package com.danilah.crossmath;

import android.content.res.Configuration;
import android.graphics.Color;
import android.util.Log;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import android.os.Bundle;
import android.os.SystemClock;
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
import org.json.JSONException;
import org.json.JSONObject;

/** The native content root owns safe insets and paints behind them. */
public class MainActivity extends BridgeActivity {
  private boolean dark;
  private int[][] edges;
  private EdgeSurfaceDrawable contentPaint;
  private boolean statusDarkIcons,navigationDarkIcons;
  private boolean traceEdges;
  private String lastTrace;
  private WebView web;
  private StartupQa startupQa;
  private WindowInsetsCompat latestInsets;
  private String lastInsetTrace;
  private record Palette(long revision, boolean dark, int[][] edges) {}
  private Palette latestPalette, drawablePalette;
  private long visualRequest, appliedRevision, preparedRevision, prepareDeadline;
  private record ResourceWriteProbe(int revision,CountDownLatch latch) {}
  private volatile ResourceWriteProbe resourceWriteProbe;
  private final AtomicBoolean resourceWriteUsed=new AtomicBoolean();
  private final View.OnLayoutChangeListener edgeLayout=(v,l,t,r,b,ol,ot,or,ob)->{
    if(contentPaint!=null)contentPaint.invalidateSelf();
    traceInsets();
  };
  private final ViewTreeObserver.OnPreDrawListener appearanceGuard=()->{
    if(preparedRevision>appliedRevision&&(drawablePalette==null||drawablePalette.revision()<preparedRevision)){
      if(hasWindowFocus()&&SystemClock.uptimeMillis()<prepareDeadline)return false;
      // A detached or failed bridge must never leave the old frame held indefinitely.
      qaMark("palette.prepare.abandoned " + preparedRevision);
      preparedRevision=0;
    }
    if(drawablePalette!=null&&drawablePalette==latestPalette){
      Palette palette=drawablePalette;
      drawablePalette=null;
      appliedRevision=palette.revision();
      paintDesk(palette.dark(),palette.edges());
    }else repairAppearance();
    return true;
  };

  @Override protected void load() {
    qaMark("bridge.load.begin");
    WebView webView = findViewById(com.getcapacitor.android.R.id.webview);
    webView.getSettings().setTextZoom(100);
    webView.setBackgroundColor(dark ? 0xff263143 : Color.WHITE);
    super.load();
    qaMark("bridge.load.end");
  }

  @Override public void onCreate(Bundle savedInstanceState) {
    traceEdges=getIntent().getBooleanExtra("crossmath_banner_qa",false);
    if(traceEdges && BuildConfig.APPLICATION_ID.endsWith(".releasecheck")) startupQa=new StartupQa();
    qaMark("activity.create.begin");
    dark = getPreferences(MODE_PRIVATE).getBoolean("darkDesk", false);
    int startup=dark?0xff263143:Color.WHITE;
    edges=new int[][]{{startup,startup},{startup,startup},{startup,startup},{startup,startup}};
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
    web=findViewById(com.getcapacitor.android.R.id.webview);
    if(web!=null)web.addOnLayoutChangeListener(edgeLayout);
    contentPaint=new EdgeSurfaceDrawable(content,web,edges);
    setBackgroundPreservingPadding(content,contentPaint);
    getWindow().getDecorView().getViewTreeObserver().addOnPreDrawListener(appearanceGuard);
    paintDesk(dark,edges);
    ViewCompat.setOnApplyWindowInsetsListener(content, (view, insets) -> {
      // Transient bars overlay the window. Stable cutout and navigation gesture
      // boundaries are safe once, including when the system bars are hidden.
      latestInsets=insets;
      int previousTop=view.getPaddingTop();
      Insets safe = Insets.max(
          insets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.displayCutout()),
          insets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures()));
      if (view.getPaddingLeft() != safe.left || view.getPaddingTop() != safe.top
          || view.getPaddingRight() != safe.right || view.getPaddingBottom() != safe.bottom) {
        view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
      }
      if(previousTop!=safe.top&&web!=null){
        web.evaluateJavascript("document.documentElement?.toggleAttribute('data-native-top-inset',"+(safe.top>0)+")",null);
      }
      traceInsets();
      return WindowInsetsCompat.CONSUMED;
    });
    ViewCompat.requestApplyInsets(content);
    restoreImmersive();
    qaMark("activity.create.end");
  }

  @Override public void onResume() {
    super.onResume();
    repairAppearance();
    restoreImmersive();
    agreeWithWebView();
  }

  @Override public void onStart(){super.onStart();DailyReminder.visible(true);}
  @Override public void onStop(){DailyReminder.visible(false);super.onStop();}

  @Override public void onConfigurationChanged(Configuration configuration) {
    super.onConfigurationChanged(configuration);
    if(web!=null)web.getSettings().setTextZoom(100);
    ViewCompat.requestApplyInsets(findViewById(android.R.id.content));
    repairAppearance();
    restoreImmersive();
    agreeWithWebView();
  }

  @Override public void onWindowFocusChanged(boolean focused) {
    qaMark("window.focus.begin " + focused);
    super.onWindowFocusChanged(focused);
    if (focused) { repairAppearance(); restoreImmersive(); agreeWithWebView(); }
    qaMark("window.focus.end " + focused);
  }

  boolean qaEnabled() { return startupQa != null; }
  int topInset() { return findViewById(android.R.id.content).getPaddingTop(); }
  void qaMark(String message) { if (startupQa != null) startupQa.mark(message); }

  void qaWebTrace(String phase,String detail){
    qaMark("web."+phase+" "+detail);
    if("ready".equals(phase)){
      int revision=getIntent().getIntExtra("crossmath_qa_resources_revision",-1);
      if(revision>0)resourceWriteProbe=new ResourceWriteProbe(revision,new CountDownLatch(1));
    }
    ResourceWriteProbe probe=resourceWriteProbe;
    if("resourcesRequested".equals(phase)&&probe!=null)probe.latch().countDown();
  }

  void qaBeforePrimaryWrite(String value) throws InterruptedException {
    ResourceWriteProbe probe=resourceWriteProbe;
    if(probe==null||resourceWriteUsed.get())return;
    // The test holds the actual move, even if an elapsed-time checkpoint wins the writer first.
    try{
      JSONObject attempt=new JSONObject(value).optJSONObject("attempt");
      if(attempt==null||attempt.optInt("boardRevision")!=probe.revision())return;
    }catch(JSONException invalid){return;}
    if(!resourceWriteUsed.compareAndSet(false,true))return;
    qaMark("save.qa-held revision="+probe.revision());
    qaMark("save.qa-released-by-intent="+probe.latch().await(40,TimeUnit.SECONDS));
  }

  void preparePalette(long revision){
    if(revision<=Math.max(preparedRevision,appliedRevision)||!hasWindowFocus())return;
    preparedRevision=revision;
    prepareDeadline=SystemClock.uptimeMillis()+2000;
  }

  void queuePalette(long revision,boolean useDark,int[][] paint) {
    if(latestPalette!=null&&revision<=latestPalette.revision())return;
    latestPalette=new Palette(revision,useDark,paint);
    agreeWithWebView();
  }

  private void agreeWithWebView(){
    Palette palette=latestPalette;
    if(palette==null||web==null||!web.isAttachedToWindow()||isDestroyed())return;
    drawablePalette=null;
    long request=++visualRequest;
    web.postVisualStateCallback(request,new WebView.VisualStateCallback(){
      @Override public void onComplete(long completed){
        if(completed!=visualRequest||palette!=latestPalette||isDestroyed())return;
        drawablePalette=palette;
        web.invalidate();
        findViewById(android.R.id.content).invalidate();
      }
    });
  }

  private void paintDesk(boolean useDark,int[][] paint) {
    if(dark!=useDark){
      dark=useDark;
      getPreferences(MODE_PRIVATE).edit().putBoolean("darkDesk",dark).apply();
    }
    edges=paint;
    statusDarkIcons=EdgeSurfaceDrawable.darkIcons(edges[EdgeSurfaceDrawable.TOP]);
    navigationDarkIcons=EdgeSurfaceDrawable.darkIcons(edges[EdgeSurfaceDrawable.BOTTOM]);
    if(contentPaint!=null)contentPaint.setEdges(edges);
    repairAppearance();
  }

  private void repairAppearance(){
    if(contentPaint==null)return;
    View decor=getWindow().getDecorView();
    WindowInsetsControllerCompat controller=WindowCompat.getInsetsController(getWindow(),decor);
    if(controller.isAppearanceLightStatusBars()!=statusDarkIcons)controller.setAppearanceLightStatusBars(statusDarkIcons);
    if(controller.isAppearanceLightNavigationBars()!=navigationDarkIcons)controller.setAppearanceLightNavigationBars(navigationDarkIcons);
    if(traceEdges)traceEdgePaint();
  }

  private void traceEdgePaint(){
    if(web==null||web.getWidth()==0)return;
    int[] at=new int[2];
    web.getLocationOnScreen(at);
    String value="revision="+appliedRevision+" web="+at[0]+","+at[1]+","+web.getWidth()+","+web.getHeight()
        +" top="+Arrays.toString(edges[0])+" bottom="+Arrays.toString(edges[1])
        +" left="+Arrays.toString(edges[2])+" right="+Arrays.toString(edges[3])
        +" statusDark="+statusDarkIcons+" navDark="+navigationDarkIcons
        +" fontScale="+getResources().getConfiguration().fontScale+" textZoom="+web.getSettings().getTextZoom();
    if(value.equals(lastTrace))return;
    lastTrace=value;
    Log.i("CrossmathEdgeQA",value);
  }

  private void traceInsets(){
    if(!qaEnabled()||latestInsets==null||web==null)return;
    var cutout=latestInsets.getDisplayCutout();
    var cutoutSafe=latestInsets.getInsetsIgnoringVisibility(WindowInsetsCompat.Type.displayCutout());
    var gestures=latestInsets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures());
    int status=WindowInsetsCompat.Type.statusBars();
    View content=findViewById(android.R.id.content);
    int[] at=new int[2];web.getLocationOnScreen(at);
    String value="cutout="+cutoutSafe+" bounds="+(cutout==null?"[]":cutout.getBoundingRects())
        +" gestures="+gestures+" status="+latestInsets.getInsets(status)
        +" statusIgnoringVisibility="+latestInsets.getInsetsIgnoringVisibility(status)
        +" statusVisible="+latestInsets.isVisible(status)+" density="+getResources().getDisplayMetrics().density
        +" padding="+content.getPaddingLeft()+","+content.getPaddingTop()+","+content.getPaddingRight()+","+content.getPaddingBottom()
        +" web="+at[0]+","+at[1]+","+web.getWidth()+","+web.getHeight();
    if(!value.equals(lastInsetTrace)){
      lastInsetTrace=value;
      Log.i("CrossmathInsetsQA",value);
    }
  }

  private static void setBackgroundPreservingPadding(View view,android.graphics.drawable.Drawable paint){
    int left=view.getPaddingLeft(),top=view.getPaddingTop(),right=view.getPaddingRight(),bottom=view.getPaddingBottom();
    view.setBackground(paint);
    view.setPadding(left,top,right,bottom);
  }

  @Override public void onDestroy(){
    if(resourceWriteProbe!=null)resourceWriteProbe.latch().countDown();
    if(startupQa!=null)startupQa.close();
    ViewTreeObserver observer=getWindow().getDecorView().getViewTreeObserver();
    if(observer.isAlive())observer.removeOnPreDrawListener(appearanceGuard);
    if(web!=null)web.removeOnLayoutChangeListener(edgeLayout);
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
