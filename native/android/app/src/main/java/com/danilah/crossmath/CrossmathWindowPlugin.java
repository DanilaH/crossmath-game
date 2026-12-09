package com.danilah.crossmath;

import android.graphics.Color;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import org.json.JSONException;

@CapacitorPlugin(name = "CrossmathWindow")
public class CrossmathWindowPlugin extends Plugin {
  @PluginMethod public void paintDesk(PluginCall call) {
    Boolean dark = call.getBoolean("dark");
    if (dark == null || !(getActivity() instanceof MainActivity)) {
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
      if(!activity.isDestroyed())activity.paintDesk(dark,edges);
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
