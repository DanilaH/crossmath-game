package com.danilah.crossmath;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name="CrossmathReminder",permissions={@Permission(alias="notifications",strings={Manifest.permission.POST_NOTIFICATIONS})})
public final class CrossmathReminderPlugin extends Plugin {
 private final Handler main=new Handler(Looper.getMainLooper());
 private PluginCall permission;
 private boolean expired;

 @PluginMethod public void initialEntry(PluginCall call){main.post(()->call.resolve(new JSObject().put("open",take(getActivity().getIntent()))));}

 @PluginMethod public void requestPermission(PluginCall call){main.post(()->{
  if(permission!=null||CrossmathAdsPlugin.fullscreenInProgress()||!getActivity().hasWindowFocus()){call.resolve(status());return;}
  if(Build.VERSION.SDK_INT<33||getPermissionState("notifications")==PermissionState.GRANTED){call.resolve(status());return;}
  permission=call;expired=false;
  main.postDelayed(()->{if(permission==call){expired=true;finishAfterReturn();}},25_000);
  try{requestPermissionForAlias("notifications",call,"notificationPermission");}
  catch(RuntimeException failure){finishPermission(call);}
 });}

 @PermissionCallback private void notificationPermission(PluginCall call){
  if(permission==call)finishPermission(call);
 }

 private JSObject status(){
  DailyReminder.requestSync(getContext());
  return new JSObject().put("granted",DailyReminder.allowed(getContext()));
 }

 private void finishPermission(PluginCall call){permission=null;call.resolve(status());}

 private void finishAfterReturn(){if(expired&&permission!=null&&getActivity().hasWindowFocus())finishPermission(permission);}

 @Override public void load(){
  getActivity().getWindow().getDecorView().getViewTreeObserver().addOnWindowFocusChangeListener(focus);
 }

 private final android.view.ViewTreeObserver.OnWindowFocusChangeListener focus=hasFocus->{if(hasFocus)finishAfterReturn();};

 @Override protected void handleOnResume(){DailyReminder.requestSync(getContext());finishAfterReturn();}
 @Override protected void handleOnDestroy(){
  getActivity().getWindow().getDecorView().getViewTreeObserver().removeOnWindowFocusChangeListener(focus);
  if(permission!=null)finishPermission(permission);
  main.removeCallbacksAndMessages(null);
 }

 @Override protected void handleOnNewIntent(Intent intent){
  if(take(intent))notifyListeners("dailyOpen",new JSObject(),true);
 }

 private boolean take(Intent intent){
  if(intent==null||!intent.getBooleanExtra(DailyReminder.ENTRY,false))return false;
  intent.removeExtra(DailyReminder.ENTRY);
  return true;
 }
}
