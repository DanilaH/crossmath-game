package com.danilah.crossmath.ads;

import org.junit.Test;
import static org.junit.Assert.*;

/** No Android/SDK, network, identifiers, or analytics consent required. */
public class AdHealthTest {
    @Test public void ownerCountersAreBoundedIndependentAndSnapshotsImmutable(){
        AdHealth health=new AdHealth();
        health.attempted(AdDiagnostic.Format.banner);
        health.result(AdDiagnostic.Format.banner,AdHealth.Result.loaded);
        AdHealth.Snapshot first=health.snapshot(AdHealth.Init.awaiting_callback,false);
        health.attempted(AdDiagnostic.Format.rewarded);
        health.result(AdDiagnostic.Format.rewarded,AdHealth.Result.timeout);
        health.result(AdDiagnostic.Format.interstitial,AdHealth.Result.exception);
        AdHealth.Snapshot second=health.snapshot(AdHealth.Init.ready,true);
        assertEquals(0,first.formats().get(AdDiagnostic.Format.rewarded).attempted());
        assertEquals(1,second.formats().get(AdDiagnostic.Format.banner).loaded());
        assertEquals(1,second.formats().get(AdDiagnostic.Format.rewarded).timedOut());
        assertEquals(AdHealth.Result.exception,second.formats().get(AdDiagnostic.Format.interstitial).last());
        assertTrue(second.ownerReady());
        for(int i=0;i<11000;i++)health.attempted(AdDiagnostic.Format.banner);
        assertEquals(10000,health.snapshot(AdHealth.Init.ready,true).formats().get(AdDiagnostic.Format.banner).attempted());
        assertEquals(1,first.formats().get(AdDiagnostic.Format.banner).attempted());
        try{first.formats().clear();fail("snapshot mutable");}catch(UnsupportedOperationException expected){}
    }
    @Test public void readOnlyInitStatusNeverStartsRetriesOrChangesGate(){
        SdkInitGate gate=new SdkInitGate();
        assertEquals(AdHealth.Init.not_started,gate.health());
        long token=gate.begin(100);
        assertEquals(AdHealth.Init.awaiting_callback,gate.health());
        assertFalse(gate.expired(token,30099));
        assertTrue(gate.expired(token,30100));
        assertEquals(AdHealth.Init.slow_callback,gate.health());
        assertEquals(-1L,gate.begin(100000));
        assertTrue(gate.complete(token));
        assertEquals(AdHealth.Init.ready,gate.health());
        assertEquals(-1L,gate.begin(100001));
        SdkInitGate broken=new SdkInitGate();
        broken.begin(0);broken.disable();
        assertEquals(AdHealth.Init.unavailable_until_restart,broken.health());
        assertEquals(-1L,broken.begin(100000));
    }
    @Test public void unconfiguredProviderSnapshotContainsNoAttempts(){
        var h=new CrossmathAdProvider.Unconfigured().healthSnapshot();
        assertEquals(AdHealth.Init.unconfigured,h.init());
        assertFalse(h.ownerReady());
        for(var count:h.formats().values()){
            assertEquals(0,count.attempted());
            assertEquals(AdHealth.Result.none,count.last());
        }
    }
}
