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
 private ProductAnalytics sink;

 @PluginMethod public void configuration(PluginCall call){
  if(sink==null){
   try{sink=AppMetricaMapping.connect(getContext());}
   catch(RuntimeException error){sink=ProductAnalytics.DISABLED;}
  }
  call.resolve(new JSObject().put("channel",sink==ProductAnalytics.DISABLED?"disabled":"test"));
 }

 @PluginMethod public void report(PluginCall call){
  JSObject event=call.getObject("event");
  if(sink==null||sink==ProductAnalytics.DISABLED||event==null||!"test".equals(event.getString("channel"))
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
