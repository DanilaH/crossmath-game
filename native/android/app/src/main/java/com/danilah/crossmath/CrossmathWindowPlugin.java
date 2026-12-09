package com.danilah.crossmath;

import android.graphics.Color;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

@CapacitorPlugin(name = "CrossmathWindow")
public class CrossmathWindowPlugin extends Plugin {
  @PluginMethod public void layout(PluginCall call) {
    MainActivity activity=(MainActivity)getActivity();
    activity.runOnUiThread(()->{
      JSObject result=new JSObject();
      result.put("qa",activity.qaEnabled());
      result.put("top",activity.topInset());
      call.resolve(result);
    });
  }

  @PluginMethod public void qaTrace(PluginCall call) {
    MainActivity activity=(MainActivity)getActivity();
    String phase=call.getString("phase","");
    String detail=call.getString("detail","");
    if(activity.qaEnabled() && phase.matches("[a-zA-Z.]{1,48}") && detail.length()<=1100)
      activity.qaWebTrace(phase,detail);
    call.resolve();
  }

  @PluginMethod public void prepareDesk(PluginCall call) {
    long revision=call.getData().optLong("revision",-1);
    MainActivity activity=(MainActivity)getActivity();
    activity.runOnUiThread(()->{
      if(!activity.isDestroyed())activity.preparePalette(revision);
      call.resolve();
    });
  }

  @PluginMethod public void paintDesk(PluginCall call) {
    Boolean dark = call.getBoolean("dark");
    long revision=call.getData().optLong("revision",-1);
    if (dark == null || revision<1 || !(getActivity() instanceof MainActivity)) {
      call.reject("Window theme unavailable");
      return;
    }
    MainActivity activity=(MainActivity)getActivity();
    final int[][] edges;
    try {
      edges=new int[][]{colors(call.getArray("top")),colors(call.getArray("bottom")),
          colors(call.getArray("left")),colors(call.getArray("right"))};
    } catch (IllegalArgumentException | JSONException error){
      call.reject("Invalid window surface");
      return;
    }
    activity.runOnUiThread(()->{
      if(!activity.isDestroyed())activity.queuePalette(revision,dark,edges);
      call.resolve();
    });
  }

  private static int[] colors(JSArray values) throws JSONException {
    if(values==null||values.length()!=33)throw new IllegalArgumentException();
    int[] paint=new int[values.length()];
    for(int i=0;i<paint.length;i++){
      String value=values.getString(i);
      if(value.length()!=7||value.charAt(0)!='#')throw new IllegalArgumentException();
      paint[i]=Color.parseColor(value);
    }
    return paint;
  }
}
