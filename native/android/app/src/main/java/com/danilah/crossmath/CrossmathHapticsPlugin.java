package com.danilah.crossmath;
import android.content.Context;
import android.os.Build;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.media.AudioAttributes;
import android.provider.Settings;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.danilah.crossmath.ads.BridgeNumbers;
import com.danilah.crossmath.haptics.HapticGate;
@CapacitorPlugin(name="CrossmathHaptics")
public final class CrossmathHapticsPlugin extends Plugin {
 private final HapticGate gate=new HapticGate();private Vibrator motor;private String activeChannel;
 @Override public void load(){motor=(Vibrator)getContext().getSystemService(Context.VIBRATOR_SERVICE);}
 private void cancel(){activeChannel=null;if(motor!=null)try{motor.cancel();}catch(RuntimeException ignored){}}
 @Override protected void handleOnResume(){gate.resume(System.currentTimeMillis());cancel();}
 @Override protected void handleOnPause(){gate.pause();cancel();}
 @Override protected void handleOnDestroy(){gate.pause();cancel();}
 private long number(PluginCall call,String key){return BridgeNumbers.counter(call.getData().opt(key));}
 private void reply(PluginCall call,boolean accepted){JSObject result=new JSObject();result.put("accepted",accepted);call.resolve(result);}
 @PluginMethod public void configure(PluginCall call){getActivity().runOnUiThread(()->{
  boolean accepted=gate.configure(number(call,"epoch"),number(call,"issuedAt"),number(call,"deadline"),System.currentTimeMillis(),Boolean.TRUE.equals(call.getBoolean("ui")),Boolean.TRUE.equals(call.getBoolean("gameplay")));
  if(accepted&&(Boolean.TRUE.equals(call.getBoolean("cancel"))||activeChannel!=null&&!gate.allows("ui".equals(activeChannel))))cancel();reply(call,accepted);
 });}
 @PluginMethod public void pulse(PluginCall call){getActivity().runOnUiThread(()->{
  boolean accepted=false;
  try{
   JSArray input=call.getArray("pattern");if(input==null||input.length()<1||input.length()>5){reply(call,false);return;}
   long[] pattern=new long[input.length()+1];long total=0;
   for(int i=0;i<input.length();i++){long value=BridgeNumbers.counter(input.get(i));if(value<1||value>40){reply(call,false);return;}pattern[i+1]=value;total+=value;}
   if(total>150||motor==null||!motor.hasVibrator()||Settings.System.getInt(getContext().getContentResolver(),Settings.System.HAPTIC_FEEDBACK_ENABLED,1)==0){reply(call,false);return;}
   String channel=call.getString("channel");if(!"ui".equals(channel)&&!"gameplay".equals(channel)){reply(call,false);return;}
   accepted=gate.pulse(number(call,"epoch"),number(call,"issuedAt"),number(call,"deadline"),System.currentTimeMillis(),SystemClock.elapsedRealtime(),"ui".equals(channel),(int)number(call,"priority"),Boolean.TRUE.equals(call.getBoolean("coin")));
   if(accepted){cancel();activeChannel=channel;AudioAttributes usage=new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION).build();
    if(Build.VERSION.SDK_INT>=26)motor.vibrate(VibrationEffect.createWaveform(pattern,-1),usage);else motor.vibrate(pattern,-1,usage);
   }
  }catch(Exception ignored){accepted=false;}
  reply(call,accepted);
 });}
}
