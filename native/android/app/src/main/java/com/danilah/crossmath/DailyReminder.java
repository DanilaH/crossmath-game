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
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.Arrays;
import java.util.Calendar;
import java.util.TimeZone;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONObject;
import static com.danilah.crossmath.ReminderPlanner.Kind;
import static com.danilah.crossmath.ReminderPlanner.Plan;
import static com.danilah.crossmath.ReminderPlanner.State;

public final class DailyReminder extends BroadcastReceiver {
 static final String ENTRY="com.danilah.crossmath.REMINDER_TOKEN";
 private static final String ALARM="com.danilah.crossmath.DAILY_ALARM", DAILY="daily-task", LEAGUE="league-weekly";
 private static final int ID=1900;
 private static volatile boolean appVisible;
 private static long scheduledAt;
 private static String scheduledKey;

 static void visible(boolean value){appVisible=value;}

 @Override public void onReceive(Context context,Intent intent){
  PendingResult pending=goAsync();
  GameStoragePlugin.IO.execute(()->{
   try{
    if(ALARM.equals(intent.getAction())){
     long due=intent.getLongExtra("due",-1);
     String key=intent.getStringExtra("key");
     if(due==scheduledAt&&java.util.Objects.equals(key,scheduledKey))resetScheduled();
     SharedPreferences journal=journal(context);
     Plan armed=readPlan(journal,"armed");
     if(armed!=null&&armed.due()==due&&armed.key().equals(key)&&System.currentTimeMillis()>=due){
      if(writePlan(journal.edit(),"armed",null).commit())deliver(context,armed,journal);
     }
    }else resetScheduled();
    sync(context);
   }catch(Exception ignored){/* Optional reminder work cannot enter game recovery. */}
   finally{pending.finish();}
  });
 }

 static void requestSync(Context context){
  Context application=context.getApplicationContext();
  GameStoragePlugin.IO.execute(()->{try{sync(application);}catch(Exception ignored){/* Optional. */}});
 }

 static void primaryChanged(Context context,String before,String after){
  if(hasReminder(before)||hasReminder(after))requestSync(context);
 }

 private static boolean hasReminder(String raw){
  return raw!=null&&(raw.contains("\"dailyReminder\":\"enabled\"")||raw.contains("\"dailyReminder\":{")||raw.contains("\"notifications\":{"));
 }

 private static State read(Context context)throws Exception{
  String raw=GameStoragePlugin.readPrimary(context);
  if(raw==null)return null;
  JSONObject root=new JSONObject(raw);
  if(root.optInt("schemaVersion")!=4)return null;
  boolean paged=root.has("storageFormat");
  if(paged&&(!"crossmath.pages.v1".equals(root.optString("storageFormat"))||!root.optString("root").matches("[a-f0-9]{64}")))return null;
  String profile=paged?root.getString("profileId"):root.getJSONObject("profile").getString("id");
  if(root.has("notifications")){
   JSONObject value=root.getJSONObject("notifications");
   if(value.getInt("version")!=1||value.getLong("revision")!=root.getLong("revision")||!profile.equals(value.getString("profile")))return null;
   JSONObject daily=value.optJSONObject("daily");
   JSONObject league=value.optJSONObject("league");
   return state(profile,value.getString("zone"),value.getString("day"),value.getString("language"),
    daily==null?null:new ReminderPlanner.Daily(daily.getBoolean("solved"),daily.getBoolean("savedMove"),daily.optString("streakLast","")),
    league==null?null:new ReminderPlanner.League(league.getLong("observedAt"),week(league,"active"),week(league,"previous")));
  }
  if(paged){
   JSONObject daily=root.optJSONObject("dailyReminder");
   return daily==null?null:state(profile,daily.getString("zone"),daily.getString("day"),daily.getString("language"),
    new ReminderPlanner.Daily(daily.getBoolean("solved"),false,""),null);
  }
  JSONObject meta=root.getJSONObject("meta");
  if(!"enabled".equals(meta.optString("dailyReminder")))return null;
  String day=meta.getString("effectiveDay");
  JSONArray dates=meta.getJSONArray("completedDates");
  boolean solved=false;
  for(int i=0;i<dates.length();i++)if(day.equals(dates.getString(i))){solved=true;break;}
  return state(profile,root.getJSONObject("profile").getString("timeZone"),day,root.getJSONObject("settings").getString("language"),
   new ReminderPlanner.Daily(solved,false,""),null);
 }

 private static ReminderPlanner.Week week(JSONObject league,String key)throws Exception{
  JSONObject week=league.optJSONObject(key);
  if(week==null)return null;
  String day=week.getString("startDay");
  long end=week.getLong("endAt"),points=week.getLong("points");
  if(!day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")||end<=0||points<0)throw new IllegalArgumentException("Invalid League reminder");
  return new ReminderPlanner.Week(day,end,points);
 }

 private static State state(String profile,String zone,String day,String lang,ReminderPlanner.Daily daily,ReminderPlanner.League league){
  if(profile.isEmpty()||!day.matches("[0-9]{4}-[0-9]{2}-[0-9]{2}")||!Arrays.asList(TimeZone.getAvailableIDs()).contains(zone)
     ||!("ru".equals(lang)||"en".equals(lang)))return null;
  return new State(profile,TimeZone.getTimeZone(zone),day,"en".equals(lang),daily,league);
 }

 static boolean allowed(Context context,boolean league){
  NotificationManager manager=context.getSystemService(NotificationManager.class);
  if(manager==null||!manager.areNotificationsEnabled()||league&&Build.VERSION.SDK_INT<26)return false;
  if(Build.VERSION.SDK_INT>=33&&context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return false;
  if(Build.VERSION.SDK_INT>=26){
   NotificationChannel channel=manager.getNotificationChannel(league?LEAGUE:DAILY);
   return channel==null||channel.getImportance()!=NotificationManager.IMPORTANCE_NONE;
  }
  return true;
 }

 private static PendingIntent pendingAlarm(Context context,long due,String key,int flag){
  Intent alarm=new Intent(context,DailyReminder.class).setAction(ALARM).putExtra("due",due).putExtra("key",key);
  return PendingIntent.getBroadcast(context,ID,alarm,flag|PendingIntent.FLAG_IMMUTABLE);
 }

 private static SharedPreferences journal(Context context){
  return context.getSharedPreferences("daily-reminder-delivery",Context.MODE_PRIVATE);
 }

 private static Plan readPlan(SharedPreferences journal,String prefix){
  String kind=journal.getString(prefix+"Kind",null),day=journal.getString(prefix+"Day",null);
  if(kind==null||day==null)return null;
  try{return new Plan(Kind.valueOf(kind),day,journal.getLong(prefix+"Due",0),journal.getLong(prefix+"Expires",0));}
  catch(IllegalArgumentException invalid){return null;}
 }

 private static SharedPreferences.Editor writePlan(SharedPreferences.Editor edit,String prefix,Plan plan){
  if(plan==null)return edit.remove(prefix+"Kind").remove(prefix+"Day").remove(prefix+"Due").remove(prefix+"Expires");
  return edit.putString(prefix+"Kind",plan.kind().name()).putString(prefix+"Day",plan.day())
   .putLong(prefix+"Due",plan.due()).putLong(prefix+"Expires",plan.expires());
 }

 private static void resetScheduled(){scheduledAt=0;scheduledKey=null;}

 private static String lastDay(SharedPreferences prefs,String profile){
  String owner=prefs.getString("lastProfile",null);
  return owner==null||owner.equals(profile)?prefs.getString("last", ""):"";
 }

 private static void sync(Context context)throws Exception{
  AlarmManager alarms=context.getSystemService(AlarmManager.class);
  NotificationManager manager=context.getSystemService(NotificationManager.class);
  if(alarms==null||manager==null)return;
  State state;
  try{state=read(context);}catch(Exception unreadable){state=null;}
  SharedPreferences prefs=journal(context);
  Plan armed=readPlan(prefs,"armed");
  Plan shown=readPlan(prefs,"shown");
  long now=System.currentTimeMillis();
  if(shown!=null&&!currentNotification(context,state,prefs,shown,now)){
   manager.cancel(ID);
   writePlan(prefs.edit(),"shown",null).remove("tap").commit();
   shown=null;
  }
  if(shown==null&&!prefs.getBoolean("v2",false)){
   manager.cancel(ID);
   prefs.edit().putBoolean("v2",true).commit();
  }
  if(state!=null&&!state.profile().equals(prefs.getString("armedProfile",null)))armed=null;
  Plan next=state==null?null:ReminderPlanner.next(state,now,lastDay(prefs,state.profile()),allowed(context,false),allowed(context,true),armed);
  Plan persisted=readPlan(prefs,"armed");
  if(!java.util.Objects.equals(persisted,next)||next!=null&&armed==null){
   SharedPreferences.Editor edit=writePlan(prefs.edit(),"armed",next);
   if(next==null)edit.remove("armedProfile");else edit.putString("armedProfile",state.profile());
   if(!edit.commit())return;
  }
  long due=next==null?0:next.due();
  String key=next==null?null:next.key();
  if(Build.VERSION.SDK_INT<26&&shown!=null&&(due==0||shown.expires()<due)){
   due=shown.expires();key="cleanup";
  }
  PendingIntent previous=pendingAlarm(context,-1,null,PendingIntent.FLAG_NO_CREATE);
  if(due==0){if(previous!=null){alarms.cancel(previous);previous.cancel();}resetScheduled();return;}
  if(previous!=null&&due==scheduledAt&&key.equals(scheduledKey))return;
  alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,due,pendingAlarm(context,due,key,PendingIntent.FLAG_UPDATE_CURRENT));
  scheduledAt=due;scheduledKey=key;
 }

 private static boolean currentNotification(Context context,State state,SharedPreferences prefs,Plan shown,long now){
  if(state==null||!state.profile().equals(prefs.getString("shownProfile",null))||now<shown.due()||now>=shown.expires()
   ||!allowed(context,shown.kind()!=Kind.DAILY)
   ||!shown.equals(ReminderPlanner.forKind(state,DailyReminderClock.at(shown.due(),state.zone()),now,shown.kind())))return false;
  ReminderCreative.Copy copy=ReminderCreative.choose(state,shown);
  return copy.title().equals(prefs.getString("shownTitle",null))&&copy.body().equals(prefs.getString("shownBody",null));
 }

 private static void deliver(Context context,Plan armed,SharedPreferences prefs)throws Exception{
  if(appVisible||CrossmathAdsPlugin.fullscreenInProgress())return;
  State state=read(context);
  long now=System.currentTimeMillis();
  if(state==null||!state.profile().equals(prefs.getString("armedProfile",null))||now>=armed.expires())return;
  Calendar date=DailyReminderClock.at(armed.due(),state.zone());
  if(!armed.equals(ReminderPlanner.select(state,date,now,lastDay(prefs,state.profile()),allowed(context,false),allowed(context,true))))return;
  NotificationManager manager=context.getSystemService(NotificationManager.class);
  if(manager==null)return;
  boolean league=armed.kind()!=Kind.DAILY;
  String channel=league?LEAGUE:DAILY;
  if(Build.VERSION.SDK_INT>=26)manager.createNotificationChannel(new NotificationChannel(channel,
   league?(state.english()?"League":"Лига"):(state.english()?"Daily challenge":"Задача дня"),NotificationManager.IMPORTANCE_DEFAULT));
  if(!allowed(context,league))return;
  String oldLast=prefs.getString("last",""),oldProfile=prefs.getString("lastProfile",null);
  String token=UUID.randomUUID().toString();
  Intent open=new Intent(context,MainActivity.class).setData(Uri.parse("crossmath-reminder:"+token))
   .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(ENTRY,token);
  PendingIntent tap=PendingIntent.getActivity(context,ID,open,PendingIntent.FLAG_ONE_SHOT|PendingIntent.FLAG_IMMUTABLE);
  ReminderCreative.Copy copy=ReminderCreative.choose(state,armed);
  NotificationCompat.Builder card=new NotificationCompat.Builder(context,channel)
   .setSmallIcon(R.drawable.reminder_small).setContentTitle(copy.title()).setContentText(copy.body())
   .setContentIntent(tap).setAutoCancel(true).setTimeoutAfter(armed.expires()-now);
  Bitmap icon=thumbnail(context,copy.art());
  if(icon!=null)card.setLargeIcon(icon);
  if(!writePlan(prefs.edit(),"shown",armed).putString("shownProfile",state.profile()).putString("tap",token)
   .putString("shownTitle",copy.title()).putString("shownBody",copy.body())
   .putString("last",DailyReminderClock.day(date)).putString("lastProfile",state.profile()).putString("delivery","attempt").commit())return;
  try{manager.notify(ID,card.build());}
  catch(SecurityException|IllegalArgumentException rejected){
   writePlan(prefs.edit(),"shown",null).remove("tap").putString("last",oldLast).putString("lastProfile",oldProfile).putString("delivery","failed").commit();
   return;
  }
  prefs.edit().putString("delivery","posted").commit();
 }

 private static Bitmap thumbnail(Context context,ReminderCreative.Art art){
  try{
   int resource=switch(art){
    case GRID->R.drawable.reminder_grid;
    case CALENDAR->R.drawable.reminder_calendar;
    case CLOCK->R.drawable.reminder_clock;
   };
   Drawable drawable=ContextCompat.getDrawable(context,resource);
   if(drawable==null)return null;
   int side=Math.max(1,Math.min(192,Math.round(48*context.getResources().getDisplayMetrics().density)));
   Bitmap image=Bitmap.createBitmap(side,side,Bitmap.Config.ARGB_8888);
   drawable.setBounds(0,0,side,side);drawable.draw(new Canvas(image));return image;
  }catch(RuntimeException invalid){return null;}
 }

 static Plan consume(Context context,String token){
  if(token==null||token.length()!=36)return null;
  SharedPreferences prefs=journal(context);
  if(!token.equals(prefs.getString("tap",null)))return null;
  Plan shown=readPlan(prefs,"shown");
  if(!prefs.edit().remove("tap").commit()||shown==null)return null;
  try{return currentNotification(context,read(context),prefs,shown,System.currentTimeMillis())?shown:null;}
  catch(Exception unreadable){return null;}
 }
}
