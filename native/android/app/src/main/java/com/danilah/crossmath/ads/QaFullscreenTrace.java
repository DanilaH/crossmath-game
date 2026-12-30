package com.danilah.crossmath.ads;

import java.util.ArrayList;
import java.util.Collections;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/** Opt-in releaseCheck QA observation only; fixed vocabulary, no IDs/payload/clock/IO. */
public final class QaFullscreenTrace {
    public enum Step {
        ENTER, WIN_BONUS, OTHER_REWARD, INPUT_LEASE, LEASE_EXPIRED, LEASE_SHORT, LEASE_MID,
        LEASE_LONG, LEASE_EXTENDED, LEASE_OVER_LIMIT, GATE_BUSY, GATE_INACTIVE, GATE_JOURNAL,
        GATE_CONFIG, GATE_EXPIRED, GATE_OVER_LIMIT, GATE_PRESENTATION, GATE_NOT_READY,
        GATE_UNSUPPORTED, GATE_FOCUS_STALE, GATE_ACCEPT, CURRENT_RESERVED, RESERVE_ENTER, RESERVE_OK,
        ARM_ENTER, ARM_OK, JOURNAL_EXCEPTION, BEGIN_ENQUEUE, BEGIN_ENTER, BEGIN_DISPOSED,
        BEGIN_STALE, BEGIN_FOCUS_STALE, BEGIN_INACTIVE, BEGIN_TERMINAL, BEGIN_LEASE, BEGIN_EXPIRED,
        BEGIN_ACCEPT, ADMIT_WRONG_THREAD, ADMIT_STALE, ADMIT_FOCUS_STALE, ADMIT_LEASE, ADMIT_GRANTED,
        ADMIT_REFUSED, ADMIT_INACTIVE, ADMIT_TERMINAL, ADMIT_ALREADY_OPEN,
        PROVIDER_ENTER, PROVIDER_NOT_READY, PROVIDER_INACTIVE, PROVIDER_UNSUPPORTED,
        PROVIDER_PRECHECK_OK, LISTENER_SET, TOKEN_ADMIT_REFUSED, TOKEN_ADMIT_OK,
        SDK_SHOW_ENTER, SDK_SHOW_RETURNED, SDK_SHOW_THREW, SDK_SHOWN_CALLBACK,
        SDK_IMPRESSION_CALLBACK, SDK_EARNED_CALLBACK, SDK_DISMISS_CALLBACK,
        SDK_SHOW_FAILED_CALLBACK, PROVIDER_RETURNED, PROVIDER_EXCEPTION,
        PREOPEN_TIMEOUT, CANCEL_UNOPENED, RECONCILE_UNOPENED, OWNER_PAUSE, OWNER_FOCUS_LOST, OWNER_DESTROY,
        SHOW_EXCEPTION, FINISH_STALE, FINISH_UNAVAILABLE, FINISH_FAILED,
        FINISH_CANCELLED, FINISH_SHOWN, FINISH_OTHER
    }
    public static final int CAP=64;
    private final Step[] ordered=new Step[CAP];
    private final int[] counts=new int[Step.values().length];
    private int size,emissions;
    private boolean truncated;
    public record Snapshot(List<Step> ordered,Map<Step,Integer> counts,boolean truncated) {}
    public synchronized void mark(Step step){
        if(step==null)return;
        if(size<CAP)ordered[size++]=step;else truncated=true;
        int i=step.ordinal();if(counts[i]<CAP)counts[i]++;
    }
    public synchronized Snapshot snapshot(){
        ArrayList<Step> steps=new ArrayList<>(size);
        for(int i=0;i<size;i++)steps.add(ordered[i]);
        EnumMap<Step,Integer> result=new EnumMap<>(Step.class);
        for(Step s:Step.values())if(counts[s.ordinal()]>0)result.put(s,counts[s.ordinal()]);
        return new Snapshot(Collections.unmodifiableList(steps),Collections.unmodifiableMap(result),truncated);
    }
    public synchronized Snapshot snapshotForEmission(){if(emissions>=8)return null;emissions++;return snapshot();}
    public static void note(QaFullscreenTrace t,Step step){if(t!=null)try{t.mark(step);}catch(RuntimeException ignored){}}
    public static boolean reject(QaFullscreenTrace t,boolean condition,Step reason){
        if(condition)note(t,reason);return condition;
    }
    public static Step budget(long remaining){return budget(remaining,false);}
    public static Step budget(long remaining,boolean rewarded){
        if(remaining<=0)return Step.LEASE_EXPIRED;
        if(remaining<=250)return Step.LEASE_SHORT;
        if(remaining<=750)return Step.LEASE_MID;
        if(remaining<=1500)return Step.LEASE_LONG;
        if(remaining<=FullscreenLease.maxWindow(rewarded))return Step.LEASE_EXTENDED;
        return Step.LEASE_OVER_LIMIT;
    }
}
