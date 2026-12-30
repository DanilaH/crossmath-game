package com.danilah.crossmath.ads;
import org.junit.Test;
import static org.junit.Assert.*;
public class FullscreenLeaseTest {
    @Test public void preShowDeadlineForbidsLateAutoplay(){FullscreenLease l=new FullscreenLease("a",1500);assertTrue(l.expire(1500));assertFalse(l.willOpen(1501,true));}
    @Test public void displayedAdHasNoGenericTimeout(){FullscreenLease l=new FullscreenLease("a",1500);assertTrue(l.willOpen(1499,true));assertFalse(l.expire(600000));assertFalse(l.terminal());assertTrue(l.finish());}
    @Test public void cannotOpenInBackgroundOrTwice(){FullscreenLease l=new FullscreenLease("a",1500);assertFalse(l.willOpen(100,false));assertTrue(l.willOpen(101,true));assertFalse(l.willOpen(102,true));}
    @Test public void cancelledOwnerRejectsCallbacks(){FullscreenLease l=new FullscreenLease("a",1500);assertTrue(l.finish());assertFalse(l.finish());assertFalse(l.willOpen(101,true));}
    @Test public void exactBoundaryIsExpired(){assertFalse(new FullscreenLease("a",1500).willOpen(1500,true));assertFalse(new FullscreenLease("b",1500).expire(1499));}
    @Test public void exactFormatCaps(){
        assertEquals(1500L,FullscreenLease.maxWindow(false));assertEquals(3000L,FullscreenLease.maxWindow(true));
        assertTrue(new FullscreenLease("interstitial",1500,false).willOpen(1499,true));
        assertFalse(new FullscreenLease("interstitial",1500,false).willOpen(1500,true));
        assertTrue(new FullscreenLease("reward",3000,true).willOpen(2999,true));
        assertFalse(new FullscreenLease("reward",3000,true).willOpen(3000,true));
    }
    @Test public void preparationCannotRenewDeadlineOrUndoStickyOwnerCancellation(){
        FullscreenLease lease=new FullscreenLease("reward",3000);
        assertTrue(lease.canPrepare(2999));assertFalse(lease.canPrepare(3000));assertFalse(lease.willOpen(3000,true));
        FullscreenLease lostFocus=new FullscreenLease("reward2",3000);
        assertTrue(lostFocus.canPrepare(100));assertTrue(lostFocus.finish());
        assertFalse(lostFocus.canPrepare(101));assertFalse(lostFocus.willOpen(102,true));
        FullscreenLease opened=new FullscreenLease("reward3",3000);
        assertTrue(opened.willOpen(2999,true));assertFalse(opened.canPrepare(3000));assertFalse(opened.expire(60000));
        assertTrue(opened.opened());assertFalse(opened.terminal());
    }
}
