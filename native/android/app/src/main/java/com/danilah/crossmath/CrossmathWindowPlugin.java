package com.danilah.crossmath;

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
    activity.runOnUiThread(() -> {
      activity.paintDesk(dark);
      call.resolve();
    });
  }
}
