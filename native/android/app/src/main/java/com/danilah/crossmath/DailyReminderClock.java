package com.danilah.crossmath;

import java.util.Calendar;
import java.util.Locale;
import java.util.TimeZone;

/** Civil-time policy for a single local reminder. Calendar keeps Android 7 compatibility. */
final class DailyReminderClock {
 static final int HOUR=19;
 private static final long LATE_LIMIT_MS=2*60*60*1_000L;

 private DailyReminderClock(){}

 static Calendar at(long millis,TimeZone zone){
  Calendar value=Calendar.getInstance(zone,Locale.ROOT);
  value.setTimeInMillis(millis);
  return value;
 }

 static String day(Calendar value){
  return String.format(Locale.ROOT,"%04d-%02d-%02d",value.get(Calendar.YEAR),value.get(Calendar.MONTH)+1,value.get(Calendar.DAY_OF_MONTH));
 }

 static long next(long millis,TimeZone zone,String savedDay,boolean solved){
  Calendar now=at(millis,zone),alarm=(Calendar)now.clone();
  String today=day(now);
  if(today.compareTo(savedDay)<0)return -1;
  alarm.set(Calendar.HOUR_OF_DAY,HOUR);
  alarm.set(Calendar.MINUTE,0);alarm.set(Calendar.SECOND,0);alarm.set(Calendar.MILLISECOND,0);
  if(millis>=alarm.getTimeInMillis()||solved&&today.equals(savedDay))alarm.add(Calendar.DAY_OF_YEAR,1);
  return alarm.getTimeInMillis();
 }

 static boolean deliverable(long millis,long planned,TimeZone zone,String savedDay,boolean solved,String previous){
  if(planned<=0||millis<planned||millis-planned>LATE_LIMIT_MS)return false;
  String today=day(at(millis,zone));
  return today.equals(day(at(planned,zone)))&&today.compareTo(savedDay)>=0&&today.compareTo(previous)>0
      &&(!today.equals(savedDay)||!solved);
 }
}
