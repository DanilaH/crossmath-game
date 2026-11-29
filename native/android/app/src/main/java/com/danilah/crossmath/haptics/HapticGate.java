package com.danilah.crossmath.haptics;
/** Main-thread gate, independent from Android and tested with both wall/monotonic clocks. */
public final class HapticGate {
 private long epoch=-1,resumeAt=Long.MAX_VALUE,last=Long.MIN_VALUE/2,lastCoin=Long.MIN_VALUE/2;
 private int priority;private boolean foreground,ui,gameplay;
 public void resume(long wall){foreground=true;resumeAt=wall;ui=false;gameplay=false;}
 public void pause(){foreground=false;ui=false;gameplay=false;}
 private boolean fresh(long issued,long deadline,long wall){return foreground&&issued>=resumeAt&&issued<=wall+25&&deadline>=wall&&deadline>=issued&&deadline-issued<=250;}
 public boolean configure(long next,long issued,long deadline,long wall,boolean ui,boolean gameplay){
  if(next<=epoch||!fresh(issued,deadline,wall))return false;
  epoch=next;this.ui=ui;this.gameplay=gameplay;return true;
 }
 public boolean allows(boolean isUi){return foreground&&(isUi?ui:gameplay);}
 public boolean pulse(long requested,long issued,long deadline,long wall,long monotonic,boolean isUi,int nextPriority,boolean coin){
  if(requested!=epoch||!fresh(issued,deadline,wall)||!(isUi?ui:gameplay)||nextPriority<0||nextPriority>2)return false;
  if(coin&&monotonic-lastCoin<350||monotonic-last<35&&nextPriority<=priority)return false;
  last=monotonic;priority=nextPriority;if(coin)lastCoin=monotonic;return true;
 }
}
