package com.danilah.crossmath;

import android.graphics.Color;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "CrossmathWindow")
public class CrossmathWindowPlugin extends Plugin {
  @PluginMethod public void paintDesk(PluginCall call) {
    Boolean dark = call.getBoolean("dark");
    if (dark == null || !(getActivity() instanceof MainActivity)) {
      call.reject("Window theme unavailable");
      return;
    }
    MainActivity activity = (MainActivity) getActivity();
    String top=call.getString("top"),bottom=call.getString("bottom");
    int desk=dark?0xff263143:Color.WHITE;
    int topColor=color(top,desk),bottomColor=color(bottom,desk);
    activity.runOnUiThread(() -> {activity.paintDesk(dark,topColor,bottomColor);call.resolve();});
  }
  private static int color(String value,int fallback){
    return value!=null&&value.matches("#[0-9a-fA-F]{6}")?Color.parseColor(value):fallback;
  }
}
