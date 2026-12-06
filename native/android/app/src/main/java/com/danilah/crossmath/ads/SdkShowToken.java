package com.danilah.crossmath.ads;
import java.util.function.BooleanSupplier;
import java.util.function.Consumer;
/** An admitted presentation outlives its preload cache. Honest queued late earned is retained. */
public final class SdkShowToken {
 private final BooleanSupplier alive;private final Runnable reward,closed,failed;private final boolean rewarded;
 private final Consumer<FullscreenOutcome> completion;
 private boolean admitted,terminal,earned,shown;
 public SdkShowToken(boolean rewarded,BooleanSupplier alive,Runnable reward,Runnable closed,Runnable failed){this(rewarded,alive,reward,closed,failed,null);}
 public SdkShowToken(boolean rewarded,BooleanSupplier alive,Runnable reward,Runnable refused,Consumer<FullscreenOutcome> completion){this(rewarded,alive,reward,()->{},refused,completion);}
 private SdkShowToken(boolean rewarded,BooleanSupplier alive,Runnable reward,Runnable closed,Runnable failed,Consumer<FullscreenOutcome> completion){this.rewarded=rewarded;this.alive=alive;this.reward=reward;this.closed=closed;this.failed=failed;this.completion=completion;}
 public boolean admit(BooleanSupplier willOpen){if(admitted||terminal||!alive.getAsBoolean())return false;admitted=willOpen.getAsBoolean();return admitted;}
 public void earned(){if(admitted&&rewarded&&!earned&&alive.getAsBoolean()){earned=true;reward.run();}}
 public void shown(){if(admitted&&!terminal&&alive.getAsBoolean())shown=true;}
 public void impression(){shown();}
 public void close(){if(!terminal&&alive.getAsBoolean()){terminal=true;if(completion!=null&&admitted)completion.accept(FullscreenOutcome.DISMISSED);else closed.run();}}
 public void failedToShow(){if(!terminal&&alive.getAsBoolean()){terminal=true;if(completion!=null)completion.accept(shown?FullscreenOutcome.FAILED_AFTER_SHOWN:FullscreenOutcome.FAILED_BEFORE_SHOWN);else failed.run();}}
 // A thrown call after admission is not a vendor terminal callback. Retain the lease
 // until SDK dismissal/failure. No watchdog may turn this unknown into a close.
 public void uncertain(){if(!admitted)fail();}
 public void fail(){if(!terminal&&alive.getAsBoolean()){terminal=true;failed.run();}}
}
