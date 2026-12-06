package com.danilah.crossmath;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import java.util.Arrays;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

public final class DailyReminder extends BroadcastReceiver {
 static final String ENTRY="com.danilah.crossmath.DAILY_OPEN";
 private static final String ALARM="com.danilah.crossmath.DAILY_ALARM", CHANNEL="daily-task";
 private static final int ID=1900;
 private static volatile boolean appVisible;
 private static long scheduledAt;

 static void visible(boolean value){appVisible=value;}

 @Override public void onReceive(Context context,Intent intent){
  PendingResult pending=goAsync();
  GameStoragePlugin.IO.execute(()->{
   try{
    if(ALARM.equals(intent.getAction()))deliver(context,intent.getLongExtra("due",-1));
    sync(context);
   }catch(Exception ignored){/* Optional reminder work cannot enter game recovery. */}
   finally{pending.finish();}
  });
 }

 static void requestSync(Context context){
  Context application=context.getApplicationContext();
  GameStoragePlugin.IO.execute(()->{try{sync(application);}catch(Exception ignored){/* No gameplay dependency. */}});
 }

 static void primaryChanged(Context context,String before,String after){
  if(activeReminder(before)||activeReminder(after))requestSync(context);
 }

 private static boolean activeReminder(String raw){
  return raw!=null&&(raw.contains("\"dailyReminder\":\"enabled\"")||raw.contains("\"dailyReminder\":{"));
 }

 private record State(TimeZone zone,String day,boolean solved,boolean english){}

 private static State read(Context context)throws Exception{
  String raw=GameStoragePlugin.readPrimary(context);
  if(raw==null)return null;
  JSONObject root=new JSONObject(raw);
  if(root.optInt("schemaVersion")!=4)return null;
  if(root.has("storageFormat")){
   if(!"crossmath.pages.v1".equals(root.optString("storageFormat"))||!root.optString("root").matches("[a-f0-9]{64}"))return null;
   JSONObject value=root.optJSONObject("dailyReminder");
   return value==null?null:state(value.getString("zone"),value.getString("day"),value.getBoolean("solved"),value.getString("language"));
  }
  JSONObject meta=root.getJSONObject("meta");
  if(!"enabled".equals(meta.optString("dailyReminder")))return null;
  String day=meta.getString("effectiveDay");
  JSONArray dates=meta.getJSONArray("completedDates");
  boolean solved=false;
  for(int i=0;i<dates.length();i++)if(day.equals(dates.getString(i))){solved=true;break;}
  return state(root.getJSONObject("profile").getString("timeZone"),day,solved,root.getJSONObject("settings").getString("language"));
 }

 private static State state(String zone,String day,boolean solved,String lang){
  if(!day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")||!Arrays.asList(TimeZone.getAvailableIDs()).contains(zone)
     ||!("ru".equals(lang)||"en".equals(lang)))return null;
  return new State(TimeZone.getTimeZone(zone),day,solved,"en".equals(lang));
 }

 static boolean allowed(Context context){
  NotificationManager manager=context.getSystemService(NotificationManager.class);
  if(manager==null||!manager.areNotificationsEnabled())return false;
  if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return false;
  if(Build.VERSION.SDK_INT>=26){
   NotificationChannel channel=manager.getNotificationChannel(CHANNEL);
   return channel==null||channel.getImportance()!=NotificationManager.IMPORTANCE_NONE;
  }
  return true;
 }

 private static PendingIntent pendingAlarm(Context context,long due,int flag){
  Intent alarm=new Intent(context,DailyReminder.class).setAction(ALARM).putExtra("due",due);
  return PendingIntent.getBroadcast(context,ID,alarm,flag|PendingIntent.FLAG_IMMUTABLE);
 }

 private static SharedPreferences journal(Context context){
  return context.getSharedPreferences("daily-reminder-delivery",Context.MODE_PRIVATE);
 }

 private static void sync(Context context)throws Exception{
  AlarmManager alarms=context.getSystemService(AlarmManager.class);
  NotificationManager notifications=context.getSystemService(NotificationManager.class);
  if(alarms==null||notifications==null)return;
  State value;
  try{value=read(context);}catch(Exception unreadable){value=null;}
  PendingIntent previous=pendingAlarm(context,-1,PendingIntent.FLAG_NO_CREATE);
  if(value==null||!allowed(context)){
   if(previous!=null)alarms.cancel(previous);
   scheduledAt=0;
   notifications.cancel(ID);
   return;
  }
  long now=System.currentTimeMillis();
  String today=DailyReminderClock.day(DailyReminderClock.at(now,value.zone));
  String last=journal(context).getString("last", "");
  boolean solved=value.solved&&today.equals(value.day);
  if(appVisible||solved||!today.equals(last))notifications.cancel(ID);
  long next=DailyReminderClock.next(now,value.zone,value.day,solved||today.equals(last));
  if(next<0){if(previous!=null)alarms.cancel(previous);scheduledAt=0;return;}
  if(previous!=null&&next==scheduledAt)return;
  alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,next,pendingAlarm(context,next,PendingIntent.FLAG_UPDATE_CURRENT));
  scheduledAt=next;
 }

 private static void deliver(Context context,long due)throws Exception{
  if(appVisible||CrossmathAdsPlugin.fullscreenInProgress()||!allowed(context))return;
  State value=read(context);
  if(value==null)return;
  long now=System.currentTimeMillis();
  SharedPreferences journal=journal(context);
  if(!DailyReminderClock.deliverable(now,due,value.zone,value.day,value.solved,journal.getString("last","")))return;
  NotificationManager notifications=context.getSystemService(NotificationManager.class);
  if(notifications==null)return;
  if(Build.VERSION.SDK_INT>=26)notifications.createNotificationChannel(new NotificationChannel(
      CHANNEL,value.english?"Daily challenge":"Задача дня",NotificationManager.IMPORTANCE_DEFAULT));
  if(!allowed(context))return;
  String today=DailyReminderClock.day(DailyReminderClock.at(now,value.zone));
  if(!journal.edit().putString("last",today).commit())return;
  Intent open=new Intent(context,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(ENTRY,true);
  PendingIntent tap=PendingIntent.getActivity(context,ID,open,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
  notifications.notify(ID,new NotificationCompat.Builder(context,CHANNEL)
      .setSmallIcon(android.R.drawable.ic_popup_reminder)
      .setContentTitle(value.english?"Today’s Crossmath":"Задача дня Crossmath")
      .setContentText(value.english?"A new daily puzzle is waiting.":"Сегодняшняя задача ждёт решения.")
      .setContentIntent(tap).setAutoCancel(true).build());
 }
}
