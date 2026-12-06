package com.danilah.crossmath.ads;
/** Bounded actual callback vocabulary. No vendor payload, impression data, IDs or errors. */
public final class AdDiagnostic {
 public enum Format {rewarded,interstitial,banner}
 public enum Phase {load_result,shown,impression,reward_callback}
 public enum Outcome {loaded,failed,timeout,earned,none}
 private AdDiagnostic(){}
}
