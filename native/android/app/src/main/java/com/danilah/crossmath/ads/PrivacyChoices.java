package com.danilah.crossmath.ads;
import java.util.Arrays;
/** Separate app-private choice record; never part of the game save or inferred from a region. */
public final class PrivacyChoices {
 public final boolean ageRestricted,consent;
 public PrivacyChoices(boolean age,boolean consent){ageRestricted=age;this.consent=consent;}
 public byte[] encode(){return new byte[]{68,80,67,49,(byte)(ageRestricted?1:0),(byte)(consent?1:0)};}
 public static PrivacyChoices decode(byte[] b){if(b==null||b.length!=6||b[0]!=68||b[1]!=80||b[2]!=67||b[3]!=49||b[4]<0||b[4]>1||b[5]<0||b[5]>1)return null;return new PrivacyChoices(b[4]==1,b[5]==1);}
 public static boolean confirmed(byte[] expected,byte[] actual){return Arrays.equals(expected,actual)&&decode(actual)!=null;}
}
