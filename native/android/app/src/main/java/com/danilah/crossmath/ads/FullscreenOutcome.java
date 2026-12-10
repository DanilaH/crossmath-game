package com.danilah.crossmath.ads;
/** Confirmed SDK terminal evidence, never permission to show or an impression counter. */
public enum FullscreenOutcome {
 DISMISSED("shown","sdk-dismissed"),
 FAILED_BEFORE_SHOWN("failed","sdk-failed-before-shown"),
 FAILED_AFTER_SHOWN("shown","sdk-failed-after-shown");
 public final String result,evidence;
 FullscreenOutcome(String result,String evidence){this.result=result;this.evidence=evidence;}
}
