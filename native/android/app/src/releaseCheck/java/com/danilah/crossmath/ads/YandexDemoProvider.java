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
import com.yandex.mobile.ads.common.*;
import com.yandex.mobile.ads.banner.*;
import com.yandex.mobile.ads.rewarded.*;
import com.yandex.mobile.ads.interstitial.*;
import java.io.*;
import java.util.List;
import java.util.concurrent.Executor;
import java.util.function.Consumer;

/** Actual typed SDK8 adapter. Compiled only into the explicit releaseCheck demo variant. */
public final class YandexDemoProvider implements CrossmathAdProvider,DemoPrivacyControl {
 private static final String BANNER="demo-banner-yandex",INTER="demo-interstitial-yandex",REWARD="demo-rewarded-yandex";
 private final Context context;private final Executor io;private final Handler main;private final AtomicFile privacyFile;
 private Activity activity;private Events events;private PrivacyChoices choices;
 private boolean disposed,privacyLoaded,privacyWriting,requested,initialized,bannerVisible,rewardLoadUnavailable,interLoadUnavailable;
 private static final SdkInitGate PROCESS_INIT=new SdkInitGate();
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
  privacyFile=new AtomicFile(new File(context.getNoBackupFilesDir(),"crossmath-ad-choices-v1.bin"));
 }
 public String name(){return "yandex-demo-8.7.0";}
 public boolean configured(){return !disposed&&initialized&&PROCESS_INIT.ready()&&choices!=null;}
 public boolean rewardedReady(){return configured()&&current==null&&rewards.peek()!=null;}
 public boolean interstitialReady(){return configured()&&current==null&&inters.peek()!=null;}
 public boolean bannerReady(){return configured();}
 public boolean supportsWinBonus(){return commerce;}
 public boolean supportsStore(){return commerce;}
 public boolean privacyLoaded(){return privacyLoaded;}
 public Boolean ageRestricted(){return choices==null?null:choices.ageRestricted;}
 public Boolean userConsent(){return choices==null?null:choices.consent;}
 public void start(Activity activity,Events events){
  this.activity=activity;this.events=events;
  // releaseCheck also builds historical/lab payloads; only the RC commerce stamp enables P3.
  try(java.io.InputStream input=context.getAssets().open("public/native-build.json")){
   java.io.ByteArrayOutputStream stamp=new java.io.ByteArrayOutputStream();
   byte[] buffer=new byte[1024];int count;
   while((count=input.read(buffer))!=-1)stamp.write(buffer,0,count);
   commerce=new org.json.JSONObject(stamp.toString("UTF-8")).optBoolean("demoCommerce",false);
  }catch(Exception ignored){commerce=false;}
  if(commerce)inline=new InlineDemoBanner(activity,main,this::trace);

  io.execute(()->{PrivacyChoices read=null;try{read=PrivacyChoices.decode(privacyFile.readFully());}catch(IOException error){/* absent/corrupt remains unknown */}
   final PrivacyChoices found=read;main.post(()->{if(disposed)return;choices=found;privacyLoaded=true;changed();maybeInitialize();});});
 }
 public void savePrivacy(boolean age,boolean consent,Consumer<Boolean> done){
  if(disposed||!privacyLoaded||privacyWriting){done.accept(false);return;}
  PrivacyChoices next=new PrivacyChoices(age,consent);privacyWriting=true;
  io.execute(()->{boolean ok=false;FileOutputStream out=null;
   try{byte[] bytes=next.encode();out=privacyFile.startWrite();out.write(bytes);privacyFile.finishWrite(out);out=null;ok=PrivacyChoices.confirmed(bytes,privacyFile.readFully());}
   catch(IOException error){/* a failed choice write never authorizes initialization */}finally{if(out!=null)privacyFile.failWrite(out);}
   final boolean confirmed=ok;main.post(()->{privacyWriting=false;if(disposed){done.accept(false);return;}
    if(confirmed){boolean differs=choices==null||choices.ageRestricted!=age||choices.consent!=consent;choices=next;
     if(differs){invalidateCaches();try{applyChoices();}catch(RuntimeException error){initialized=false;PROCESS_INIT.disable();trace("sdk.privacy_update unavailable; restart process required");}}maybeInitialize();changed();}
    done.accept(confirmed);
   });
  });
 }
 public void refresh(){requested=true;maybeInitialize();if(configured()&&foreground())preload();}
 private boolean foreground(){return !disposed&&activity!=null&&!activity.isFinishing()&&activity.getWindow().getDecorView().hasWindowFocus();}
 private void applyChoices(){YandexAds.setUserConsent(choices.consent);YandexAds.setAgeRestricted(choices.ageRestricted);YandexAds.setLocationTracking(false);}
 private void maybeInitialize(){
  if(disposed||!requested||!privacyLoaded||choices==null||!foreground()||initialized)return;
  if(PROCESS_INIT.ready()){finishInitialization();return;}
  long token=PROCESS_INIT.begin(now());if(token<0)return;
  main.postDelayed(()->{if(PROCESS_INIT.expired(token,now()))trace("sdk.initialize callback missing; unavailable until process restart");},30000);
  try{applyChoices();YandexAds.enableLogging(false);trace("sdk.initialize requested; explicit choices; demo");YandexAds.initialize(context,()->main.post(()->{
   if(PROCESS_INIT.complete(token)&&!disposed)finishInitialization();
  }));}catch(RuntimeException error){PROCESS_INIT.disable();trace("sdk.initialize unknown; unavailable until process restart");}
 }
 private void finishInitialization(){
  try{applyChoices();}catch(RuntimeException error){PROCESS_INIT.disable();trace("sdk.privacy_update failed; restart process required");return;}
  initialized=true;trace("sdk.initialized "+YandexAds.getLibraryVersion());if(foreground())preload();changed();
 }
 private void preload(){
  if(!configured()||!foreground())return;
  if(rewardLoader==null)rewardLoader=new RewardedAdLoader(context);
  if(interLoader==null)interLoader=new InterstitialAdLoader(context);
  long r=rewardLoadUnavailable?-1:rewards.begin(now());if(r>=0){trace("rewarded.request");
   main.postDelayed(()->{if(!disposed&&rewards.expired(r,now())){retireRewardLoad(r);diagnostic(AdDiagnostic.Format.rewarded,AdDiagnostic.Phase.load_result,"rewarded:"+r,AdDiagnostic.Outcome.timeout);trace("rewarded.load_timeout; reserve retry");changed();}},AdLoadSlot.WATCHDOG_MS);
   try{rewardLoader.loadAd(request(REWARD),new RewardedAdLoadListener(){
   public void onAdLoaded(RewardedAd ad){main.post(()->{if(!disposed&&rewards.loaded(r,ad)){diagnostic(AdDiagnostic.Format.rewarded,AdDiagnostic.Phase.load_result,"rewarded:"+r,AdDiagnostic.Outcome.loaded);trace("rewarded.loaded");changed();}else if(ad!=rewards.peek()&&current==null)ad.setAdEventListener(null);});}
   public void onAdFailedToLoad(AdRequestError error){main.post(()->{if(!disposed&&rewards.failed(r,now())){diagnostic(AdDiagnostic.Format.rewarded,AdDiagnostic.Phase.load_result,"rewarded:"+r,AdDiagnostic.Outcome.failed);trace("rewarded.load_failed");changed();}});}
  });}catch(RuntimeException error){retireRewardLoad(r);}}
  long i=interLoadUnavailable?-1:inters.begin(now());if(i>=0){trace("interstitial.request");
   main.postDelayed(()->{if(!disposed&&inters.expired(i,now())){retireInterLoad(i);diagnostic(AdDiagnostic.Format.interstitial,AdDiagnostic.Phase.load_result,"interstitial:"+i,AdDiagnostic.Outcome.timeout);trace("interstitial.load_timeout; reserve retry");changed();}},AdLoadSlot.WATCHDOG_MS);
   try{interLoader.loadAd(request(INTER),new InterstitialAdLoadListener(){
   public void onAdLoaded(InterstitialAd ad){main.post(()->{if(!disposed&&inters.loaded(i,ad)){diagnostic(AdDiagnostic.Format.interstitial,AdDiagnostic.Phase.load_result,"interstitial:"+i,AdDiagnostic.Outcome.loaded);trace("interstitial.loaded");changed();}else if(ad!=inters.peek()&&current==null)ad.setAdEventListener(null);});}
   public void onAdFailedToLoad(AdRequestError error){main.post(()->{if(!disposed&&inters.failed(i,now())){diagnostic(AdDiagnostic.Format.interstitial,AdDiagnostic.Phase.load_result,"interstitial:"+i,AdDiagnostic.Outcome.failed);trace("interstitial.load_failed");changed();}});}
  });}catch(RuntimeException error){retireInterLoad(i);}}
 }
 private void retireRewardLoad(long token){try{rewardLoader.cancelLoading();rewards.failed(token,now());}catch(RuntimeException error){rewardLoadUnavailable=true;rewards.invalidate();trace("rewarded.cancel unknown; unavailable for this owner");}}
 private void retireInterLoad(long token){try{interLoader.cancelLoading();inters.failed(token,now());}catch(RuntimeException error){interLoadUnavailable=true;inters.invalidate();trace("interstitial.cancel unknown; unavailable for this owner");}}
 public void recover(List<AdReceiptJournal.Receipt> unresolved){/* SDK provides no request-ID/SSV recovery evidence. Unknown stays unknown. */}
 public void showRewarded(String requestId,String kind,Fullscreen callbacks){
  if(!rewardedReady()||!foreground()||!supportsReward(kind)){callbacks.failed();return;}
  RewardedAd ad=rewards.take();SdkShowToken token=token(true,callbacks,()->ad.setAdEventListener(null));
  ad.setAdEventListener(new RewardedAdEventListener(){
   public void onAdShown(){main.post(()->{token.shown();callbacks.shown();trace("rewarded.shown placement="+kind);});}
   public void onAdImpression(ImpressionData data){main.post(()->{token.impression();callbacks.impression();trace("rewarded.impression placement="+kind);});}
   public void onAdClicked(){}
   public void onRewarded(Reward reward){main.post(()->{trace("rewarded.earned_callback placement="+kind);token.earned();});}
   public void onAdDismissed(){main.post(()->{trace("rewarded.dismissed placement="+kind);token.close();});}
   public void onAdFailedToShow(AdError error){main.post(()->{trace("rewarded.show_failed");token.failedToShow();});}
  });
  // No async gap between authority and the actual SDK show; rejected leases never call show.
  if(!token.admit(callbacks::willOpen)){token.fail();return;}
  try{ad.show(activity);}catch(RuntimeException error){trace("rewarded.show unknown; awaiting SDK terminal");token.uncertain();}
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
   long generation=bannerGeneration;BannerAdView view=bannerAd;++bannerRequests;trace("banner.request");
   main.postDelayed(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd&&bannerLoad.expired(token,now())){
    view.setBannerAdEventListener(null);view.destroy();bannerFrame.removeView(view);bannerAd=null;++bannerGeneration;bannerLoad.failed(token,now());diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.load_result,"banner:"+generation+":"+token,AdDiagnostic.Outcome.timeout);trace("banner.load_timeout; retired SDK view; reserve retained");changed();
   }},AdLoadSlot.WATCHDOG_MS);
   view.setBannerAdEventListener(new BannerAdEventListener(){
    public void onAdLoaded(){main.post(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd){if(!bannerLoaded&&!bannerLoad.loaded(token,"loaded"))return;bannerLoaded=true;diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.load_result,"banner:"+generation+":"+token,AdDiagnostic.Outcome.loaded);trace("banner.loaded");changed();}});}
    public void onAdFailedToLoad(AdRequestError error){main.post(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd&&!bannerLoaded){bannerLoad.failed(token,now());diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.load_result,"banner:"+generation+":"+token,AdDiagnostic.Outcome.failed);trace("banner.load_failed; reserve retained");}});}
    public void onAdClicked(){}
    public void onImpression(ImpressionData data){main.post(()->{if(!disposed&&generation==bannerGeneration&&view==bannerAd){if(events!=null&&events.diagnosticsEnabled())diagnostic(AdDiagnostic.Format.banner,AdDiagnostic.Phase.impression,"banner:"+generation+":"+(++bannerImpressions),AdDiagnostic.Outcome.none);trace("banner.impression");}});}
   });
   try{view.loadAd(request(BANNER));}catch(RuntimeException error){bannerLoad.failed(token,now());}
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
 private void trace(String message){if(!disposed)Log.i("CrossmathAdsDemo",message);}
}
