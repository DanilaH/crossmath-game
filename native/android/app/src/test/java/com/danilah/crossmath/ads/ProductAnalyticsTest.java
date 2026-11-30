package com.danilah.crossmath.ads;
import org.junit.Test;
import java.util.Collections;
import static org.junit.Assert.*;
public class ProductAnalyticsTest {
 @Test public void customTelemetryIsUnconditionallyDisabled(){assertFalse(ProductAnalytics.DISABLED.send("puzzle_completed",Collections.singletonMap("coins",15)));assertFalse(ProductAnalytics.DISABLED.send(null,null));}
 @Test public void diagnosticVocabularyHasNoVendorPayload(){assertEquals(3,AdDiagnostic.Format.values().length);assertEquals(4,AdDiagnostic.Phase.values().length);assertEquals(5,AdDiagnostic.Outcome.values().length);}
}
