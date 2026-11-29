package com.danilah.crossmath.ads;
/** Main-thread cache authority; a status read cannot allocate or load. No automatic show. */
public final class AdLoadSlot<T> {
 private long generation,retryAt;private int failures;private boolean loading;private T ready;
 public long begin(long now){if(loading||ready!=null||now<retryAt)return -1;loading=true;return ++generation;}
 public boolean loaded(long token,T value){if(token!=generation||!loading||value==null)return false;loading=false;ready=value;failures=0;retryAt=0;return true;}
 public boolean failed(long token,long now){if(token!=generation||!loading)return false;loading=false;retryAt=now+Math.min(120000L,30000L<<Math.min(failures++,2));return true;}
 public T peek(){return ready;}
 public T take(){T value=ready;ready=null;++generation;return value;}
 public T invalidate(){T value=ready;ready=null;loading=false;retryAt=0;failures=0;++generation;return value;}
}
