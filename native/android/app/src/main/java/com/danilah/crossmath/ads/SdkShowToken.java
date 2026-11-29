package com.danilah.crossmath.ads;
import java.util.function.BooleanSupplier;
/** An admitted presentation outlives its preload cache. Honest queued late earned is retained. */
public final class SdkShowToken {
 private final BooleanSupplier alive;private final Runnable reward,closed,failed;private final boolean rewarded;
 private boolean admitted,terminal,earned;
 public SdkShowToken(boolean rewarded,BooleanSupplier alive,Runnable reward,Runnable closed,Runnable failed){this.rewarded=rewarded;this.alive=alive;this.reward=reward;this.closed=closed;this.failed=failed;}
 public boolean admit(BooleanSupplier willOpen){if(admitted||terminal||!alive.getAsBoolean())return false;admitted=willOpen.getAsBoolean();return admitted;}
 public void earned(){if(admitted&&rewarded&&!earned&&alive.getAsBoolean()){earned=true;reward.run();}}
 public void close(){if(!terminal&&alive.getAsBoolean()){terminal=true;closed.run();}}
 public void fail(){if(!terminal&&alive.getAsBoolean()){terminal=true;failed.run();}}
}
