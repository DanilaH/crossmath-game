package com.danilah.crossmath.ads;

import java.util.Collections;
import java.util.EnumMap;
import java.util.Map;

/** Local owner-lifetime diagnostic counters only; never report, persist or schedule SDK work. */
public final class AdHealth {
    public enum Init {unconfigured,not_started,awaiting_callback,slow_callback,ready,unavailable_until_restart}
    public enum Result {none,loaded,failed,timeout,exception}
    private static final int CAP=10000;
    private final EnumMap<AdDiagnostic.Format,Counts> counts=new EnumMap<>(AdDiagnostic.Format.class);
    public record Count(int attempted,int loaded,int failed,int timedOut,int exceptions,Result last) {}
    public record Snapshot(Init init,boolean ownerReady,Map<AdDiagnostic.Format,Count> formats) {}
    private static final class Counts {
        int attempted,loaded,failed,timedOut,exceptions;
        Result last=Result.none;
    }
    public AdHealth(){
        for(AdDiagnostic.Format f:AdDiagnostic.Format.values())counts.put(f,new Counts());
    }
    private static int inc(int current){return Math.min(CAP,current+1);}
    /** Attempt means entering app-owned SDK load path, not provider/network receipt. */
    public synchronized void attempted(AdDiagnostic.Format format){
        Counts c=counts.get(format);c.attempted=inc(c.attempted);
    }
    /** Call only for the accepted current load generation, not stale callbacks. */
    public synchronized void result(AdDiagnostic.Format format,Result result){
        Counts c=counts.get(format);
        switch(result){
            case loaded -> c.loaded=inc(c.loaded);
            case failed -> c.failed=inc(c.failed);
            case timeout -> c.timedOut=inc(c.timedOut);
            case exception -> c.exceptions=inc(c.exceptions);
            case none -> {return;}
        }
        c.last=result;
    }
    public synchronized Snapshot snapshot(Init init,boolean ownerReady){
        EnumMap<AdDiagnostic.Format,Count> result=new EnumMap<>(AdDiagnostic.Format.class);
        counts.forEach((format,c)->result.put(format,new Count(c.attempted,c.loaded,c.failed,c.timedOut,c.exceptions,c.last)));
        return new Snapshot(init,ownerReady,Collections.unmodifiableMap(result));
    }
    public static Snapshot empty(){return new AdHealth().snapshot(Init.unconfigured,false);}
}
