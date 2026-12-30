package com.danilah.crossmath.ads;
import org.junit.Test;
import static org.junit.Assert.*;
public class RewardFocusEpochTest {
    @Test public void focusLossIsStickyEvenAfterRegain(){
        RewardFocusEpoch focus=new RewardFocusEpoch();String before=focus.token();
        assertTrue(focus.matches(before));focus.invalidate();
        assertFalse(focus.matches(before));String after=focus.token();assertTrue(focus.matches(after));
        focus.invalidate();assertFalse(focus.matches(after));assertTrue(focus.matches(focus.token()));
    }
    @Test public void newActivityAndMalformedOrMissingTokenAreRejected(){
        RewardFocusEpoch old=new RewardFocusEpoch(),replacement=new RewardFocusEpoch();
        assertFalse(replacement.matches(old.token()));assertFalse(old.matches(null));assertFalse(old.matches(1L));
        assertFalse(old.matches(""));assertFalse(old.matches(old.token()+"suffix"));
        assertTrue(replacement.matches(replacement.token()));
    }
}
