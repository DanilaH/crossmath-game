package com.danilah.crossmath.ads;
import java.util.Map;
/** Custom product telemetry is OFF in every shipped variant. No activation, storage or bridge. */
public interface ProductAnalytics {
 boolean send(String name,Map<String,Object> fields);
 ProductAnalytics DISABLED=(name,fields)->false;
}
