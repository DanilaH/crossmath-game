package com.danilah.crossmath;

import java.util.Calendar;
import java.util.TimeZone;

/** Crossmath policy using the eligibility, occurrence and expiry rules from GameKit #165. */
final class ReminderPlanner {
 enum Kind {
  DAILY("daily"), OPENING("league-opening"), CLOSING("league-closing");
  final String route;
  Kind(String route){this.route=route;}
 }

 record Week(String startDay,long endAt,long points) {}
 record League(long observedAt,Week active,Week previous) {}
 record Daily(boolean solved,boolean move,String streakLast) {}
 record State(String profile,TimeZone zone,String savedDay,boolean english,Daily daily,League league) {}
 record Plan(Kind kind,String day,long due,long expires) {
  String key(){return kind.route+":"+day;}
 }

 private ReminderPlanner(){}

 static Plan next(State state,long now,String last,boolean dailyAllowed,boolean leagueAllowed,Plan armed){
  Calendar day=DailyReminderClock.at(now,state.zone);
  for(int i=0;i<8;i++,day.add(Calendar.DAY_OF_YEAR,1)){
   Plan candidate=select(state,day,now,last,dailyAllowed,leagueAllowed);
   if(candidate!=null&&(candidate.due>now||candidate.equals(armed)))return candidate;
  }
  return null;
 }

 static Plan select(State state,Calendar day,long now,String last,boolean dailyAllowed,boolean leagueAllowed){
  String date=DailyReminderClock.day(day);
  if(date.compareTo(last)<=0||date.compareTo(state.savedDay)<0)return null;
  if(dailyAllowed){
   Plan daily=forKind(state,day,now,Kind.DAILY);
   if(daily!=null)return daily;
  }
  if(!leagueAllowed)return null;
  Plan opening=forKind(state,day,now,Kind.OPENING);
  return opening!=null?opening:forKind(state,day,now,Kind.CLOSING);
 }

 static Plan forKind(State state,Calendar day,long now,Kind kind){
  String date=DailyReminderClock.day(day);
  if(date.compareTo(state.savedDay)<0||DailyReminderClock.day(DailyReminderClock.at(now,state.zone)).compareTo(state.savedDay)<0)return null;
  long due=hour(day,19),end=hour(day,21);
  if(now>=end)return null;
  if(kind==Kind.DAILY){
   if(state.daily==null||date.equals(state.savedDay)&&state.daily.solved)return null;
   return new Plan(kind,date,due,end);
  }
  League league=state.league;
  if(league==null||now<league.observedAt)return null;
  Week active=league.active;
  if(kind==Kind.OPENING){
   if(day.get(Calendar.DAY_OF_WEEK)!=Calendar.MONDAY||active!=null&&active.startDay.equals(date))return null;
   long boundary=hour(day,0);
   Week previous=active!=null&&active.endAt==boundary?active:league.previous;
   if(previous==null||previous.endAt!=boundary||previous.points<=0)return null;
   return new Plan(kind,date,due,end);
  }
  if(active==null||active.points<=0||now>=active.endAt)return null;
  String finalDay=DailyReminderClock.day(DailyReminderClock.at(active.endAt-1,state.zone));
  if(!date.equals(finalDay)||due>=active.endAt)return null;
  return new Plan(kind,active.startDay,due,Math.min(end,active.endAt));
 }

 static long hour(Calendar day,int hour){
  Calendar moment=(Calendar)day.clone();
  moment.set(Calendar.HOUR_OF_DAY,hour);moment.set(Calendar.MINUTE,0);
  moment.set(Calendar.SECOND,0);moment.set(Calendar.MILLISECOND,0);
  return moment.getTimeInMillis();
 }
}
