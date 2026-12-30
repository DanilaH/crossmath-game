package com.danilah.crossmath.ads;
import org.junit.Test;
import static org.junit.Assert.*;
import static com.danilah.crossmath.ads.QaFullscreenTrace.Step.*;
public class QaFullscreenTraceTest {
    @Test public void boundedImmutableAndNoRawValues(){
        var t=new QaFullscreenTrace();
        for(int i=0;i<1000;i++)t.mark(SDK_SHOW_ENTER);
        var first=t.snapshot();
        assertEquals(64,first.ordered().size());assertEquals(64,first.counts().get(SDK_SHOW_ENTER).intValue());assertTrue(first.truncated());
        t.mark(SDK_SHOWN_CALLBACK);assertFalse(first.counts().containsKey(SDK_SHOWN_CALLBACK));
        assertEquals(1,t.snapshot().counts().get(SDK_SHOWN_CALLBACK).intValue());
        for(int i=0;i<8;i++)assertNotNull(t.snapshotForEmission());
        assertNull(t.snapshotForEmission());
        try{first.ordered().clear();fail("mutable");}catch(UnsupportedOperationException expected){}
        try{first.counts().clear();fail("mutable");}catch(UnsupportedOperationException expected){}
    }
    @Test public void transparentDecisionAndBudget(){
        var t=new QaFullscreenTrace();
        assertTrue(QaFullscreenTrace.reject(t,true,GATE_BUSY));assertFalse(QaFullscreenTrace.reject(t,false,GATE_INACTIVE));
        assertTrue(QaFullscreenTrace.reject(null,true,GATE_BUSY));assertFalse(QaFullscreenTrace.reject(null,false,GATE_BUSY));
        assertEquals(java.util.List.of(GATE_BUSY),t.snapshot().ordered());
        assertEquals(LEASE_EXPIRED,QaFullscreenTrace.budget(0));assertEquals(LEASE_SHORT,QaFullscreenTrace.budget(250));
        assertEquals(LEASE_MID,QaFullscreenTrace.budget(251));assertEquals(LEASE_MID,QaFullscreenTrace.budget(750));
        assertEquals(LEASE_LONG,QaFullscreenTrace.budget(751));assertEquals(LEASE_LONG,QaFullscreenTrace.budget(1500));
        assertEquals(LEASE_OVER_LIMIT,QaFullscreenTrace.budget(1501));
        assertEquals(LEASE_LONG,QaFullscreenTrace.budget(1500,true));
        assertEquals(LEASE_EXTENDED,QaFullscreenTrace.budget(1501,true));
        assertEquals(LEASE_EXTENDED,QaFullscreenTrace.budget(3000,true));
        assertEquals(LEASE_OVER_LIMIT,QaFullscreenTrace.budget(3001,true));
        assertEquals(LEASE_OVER_LIMIT,QaFullscreenTrace.budget(1501,false));
        assertEquals(LEASE_EXTENDED,new FullscreenLease("reward",3000,true).qaBudget(0));
    }
    @Test public void readingLeaseBudgetDoesNotMutateAuthority(){
        for(long now:new long[]{0,1499,1500,1501}){
            var original=new FullscreenLease("fixture",1500);var observed=new FullscreenLease("fixture",1500);
            observed.qaBudget(now);assertEquals(original.expire(now),observed.expire(now));
            observed.qaBudget(now);assertEquals(original.willOpen(now,true),observed.willOpen(now,true));
            observed.qaBudget(now+600000);assertEquals(original.expire(now+600000),observed.expire(now+600000));
            assertEquals(original.opened(),observed.opened());assertEquals(original.terminal(),observed.terminal());
        }
    }
}
