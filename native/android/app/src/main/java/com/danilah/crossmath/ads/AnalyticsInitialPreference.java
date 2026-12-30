package com.danilah.crossmath.ads;

/** Initial policy; explicit choices always take priority over installation metadata. */
public final class AnalyticsInitialPreference {
    private AnalyticsInitialPreference() {}

    /** A failed synchronous preference commit may still modify RAM. Never trust it. */
    public static final class Guard {
        private boolean writeUnconfirmed;
        public void requireReadable() { if(writeUnconfirmed) throw new IllegalStateException("Preference unavailable"); }
        public void beginWrite() { writeUnconfirmed=true; }
        public void finishWrite(boolean saved) { if(saved) writeUnconfirmed=false; }
    }

    public static boolean resolve(Boolean saved, long firstInstallTime, long lastUpdateTime) {
        if(saved!=null)return saved;
        // A missing/invalid timestamp or an update does not establish a fresh installation.
        return firstInstallTime>0 && firstInstallTime==lastUpdateTime;
    }
}
