package com.danilah.crossmath.ads;

import android.app.Activity;
import android.content.Context;
import android.os.Handler;
import android.os.SystemClock;
import android.util.AtomicFile;
import android.util.Log;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import com.danilah.crossmath.BuildConfig;
import com.yandex.mobile.ads.common.*;
import com.yandex.mobile.ads.banner.*;
import com.yandex.mobile.ads.rewarded.*;
import com.yandex.mobile.ads.interstitial.*;
import java.io.File;
import java.util.List;
import java.util.concurrent.Executor;

/** Shared SDK adapter. Each build variant supplies its own placement IDs. */
public final class YandexDemoProvider implements CrossmathAdProvider {
 private static final String BANNER=BuildConfig.YANDEX_BANNER_ID,INTER=BuildConfig.YANDEX_INTERSTITIAL_ID,REWARD=BuildConfig.YANDEX_REWARDED_ID;
 private final Context context;private final Executor io;private final Handler main;
 private Activity activity;private Events events;
 private boolean disposed,initialized,bannerVisible,rewardLoadUnavailable,interLoadUnavailable;
 private static final SdkInitGate PROCESS_INIT=new SdkInitGate();
 private final AdHealth health=new AdHealth();
 @Override public AdHealth.Snapshot healthSnapshot(){return health.snapshot(PROCESS_INIT.health(),configured());}
 private final AdLoadSlot<RewardedAd> rewards=new AdLoadSlot<>();
 private final AdLoadSlot<InterstitialAd> inters=new AdLoadSlot<>();
 private RewardedAdLoader rewardLoader;private InterstitialAdLoader interLoader;
 private SdkShowToken current;private Runnable detachCurrent;
 private FrameLayout bannerFrame;private BannerAdView bannerAd;private String bannerGeometry;
 private long bannerImpressions,bannerRequests;
 private InlineDemoBanner inline;
 private boolean commerce;
 private long bannerGeneration;private final AdLoadSlot<String> bannerLoad=new AdLoadSlot<>();private boolean bannerLoaded;
 public YandexDemoProvider(Context context,Executor io,Handler main){
  this.context=context.getApplicationContext();this.io=io;this.main=main;
 }
 public String name(){return BuildConfig.STORE_RELEASE?"yandex-8.7.0":"yandex-demo-8.7.0";}
 public boolean configured(){return !disposed&&initialized&&PROCESS_INIT.ready();}
 public boolean rewardedReady(){return configured()&&current==null&&rewards.peek()!=null;}
 public boolean interstitialReady(){return configured()&&current==null&&inters.peek()!=null;}
 public boolean bannerReady(){return configured();}
 public boolean supportsWinBonus(){return commerce;}
 public boolean supportsStore(){return commerce;}
 public void start(Activity activity,Events events){
  this.activity=activity;this.events=events;
  // releaseCheck also builds historical/lab payloads; only the RC commerce stamp enables P3.
  try(java.io.InputStream input=context.getAssets().open("public/native-build.json")){
   java.io.ByteArrayOutputStream stamp=new java.io.ByteArrayOutputStream();
   byte[] buffer=new byte[1024];int count;
   while((count=input.read(buffer))!=-1)stamp.write(buffer,0,count);
   var build=new org.json.JSONObject(stamp.toString("UTF-8"));
   commerce=build.optBoolean(BuildConfig.STORE_RELEASE?"storeRelease":"demoCommerce",false);
  }catch(Exception ignored){commerce=false;}
  if(commerce)inline=new InlineDemoBanner(activity,main,this::trace,health);

  // As in Solitaire, native startup owns SDK init. The WebView supplies placement intent separately.
  main.post(this::maybeInitialize);
  io.execute(this::removeLegacyChoices);
 }
 private void removeLegacyChoices(){
  File base=new File(context.getNoBackupFilesDir(),"crossmath-ad-choices-v1.bin");
  new AtomicFile(base).delete();
  if(new File(base+".bak").exists()&&!new File(base+".bak").delete()){
   Log.i(BuildConfig.STORE_RELEASE?"CrossmathAds":"CrossmathAdsDemo","legacy_choices.cleanup_failed");return;
  }
  boolean removed=!base.exists()&&!new File(base+".new").exists();
  Log.i(BuildConfig.STORE_RELEASE?"CrossmathAds":"CrossmathAdsDemo",removed?"legacy_choices.cleanup_complete":"legacy_choices.cleanup_failed");
 }
 public void refresh(){maybeInitialize();if(configured()&&foreground())preload();}
 private boolean foreground(){return !disposed&&activity!=null&&!activity.isFinishing()&&activity.getWindow().getDecorView().hasWindowFocus();}
 private void maybeInitialize(){
  if(disposed||activity==null||initialized)return;
  if(PROCESS_INIT.ready()){finishInitialization();return;}
  long token=PROCESS_INIT.begin(now());if(token<0)return;
  main.postDelayed(()->{if(PROCESS_INIT.expired(token,now()))trace("sdk.initialize slow; callback still pending");},30000);
  try{
   // Use restricted delivery in both variants. The game does not infer consent or location.
   YandexAds.setUserConsent(false);
   YandexAds.setAgeRestricted(true);
   YandexAds.setLocationTracking(false);
   trace(BuildConfig.STORE_RELEASE?"sdk.initialize requested; managed store startup":"sdk.initialize requested; managed demo startup");
   YandexAds.initialize(context,()->main.post(()->{
   if(PROCESS_INIT.complete(token)&&!disposed)finishInitialization();
  }));}catch(RuntimeException error){PROCESS_INIT.disable();trace("sdk.initialize unknown; unavailable until process restart");}
 }
 private void finishInitialization(){
  initialized=true;trace("sdk.initialized "+YandexAds.getLibraryVersion());if(foreground())preload();changed();
 }
 private void preload(){
  if(!configured()||!foreground())return;
  if(rewardLoader==null)rewardLoader=new RewardedAdLoader(context);
  if(interLoader==null)interLoader=new InterstitialAdLoader(context);
  long r=rewardLoadUnavailable?-1:rewards.begin(now());if(r>=0){health.attempted(AdDiagnostic.Format.rewarded);trace("rewarded.request");
   main.postDelayed(()->{if(!disposed&&rewards.expired(r,now())){health.result(AdDiagnostic.Format.rewarded,AdHealth.Result.timeout);retireRewardLoad(r);diagnostic(AdDiagnostic.Format.rewarded,AdDiagnostic.Phase.load_result,"rewarded:"+r,AdDiagnostic.Outcome.timeout);trace("rewarded.load_timeout; reserve retry");changed();}},AdLoadSlot.WATCHDOG_MS);
   try{rewardLoader.loadAd(request(REWARD),new RewardedAdLoadListener(){
   public void onAdLoaded(RewardedAd ad){main.post(()->{if(!disposed&&rewards.loaded(r,ad)){health.result(AdDiagnostic.Format.rewarded,AdHealth.Result.loaded);diagnostic(AdDiagnostic.Format.rewarded,AdDiagnostic.Phase.load_result,"rewarded:"+r,AdDiagnostic.Outcome.loaded);trace("rewarded.loaded");changed();}else if(ad!=rewards.peek()&&current==null)ad.setAdEventListener(null);});}
   public void onAdFailedToLoad(AdRequestError error){main.post(()->{if(!disposed&&rewards.failed(r,now())){health.result(AdDiagnostic.Format.rewarded,AdHealth.Result.failed);diagnostic(AdDiagnostic.Format.rewarded,AdDiagnostic.Phase.load_result,"rewarded:"+r,AdDiagnostic.Outcome.failed);trace("rewarded.load_failed code="+error.getCode());changed();}});}
  });}catch(RuntimeException error){health.result(AdDiagnostic.Format.rewarded,AdHealth.Result.exception);trace("rewarded.load_exception");retireRewardLoad(r);}}
  long i=interLoadUnavailable?-1:inters.begin(now());if(i>=0){health.attempted(AdDiagnostic.Format.interstitial);trace("interstitial.request");
   main.postDelayed(()->{if(!disposed&&inters.expired(i,now())){health.result(AdDiagnostic.Format.interstitial,AdHealth.Result.timeout);retireInterLoad(i);diagnostic(AdDiagnostic.Format.interstitial,AdDiagnostic.Phase.load_result,"interstitial:"+i,AdDiagnostic.Outcome.timeout);trace("interstitial.load_timeout; reserve retry");changed();}},AdLoadSlot.WATCHDOG_MS);
   try{interLoader.loadAd(request(INTER),new InterstitialAdLoadListener(){
   public void onAdLoaded(InterstitialAd ad){main.post(()->{if(!disposed&&inters.loaded(i,ad)){health.result(AdDiagnostic.Format.interstitial,AdHealth.Result.loaded);diagnostic(AdDiagnostic.Format.interstitial,AdDiagnostic.Phase.load_result,"interstitial:"+i,AdDiagnostic.Outcome.loaded);trace("interstitial.loaded");changed();}else if(ad!=inters.peek()&&current==null)ad.setAdEventListener(null);});}
   public void onAdFailedToLoad(AdRequestError error){main.post(()->{if(!disposed&&inters.failed(i,now())){health.result(AdDiagnostic.Format.interstitial,AdHealth.Result.failed);diagnostic(AdDiagnostic.Format.interstitial,AdDiagnostic.Phase.load_result,"interstitial:"+i,AdDiagnostic.Outcome.failed);trace("interstitial.load_failed code="+error.getCode());changed();}});}
  });}catch(RuntimeException error){health.result(AdDiagnostic.Format.interstitial,AdHealth.Result.exception);trace("interstitial.load_exception");retireInterLoad(i);}}
 }
 private void retireRewardLoad(long token){try{rewardLoader.cancelLoading();rewards.failed(token,now());}catch(RuntimeException error){rewardLoadUnavailable=true;rewards.invalidate();trace("rewarded.cancel unknown; unavailable for this owner");}}
 private void retireInterLoad(long token){try{interLoader.cancelLoading();inters.failed(token,now());}catch(RuntimeException error){interLoadUnavailable=true;inters.invalidate();trace("interstitial.cancel unknown; unavailable for this owner");}}
 public void recover(List<AdReceiptJournal.Receipt> unresolved){/* SDK provides no request-ID/SSV recovery evidence. Unknown stays unknown. */}
 private void qaStep(Fullscreen callbacks,QaFullscreenTrace.Step step){
  if(BuildConfig.QA_FULLSCREEN_TRACE&&!BuildConfig.STORE_RELEASE)try{callbacks.qaStep(step);}catch(RuntimeException ignored){}
 }
 private boolean qaReject(Fullscreen callbacks,boolean condition,QaFullscreenTrace.Step reason){
  if(condition)qaStep(callbacks,reason);return condition;
 }
 public void showRewarded(String requestId,String kind,Fullscreen callbacks){
  qaStep(callbacks,QaFullscreenTrace.Step.PROVIDER_ENTER);
  if(qaReject(callbacks,!rewardedReady(),QaFullscreenTrace.Step.PROVIDER_NOT_READY)||qaReject(callbacks,!foreground(),QaFullscreenTrace.Step.PROVIDER_INACTIVE)||qaReject(callbacks,!supportsReward(kind),QaFullscreenTrace.Step.PROVIDER_UNSUPPORTED)){callbacks.failed();return;}
  qaStep(callbacks,QaFullscreenTrace.Step.PROVIDER_PRECHECK_OK);
  RewardedAd ad=rewards.take();SdkShowToken token=token(true,callbacks,()->ad.setAdEventListener(null));
  ad.setAdEventListener(new RewardedAdEventListener(){
   public void onAdShown(){main.post(()->{qaStep(callbacks,QaFullscreenTrace.Step.SDK_SHOWN_CALLBACK);token.shown();callbacks.shown();trace("rewarded.shown placement="+kind);});}
   public void onAdImpression(ImpressionData data){main.post(()->{qaStep(callbacks,QaFullscreenTrace.Step.SDK_IMPRESSION_CALLBACK);token.impression();callbacks.impression();trace("rewarded.impression placement="+kind);});}
   public void onAdClicked(){}
   public void onRewarded(Reward reward){main.post(()->{qaStep(callbacks,QaFullscreenTrace.Step.SDK_EARNED_CALLBACK);trace("rewarded.earned_callback placement="+kind);token.earned();});}
   public void onAdDismissed(){main.post(()->{qaStep(callbacks,QaFullscreenTrace.Step.SDK_DISMISS_CALLBACK);trace("rewarded.dismissed placement="+kind);token.close();});}
   public void onAdFailedToShow(AdError error){main.post(()->{qaStep(callbacks,QaFullscreenTrace.Step.SDK_SHOW_FAILED_CALLBACK);trace("rewarded.show_failed");token.failedToShow();});}
  });
  qaStep(callbacks,QaFullscreenTrace.Step.LISTENER_SET);
  // No async gap between authority and the actual SDK show; rejected leases never call show.
  if(!token.admit(callbacks::willOpen)){qaStep(callbacks,QaFullscreenTrace.Step.TOKEN_ADMIT_REFUSED);token.fail();return;}
  qaStep(callbacks,QaFullscreenTrace.Step.TOKEN_ADMIT_OK);
  try{qaStep(callbacks,QaFullscreenTrace.Step.SDK_SHOW_ENTER);ad.show(activity);qaStep(callbacks,QaFullscreenTrace.Step.SDK_SHOW_RETURNED);}catch(RuntimeException error){qaStep(callbacks,QaFullscreenTrace.Step.SDK_SHOW_THREW);trace("rewarded.show unknown; awaiting SDK terminal");token.uncertain();}
 }
 public void showInterstitial(Fullscreen callbacks){
  if(!interstitialReady()||!foreground()){callbacks.failed();return;}
  InterstitialAd ad=inters.take();SdkShowToken token=token(false,callbacks,()->ad.setAdEventListener(null));
  ad.setAdEventListener(new InterstitialAdEventListener(){
   public void onAdShown(){main.post(()->{token.shown();callbacks.shown();trace("interstitial.shown");});}
   public void onAdImpression(ImpressionData data){main.post(()->{token.impression();callbacks.impression();trace("interstitial.impression");});}
   public void onAdClicked(){}
   public void onAdDismissed(){main.post(()->{trace("interstitial.dismissed");token.close();});}
   public void onAdFailedToShow(AdError error){main.post(()->{trace("interstitial.show_failed");token.failedToShow();});}
  });
  if(!token.admit(callbacks::willOpen)){token.fail();return;}
  try{ad.show(activity);}catch(RuntimeException error){trace("interstitial.show unknown; awaiting SDK terminal");token.uncertain();}
 }
 private SdkShowToken token(boolean rewarded,Fullscreen c,Runnable detach){
  final SdkShowToken[] holder=new SdkShowToken[1];
  SdkShowToken token=new SdkShowToken(rewarded,()->!disposed,c::earned,()->{end(holder[0],detach);c.failed();},outcome->{end(holder[0],detach);c.terminal(outcome);});
  holder[0]=token;current=token;detachCurrent=detach;changed();return token;
 }
 private void end(SdkShowToken token,Runnable detach){try{detach.run();}catch(RuntimeException error){trace("terminal.listener detach failed");}if(current==token){current=null;detachCurrent=null;changed();}}
 public View banner(int widthPx){
  if(!configured()||!foreground()||widthPx<=0)return null;
  float density=activity.getResources().getDisplayMetrics().density;
  int dp=Math.max(1,(int)Math.floor(widthPx/density));
  BannerAdSize size=commerce?BannerAdSize.inline(activity,dp,50):BannerAdSize.sticky(activity,dp);
  int height=size.getHeightInPixels(activity);
  String geometry=widthPx+":"+activity.getResources().getDisplayMetrics().densityDpi+":"+height+":"+activity.getResources().getConfiguration().orientation;
  if(!geometry.equals(bannerGeometry)){
   destroyBanner();bannerGeometry=geometry;long generation=++bannerGeneration;
   bannerFrame=new FrameLayout(activity);bannerFrame.setMinimumHeight(height);bannerFrame.setLayoutParams(new ViewGroup.LayoutParams(widthPx,height));
   trace("banner.reserved width_px="+widthPx+" height_px="+height+" generation="+generation);
  }
  if(bannerAd==null){++bannerGeneration;bannerAd=new BannerAdView(activity);bannerAd.setAdSize(size);bannerAd.setAutomaticRefreshingEnabled(!commerce&&bannerVisible);
   bannerFrame.addView(bannerAd,new FrameLayout.LayoutParams(size.getWidthInPixels(activity),height,android.view.Gravity.BOTTOM|android.view.Gravity.CENTER_HORIZONTAL));}
  if(!bannerLoaded){long token=bannerLoad.begin(now());if(token>=0){
   long generation=bannerGeneration;BannerAdView view=bannerAd;++bannerRequests;health.attempted(AdDiagnostic.Format.banner);trace("banner.request");
   main.postDelayed(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd&&bannerLoad.expired(token,now())){
    health.result(AdDiagnostic.Format.banner,AdHealth.Result.timeout);view.setBannerAdEventListener(null);view.destroy();bannerFrame.removeView(view);bannerAd=null;++bannerGeneration;bannerLoad.failed(token,now());diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.load_result,"banner:"+generation+":"+token,AdDiagnostic.Outcome.timeout);trace("banner.load_timeout; retired SDK view; reserve retained");changed();
   }},AdLoadSlot.WATCHDOG_MS);
   view.setBannerAdEventListener(new BannerAdEventListener(){
    public void onAdLoaded(){main.post(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd){if(!bannerLoaded){if(!bannerLoad.loaded(token,"loaded"))return;health.result(AdDiagnostic.Format.banner,AdHealth.Result.loaded);}bannerLoaded=true;diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.load_result,"banner:"+generation+":"+token,AdDiagnostic.Outcome.loaded);trace("banner.loaded");changed();}});}
    public void onAdFailedToLoad(AdRequestError error){main.post(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd&&!bannerLoaded){if(bannerLoad.failed(token,now()))health.result(AdDiagnostic.Format.banner,AdHealth.Result.failed);diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.load_result,"banner:"+generation+":"+token,AdDiagnostic.Outcome.failed);trace("banner.load_failed code="+error.getCode()+"; reserve retained");}});}
    public void onAdClicked(){}
    public void onImpression(ImpressionData data){main.post(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd){if(events!=null&&events.diagnosticsEnabled())diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.impression,"banner:"+generation+":"+(++bannerImpressions),AdDiagnostic.Outcome.none);trace("banner.impression");}});}
   });
   try{view.loadAd(request(BANNER));}catch(RuntimeException error){trace("banner.load_exception");if(bannerLoad.failed(token,now()))health.result(AdDiagnostic.Format.banner,AdHealth.Result.exception);}
  }}
  return bannerFrame;
 }
 public View inlineBanner(int widthPx,int maxHeightPx){
  return inline!=null&&configured()&&foreground()?inline.view(widthPx,maxHeightPx):null;
 }

 public void bannerVisible(boolean visible){if(bannerVisible!=visible){bannerVisible=visible;trace(visible?"banner.view_visible (paint unverified)":"banner.hidden");if(bannerAd!=null&&!commerce)bannerAd.setAutomaticRefreshingEnabled(visible);}}
 public String bannerDrawIdentity(){
  return " sdkView="+(bannerAd==null?0:System.identityHashCode(bannerAd))+" generation="+bannerGeneration
   +" requests="+bannerRequests+" loaded="+bannerLoaded;
 }
 private void destroyBanner(){++bannerGeneration;bannerLoad.invalidate();bannerLoaded=false;bannerGeometry=null;
  if(bannerAd!=null){bannerAd.setBannerAdEventListener(null);bannerAd.destroy();bannerAd=null;}if(bannerFrame!=null)bannerFrame.removeAllViews();bannerFrame=null;
 }
 private void invalidateCaches(){RewardedAd r=rewards.invalidate();if(r!=null)r.setAdEventListener(null);InterstitialAd i=inters.invalidate();if(i!=null)i.setAdEventListener(null);
  if(rewardLoader!=null)rewardLoader.cancelLoading();if(interLoader!=null)interLoader.cancelLoading();destroyBanner();if(inline!=null)inline.clear();
 }
 public void dispose(){disposed=true;invalidateCaches();if(detachCurrent!=null)detachCurrent.run();detachCurrent=null;current=null;events=null;activity=null;}
 private static AdRequest request(String id){return new AdRequest.Builder(id).build();}
 private static long now(){return SystemClock.elapsedRealtime();}
 private void changed(){if(!disposed&&events!=null)events.availabilityChanged();}
 private void diagnostic(AdDiagnostic.Format format,AdDiagnostic.Phase phase,String operation,AdDiagnostic.Outcome outcome){if(!disposed&&events!=null)try{events.diagnostic(format,phase,operation,outcome);}catch(RuntimeException ignored){/* optional diagnostics */}}
 private void trace(String message){if(!disposed)Log.i(BuildConfig.STORE_RELEASE?"CrossmathAds":"CrossmathAdsDemo",message);}
}
