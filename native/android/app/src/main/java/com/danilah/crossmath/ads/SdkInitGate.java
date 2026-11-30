package com.danilah.crossmath.ads;
/** No documented SDK initialization cancellation/retry contract: one call per owner.
 * Missing callback retires the process generation, unavailable until process restart. */
public final class SdkInitGate {
 private long generation,startedAt;private boolean pending,ready,unavailable;
 public long begin(long now){if(pending||ready||unavailable)return -1;pending=true;startedAt=now;return ++generation;}
 public boolean complete(long token){if(token!=generation||!pending||unavailable)return false;pending=false;ready=true;return true;}
 public boolean expired(long token,long now){if(token!=generation||!pending||now-startedAt<30000)return false;disable();return true;}
 public void disable(){pending=false;ready=false;unavailable=true;++generation;}
 public boolean ready(){return ready;}
}
