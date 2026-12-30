package com.danilah.crossmath.ads;

import org.junit.Test;
import static org.junit.Assert.*;

public class AnalyticsInitialPreferenceTest {
    @Test public void freshInstallationDefaultsOn() {
        assertTrue(AnalyticsInitialPreference.resolve(null,100L,100L));
    }

    @Test public void previousRefusalOverridesFreshHint() {
        assertFalse(AnalyticsInitialPreference.resolve(false,100L,100L));
        assertFalse(AnalyticsInitialPreference.resolve(false,100L,200L));
    }

    @Test public void previousAcceptanceOverridesUpgradeHint() {
        assertTrue(AnalyticsInitialPreference.resolve(true,100L,200L));
        assertTrue(AnalyticsInitialPreference.resolve(true,0L,0L));
    }

    @Test public void unknownAndUpdatedInstallationsRemainOff() {
        assertFalse(AnalyticsInitialPreference.resolve(null,100L,200L));
        assertFalse(AnalyticsInitialPreference.resolve(null,0L,0L));
        assertFalse(AnalyticsInitialPreference.resolve(null,200L,100L));
        assertFalse(AnalyticsInitialPreference.resolve(null,-1L,-1L));
    }
    @Test public void unconfirmedWriteCannotBeReadEvenIfRamChanged() {
        AnalyticsInitialPreference.Guard guard=new AnalyticsInitialPreference.Guard();
        Boolean ram=null;
        guard.requireReadable();guard.beginWrite();ram=true;guard.finishWrite(false);assertTrue(ram);
        for(int n=0;n<2;n++){try{guard.requireReadable();fail("Unconfirmed memory value was readable");}catch(IllegalStateException expected){}}
        guard.beginWrite();ram=false;guard.finishWrite(true);guard.requireReadable();assertFalse(ram);
    }
    @Test public void thrownWriteRemainsBlocked() {
        AnalyticsInitialPreference.Guard guard=new AnalyticsInitialPreference.Guard();guard.beginWrite();
        try{guard.requireReadable();fail("Unconfirmed write was readable");}catch(IllegalStateException expected){}
        guard.beginWrite();guard.finishWrite(true);guard.requireReadable();
    }
}
