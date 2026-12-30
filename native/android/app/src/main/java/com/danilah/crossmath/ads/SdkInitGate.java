package com.danilah.crossmath.ads;
/** No documented SDK initialization cancellation/retry contract: one call per owner.
 * A slow callback is reported once; it still belongs to the single in-flight initialization. */
public final class SdkInitGate {
 private long generation,startedAt;private boolean pending,ready,unavailable,timeoutReported;
 public long begin(long now){if(pending||ready||unavailable)return -1;pending=true;startedAt=now;return ++generation;}
 public boolean complete(long token){if(token!=generation||!pending||unavailable)return false;pending=false;ready=true;return true;}
 public boolean expired(long token,long now){if(token!=generation||!pending||timeoutReported||now-startedAt<30000)return false;timeoutReported=true;return true;}
 public void disable(){pending=false;ready=false;unavailable=true;++generation;}
 public boolean ready(){return ready;}
 public AdHealth.Init health(){return unavailable?AdHealth.Init.unavailable_until_restart:ready?AdHealth.Init.ready:pending?timeoutReported?AdHealth.Init.slow_callback:AdHealth.Init.awaiting_callback:AdHealth.Init.not_started;}
}
