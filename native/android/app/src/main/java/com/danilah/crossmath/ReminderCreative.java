package com.danilah.crossmath;

import java.util.Calendar;

/** Text is selected from the confirmed state at delivery. */
final class ReminderCreative {
 enum Art { GRID, CALENDAR, CLOCK }
 record Copy(String title,String body,Art art) {}

 private ReminderCreative(){}

 static Copy choose(ReminderPlanner.State state,ReminderPlanner.Plan plan){
  boolean en=state.english();
  if(plan.kind()==ReminderPlanner.Kind.OPENING){
   return new Copy(en?"New League week":"Новая неделя Лиги",
    en?"Join and score your first points.":"Вступай и набирай первые очки.",Art.CALENDAR);
  }
  if(plan.kind()==ReminderPlanner.Kind.CLOSING){
   return new Copy(en?"Last evening of the League":"Последний вечер Лиги",
    en?"There’s still time to score. 🏁":"Ещё можно набрать очки. 🏁",Art.CLOCK);
  }
  ReminderPlanner.Daily daily=state.daily();
  if(plan.day().equals(state.savedDay())&&daily.move()){
   return new Copy(en?"Continue today’s puzzle":"Продолжить задачу дня",
    en?"Your moves are saved.":"Твои ходы сохранены.",Art.GRID);
  }
  Calendar previous=DailyReminderClock.at(plan.due(),state.zone());
  previous.add(Calendar.DAY_OF_YEAR,-1);
  if(DailyReminderClock.day(previous).equals(daily.streakLast())){
   return new Copy(en?"Keep your streak going":"Продолжи серию",en?"Solve today’s puzzle.":"Реши сегодняшнее поле.",Art.GRID);
  }
  return new Copy(en?"Today’s puzzle":"Задача дня",en?"Give today’s grid a try.":"Попробуй сегодняшнее поле.",Art.GRID);
 }
}
