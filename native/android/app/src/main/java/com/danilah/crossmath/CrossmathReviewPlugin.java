package com.danilah.crossmath;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.ViewTreeObserver;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.UUID;

/** Separate preparation and launch, fenced to the resumed owner of the native window. */
@CapacitorPlugin(name="CrossmathReview")
public final class CrossmathReviewPlugin extends Plugin {
 private static final String PROCESS=UUID.randomUUID().toString();
 private final Handler main=new Handler(Looper.getMainLooper());
 private ReviewSdk sdk;
 private boolean resumed, destroyed, configured, lostFocus;
 private PluginCall prepare,launch;
 private Object prepared;
 private String token, lastToken, terminalStatus;
 private boolean lastDispatched;
 private long expires, watchAt;
 private int generation;
 private final ViewTreeObserver.OnWindowFocusChangeListener focus=focused->{
  if(!focused&&launch!=null)lostFocus=true;
  if(focused)reconcileLaunch();
 };

 @Override public void load(){
  resumed=true;
  getActivity().getWindow().getDecorView().getViewTreeObserver().addOnWindowFocusChangeListener(focus);
 }

 @PluginMethod public void configuration(PluginCall call){main.post(()->{
  if(!configured&&!destroyed){
   configured=true;
   try{sdk=ReviewSdkFactory.create(getActivity());}catch(RuntimeException failure){sdk=null;}
  }
  call.resolve(new JSObject().put("available",sdk!=null&&!destroyed).put("process",PROCESS));
 });}

 private boolean foreground(){
  return resumed&&!destroyed&&!getActivity().isFinishing()&&getActivity().hasWindowFocus();
 }

 @PluginMethod public void prepare(PluginCall call){main.post(()->{
  if(sdk==null||!foreground()||CrossmathAdsPlugin.fullscreenInProgress()||prepare!=null||launch!=null){reply(call,"unavailable",false);return;}
  prepared=null;token=null;
  prepare=call;
  int current=++generation;
  main.postDelayed(()->finishPrepare(current,"prepare_timeout",null),8_000);
  try{
   sdk.prepare(info->main.post(()->finishPrepare(current,"ready",info)),
      error->main.post(()->finishPrepare(current,errorStatus(error),null)));
  }catch(RuntimeException error){finishPrepare(current,errorStatus(error),null);}
 });}

 private void finishPrepare(int owner,String status,Object data){
  if(owner!=generation||prepare==null)return;
  PluginCall call=prepare;prepare=null;
  if(data!=null&&foreground()){
   android.util.Log.i("CrossmathReview","prepare.ready");
   prepared=data;token=UUID.randomUUID().toString();expires=SystemClock.elapsedRealtime()+30_000;
   call.resolve(new JSObject().put("status","ready").put("token",token));
  }else{
   String outcome=data==null?status:"unavailable";
   android.util.Log.i("CrossmathReview","prepare."+outcome);
   reply(call,outcome,false);
  }
 }

 @PluginMethod public void launch(PluginCall call){main.post(()->{
  String requested=call.getString("token");
  if(requested!=null&&requested.equals(lastToken)){
   if(launch!=null)call.reject("Launch already in progress");
   else reply(call,terminalStatus==null?"unknown":terminalStatus,lastDispatched);
   return;
  }
  if(launch!=null){reply(call,"unavailable",false);return;}
  if(prepared==null||requested==null||!requested.equals(token)||!foreground()||CrossmathAdsPlugin.fullscreenInProgress()
      ||SystemClock.elapsedRealtime()>=expires){
   reply(call,"invalid_info",false);return;
  }
  Object info=prepared;prepared=null;token=null;
  launch=call;lastToken=requested;lastDispatched=true;lostFocus=false;terminalStatus=null;
  android.util.Log.i("CrossmathReview","launch.requested");
  watchAt=SystemClock.elapsedRealtime()+30_000;
  int current=++generation;
  main.postDelayed(this::reconcileLaunch,30_000);
  try{
   sdk.launch(info,()->main.post(()->onTerminal(current,"finished")),
      error->main.post(()->onTerminal(current,errorStatus(error))));
  }catch(RuntimeException error){onTerminal(current,errorStatus(error));}
 });}

 @PluginMethod public void status(PluginCall call){main.post(()->{
  reconcileLaunch();
  if(!java.util.Objects.equals(lastToken,call.getString("token"))){reply(call,"unknown",true);return;}
  if(launch!=null)call.resolve(new JSObject().put("pending",true));
  else reply(call,terminalStatus==null?"unknown":terminalStatus,lastDispatched);
 });}

 private void onTerminal(int owner,String status){
  if(owner!=generation||launch==null)return;
  terminalStatus=status;reconcileLaunch();
 }

 private void reconcileLaunch(){
  if(launch==null||!foreground())return;
  if(terminalStatus!=null){finishLaunch(terminalStatus);return;}
  if(SystemClock.elapsedRealtime()>=watchAt){finishLaunch("unknown");return;}
  if(lostFocus){
   int owner=generation;
   main.postDelayed(()->{
    if(owner==generation&&launch!=null&&foreground())finishLaunch(terminalStatus==null?"unknown":terminalStatus);
   },700);
  }
 }

 private void finishLaunch(String status){
  PluginCall call=launch;launch=null;terminalStatus=status;
  if(call!=null){android.util.Log.i("CrossmathReview","launch."+status);reply(call,status,lastDispatched);}
 }

 @Override protected void handleOnResume(){resumed=true;reconcileLaunch();}
 @Override protected void handleOnPause(){
  resumed=false;prepared=null;token=null;
  if(prepare!=null)finishPrepare(generation,"unavailable",null);
  if(launch!=null)lostFocus=true;
 }
 @Override protected void handleOnDestroy(){
  destroyed=true;resumed=false;
  getActivity().getWindow().getDecorView().getViewTreeObserver().removeOnWindowFocusChangeListener(focus);
  if(prepare!=null)finishPrepare(generation,"unavailable",null);
  if(launch!=null)finishLaunch("unknown");
  main.removeCallbacksAndMessages(null);
 }

 private static void reply(PluginCall call,String status,boolean dispatched){
  call.resolve(new JSObject().put("status",status).put("dispatched",dispatched));
 }

 private static String errorStatus(Throwable failure){
  return switch(failure.getClass().getSimpleName()){
   case "RuStoreReviewExists"->"exists";
   case "RuStoreRequestLimitReached"->"limited";
   case "RuStoreNotInstalledException"->"not_installed";
   case "RuStoreOutdatedException"->"outdated";
   case "RuStoreUserUnauthorizedException"->"unauthorized";
   case "RuStoreInvalidReviewInfo","RuStoreInvalidReviewInfoException"->"invalid_info";
   case "RuStoreBannedException","RuStoreUserBannedException"->"banned";
   default->"sdk_error";
  };
 }
}
