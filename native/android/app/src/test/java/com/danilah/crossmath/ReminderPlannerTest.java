package com.danilah.crossmath;

import static org.junit.Assert.*;
import java.time.Instant;
import java.util.TimeZone;
import org.junit.Test;

public final class ReminderPlannerTest {
 private static final TimeZone UTC=TimeZone.getTimeZone("UTC");
 private static final long SUNDAY=at("2026-12-06T18:55:00Z"),MONDAY=at("2026-12-07T18:55:00Z");
 private static final ReminderPlanner.Week WEEK=new ReminderPlanner.Week("2026-11-30",at("2026-12-07T00:00:00Z"),4);
 private static final ReminderPlanner.League LEAGUE=new ReminderPlanner.League(SUNDAY,WEEK,null);

 private static long at(String value){return Instant.parse(value).toEpochMilli();}
 private static ReminderPlanner.State state(String day,ReminderPlanner.Daily daily,ReminderPlanner.League league){
  return new ReminderPlanner.State("player",UTC,day,false,daily,league);
 }

 @Test public void dailyWinsBothOverlapsAndOneDateIsSpent(){
  var daily=new ReminderPlanner.Daily(false,false,"2026-12-05");
  var state=state("2026-12-06",daily,LEAGUE);
  for(long now:new long[]{SUNDAY,MONDAY}){
   var plan=ReminderPlanner.next(state,now,"",true,true,null);
   assertEquals(ReminderPlanner.Kind.DAILY,plan.kind());
   var next=ReminderPlanner.next(state,now,plan.day(),true,true,null);
   assertTrue(next.due()>plan.expires());
  }
  assertEquals(ReminderPlanner.Kind.CLOSING,ReminderPlanner.next(state,SUNDAY,"",false,true,null).kind());
  assertEquals(ReminderPlanner.Kind.OPENING,ReminderPlanner.next(state,MONDAY,"",false,true,null).kind());
 }

 @Test public void openingWorksWithPreviousOrUnsettledWeekAndSkipsAlreadyJoined(){
  var before=state("2026-12-06",null,LEAGUE);
  var settled=state("2026-12-07",null,new ReminderPlanner.League(MONDAY,null,WEEK));
  var opening=ReminderPlanner.next(before,MONDAY,"",false,true,null);
  assertEquals(opening,ReminderPlanner.next(settled,MONDAY,"",false,true,null));
  assertEquals("league-opening:2026-12-07",opening.key());
  var zero=new ReminderPlanner.Week(WEEK.startDay(),WEEK.endAt(),0);
  assertNull(ReminderPlanner.next(state("2026-12-07",null,new ReminderPlanner.League(MONDAY,null,zero)),MONDAY,"",false,true,null));
  var joined=new ReminderPlanner.Week("2026-12-07",at("2026-12-14T00:00:00Z"),0);
  assertNull(ReminderPlanner.next(state("2026-12-07",null,new ReminderPlanner.League(MONDAY,joined,WEEK)),MONDAY,"",false,true,null));
  assertNull(ReminderPlanner.next(before,at("2026-12-14T18:55:00Z"),"",false,true,null));
 }

 @Test public void lateOnlyForArmedOccurrenceBeforeItsExpiry(){
  var state=state("2026-12-06",new ReminderPlanner.Daily(false,false,""),null);
  var plan=ReminderPlanner.next(state,SUNDAY,"",true,false,null);
  long late=at("2026-12-06T19:10:00Z");
  assertEquals(plan,ReminderPlanner.next(state,late,"",true,false,plan));
  assertNotEquals(plan,ReminderPlanner.next(state,late,"",true,false,null));
  assertNotEquals(plan,ReminderPlanner.next(state,plan.expires(),"",true,false,plan));
  assertNotEquals(plan,ReminderPlanner.next(state,late,plan.day(),true,false,plan));
  var solved=state("2026-12-06",new ReminderPlanner.Daily(true,false,""),LEAGUE);
  assertEquals(ReminderPlanner.Kind.CLOSING,ReminderPlanner.next(solved,SUNDAY,"",true,true,null).kind());
  assertNull(ReminderPlanner.next(state,at("2026-12-05T19:00:00Z"),"",true,false,null));
 }

 @Test public void localSlotsSurviveDstAndEnglishAndRussianCopyIsCompact(){
  var paris=new ReminderPlanner.State("player",TimeZone.getTimeZone("Europe/Paris"),"2026-03-28",true,new ReminderPlanner.Daily(true,false,"2026-03-28"),null);
  var plan=ReminderPlanner.next(paris,at("2026-03-28T17:50:00Z"),"",true,false,null);
  assertEquals(at("2026-03-29T17:00:00Z"),plan.due());
  assertEquals("Keep your streak going",ReminderCreative.choose(paris,plan).title());
  for(boolean english:new boolean[]{true,false}){
   for(var kind:ReminderPlanner.Kind.values()){
    for(var daily:new ReminderPlanner.Daily[]{new ReminderPlanner.Daily(false,true,""),new ReminderPlanner.Daily(false,false,"2026-12-05"),new ReminderPlanner.Daily(false,false,"")}){
     var state=new ReminderPlanner.State("player",UTC,"2026-12-06",english,daily,LEAGUE);
     long due=at("2026-12-06T19:00:00Z");
     var copy=ReminderCreative.choose(state,new ReminderPlanner.Plan(kind,"2026-12-06",due,due+7_200_000));
     assertTrue(copy.title().codePointCount(0,copy.title().length())<=30);
     assertTrue(copy.body().codePointCount(0,copy.body().length())<=40);
     assertEquals(kind==ReminderPlanner.Kind.CLOSING,copy.body().endsWith("🏁"));
    }
   }
  }
 }
}
