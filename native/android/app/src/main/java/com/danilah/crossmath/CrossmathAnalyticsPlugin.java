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
 private boolean configured;

 @PluginMethod public void configuration(PluginCall call){
  if(!configured)connect();
  call.resolve(state());
 }

 @PluginMethod public void setConsent(PluginCall call){
  Boolean allowed=call.getBoolean("allowed");
  if(!BuildConfig.STORE_RELEASE||allowed==null){call.reject("Unavailable");return;}
  try{
   if(!allowed)sink=ProductAnalytics.DISABLED;
   if(!AppMetricaMapping.setConsent(getContext(),allowed)){call.reject("Analytics preference could not be saved");return;}
   connect();
   call.resolve(state());
  }catch(RuntimeException error){call.reject("Analytics preference could not be applied");}
 }

 private void connect(){
  configured=true;
  try{sink=AppMetricaMapping.connect(getContext());}
  catch(RuntimeException error){sink=ProductAnalytics.DISABLED;}
 }

 private JSObject state(){
  return new JSObject().put("channel",sink==ProductAnalytics.DISABLED?"disabled":BuildConfig.ANALYTICS_CHANNEL)
      .put("allowed",BuildConfig.STORE_RELEASE&&AppMetricaMapping.consent(getContext()));
 }

 @PluginMethod public void report(PluginCall call){
  JSObject event=call.getObject("event");
  if(sink==ProductAnalytics.DISABLED||event==null||!BuildConfig.ANALYTICS_CHANNEL.equals(event.getString("channel"))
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
