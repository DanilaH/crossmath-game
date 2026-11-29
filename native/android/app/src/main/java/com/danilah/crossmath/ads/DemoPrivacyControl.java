package com.danilah.crossmath.ads;
public interface DemoPrivacyControl {
 boolean privacyLoaded();Boolean ageRestricted();Boolean userConsent();
 void savePrivacy(boolean ageRestricted,boolean consent,java.util.function.Consumer<Boolean> done);
}
