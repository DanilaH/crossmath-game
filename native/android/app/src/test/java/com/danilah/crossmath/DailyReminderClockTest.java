package com.danilah.crossmath;

import java.time.Instant;
import java.util.TimeZone;
import org.junit.Test;
import static org.junit.Assert.*;

public final class DailyReminderClockTest {
 private static long time(String iso){return Instant.parse(iso).toEpochMilli();}

 @Test public void schedulesSevenInProfileZoneAcrossDaylightSaving(){
  TimeZone paris=TimeZone.getTimeZone("Europe/Paris");
  assertEquals(time("2026-03-29T17:00:00Z"),DailyReminderClock.next(time("2026-03-28T18:30:00Z"),paris,"2026-03-28",false));
  assertEquals(time("2026-03-29T17:00:00Z"),DailyReminderClock.next(time("2026-03-28T13:00:00Z"),paris,"2026-03-28",true));
 }

 @Test public void deduplicatesAndSuppressesStaleSolvedAndRollbackAlarms(){
  TimeZone zone=TimeZone.getTimeZone("Asia/Yekaterinburg");
  long due=time("2026-12-02T14:00:00Z");
  assertTrue(DailyReminderClock.deliverable(due+60_000,due,zone,"2026-12-01",true,"2026-12-01"));
  assertFalse(DailyReminderClock.deliverable(due+60_000,due,zone,"2026-12-02",true,""));
  assertFalse(DailyReminderClock.deliverable(due+60_000,due,zone,"2026-12-02",false,"2026-12-02"));
  assertFalse(DailyReminderClock.deliverable(due+9_000_000,due,zone,"2026-12-02",false,""));
  assertEquals(-1,DailyReminderClock.next(due-60_000,zone,"2026-12-03",false));
 }
}
