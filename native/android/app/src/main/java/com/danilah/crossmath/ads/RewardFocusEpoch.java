package com.danilah.crossmath.ads;

import java.util.UUID;

/** Ephemeral native owner capability. Never persisted, diagnosed or sent to SDK analytics. */
public final class RewardFocusEpoch {
    private final String owner=UUID.randomUUID().toString();
    private long generation;
    public String token(){return owner+":"+generation;}
    /** Main-thread lifecycle invalidation; duplicate invalidations remain safe. */
    public void invalidate(){generation++;}
    public boolean matches(Object candidate){return candidate instanceof String&&token().equals(candidate);}
}
