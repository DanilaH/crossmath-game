package com.danilah.crossmath;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.danilah.crossmath.ads.AppMetricaMapping;
import com.danilah.crossmath.ads.ProductAnalytics;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

@CapacitorPlugin(name="CrossmathAnalytics")
public final class CrossmathAnalyticsPlugin extends Plugin {
 private ProductAnalytics sink=ProductAnalytics.DISABLED;
 private String health="not_checked";
 private String channel="disabled";
 private long generation=0;
 private boolean revocationPending;
 private boolean preferenceFailed;

 @PluginMethod public synchronized void configuration(PluginCall call){
  refresh();
  call.resolve(state());
 }

 @PluginMethod public synchronized void setConsent(PluginCall call){
  Boolean allowed=call.getBoolean("allowed");
  if(!BuildConfig.STORE_RELEASE||allowed==null){call.reject("Unavailable");return;}
  ++generation;
  sink=ProductAnalytics.DISABLED;
  channel="disabled";
  preferenceFailed=false;
  revocationPending=!allowed;
  try{
   if(!AppMetricaMapping.setConsent(getContext(),allowed)){
    preferenceFailed=true;
   }else{
    revocationPending=false;
   }
  }catch(RuntimeException error){preferenceFailed=true;}
  if(preferenceFailed){
   // Even when the preference failed to save, an explicit withdrawal must stop the in-process sender.
   suspendSdkIfStore();
   health="preference_failed";
  }else refresh();
  call.resolve(state());
 }

 private void suspendSdkIfStore(){
  if(BuildConfig.STORE_RELEASE)try{AppMetricaMapping.suspend();}catch(RuntimeException ignored){}
 }

 private void refresh(){
  String oldChannel=channel;
  sink=ProductAnalytics.DISABLED;
  channel="disabled";
  try{
   if(revocationPending){
    if(!AppMetricaMapping.setConsent(getContext(),false)){health="preference_failed";return;}
    revocationPending=false;
    preferenceFailed=false;
   }
   if(preferenceFailed&&!revocationPending){health="preference_failed";return;}
   if(BuildConfig.STORE_RELEASE&&!AppMetricaMapping.consent(getContext())){
    AppMetricaMapping.suspend();
    health="off";return;
   }
   if(!AppMetricaMapping.hasKey()){health="unconfigured";return;}
   sink=AppMetricaMapping.connect(getContext());
   if(sink==ProductAnalytics.DISABLED){health="unavailable";return;}
   channel=BuildConfig.ANALYTICS_CHANNEL;
   health="ready";
  }catch(RuntimeException error){sink=ProductAnalytics.DISABLED;channel="disabled";suspendSdkIfStore();health="sdk_unavailable";}
  finally{if(!oldChannel.equals(channel))++generation;}
 }

 private JSObject state(){
  Boolean allowed=null;
  try{allowed=BuildConfig.STORE_RELEASE&&AppMetricaMapping.consent(getContext());}
  catch(RuntimeException error){sink=ProductAnalytics.DISABLED;channel="disabled";++generation;suspendSdkIfStore();health="preference_unavailable";}
  return new JSObject().put("channel",channel).put("health",health)
      .put("generation",generation).put("allowed",allowed==null?JSONObject.NULL:allowed);
 }

 @PluginMethod public synchronized void report(PluginCall call){
  JSObject event=call.getObject("event");
  if(call.getInt("generation")==null||call.getInt("generation")!=generation||sink==ProductAnalytics.DISABLED||event==null||!BuildConfig.ANALYTICS_CHANNEL.equals(event.getString("channel"))
      ||event.toString().length()>4096){call.reject("Unavailable");return;}
  String name=event.getString("name");
  if(name==null||!name.matches("[a-z][a-z0-9_]{0,95}")){call.reject("Invalid event");return;}
  try{
   Map<String,Object> fields=primitives(event);
   fields.remove("name");
   fields.put("params",primitives(event.getJSObject("params")));
   if(sink.send(name,fields))call.resolve();else call.reject("Unavailable");
  }catch(RuntimeException error){call.reject("Analytics report rejected");}
 }

 private static Map<String,Object> primitives(JSONObject object){
  Map<String,Object> result=new HashMap<>();
  if(object==null)return result;
  object.keys().forEachRemaining(key->{
   Object value=object.opt(key);
   if(value==JSONObject.NULL)result.put(key,null);
   else if(value instanceof String||value instanceof Number||value instanceof Boolean)result.put(key,value);
  });
  return result;
 }
}
