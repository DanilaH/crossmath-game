package com.danilah.crossmath.ads;
import java.util.Map;
/** Native handoff for the consumer's bounded product-event adapter. */
public interface ProductAnalytics {
 boolean send(String name,Map<String,Object> fields);
 ProductAnalytics DISABLED=(name,fields)->false;
}
