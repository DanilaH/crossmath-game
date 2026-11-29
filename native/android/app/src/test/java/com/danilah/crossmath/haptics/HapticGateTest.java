package com.danilah.crossmath.haptics;
import org.junit.Test;
import static org.junit.Assert.*;
public class HapticGateTest {
 @Test public void softBlockKeepsUiChannel(){
  HapticGate g=new HapticGate();g.resume(100);assertTrue(g.configure(1,100,200,100,true,true));
  assertTrue(g.allows(true));assertTrue(g.allows(false));assertTrue(g.configure(2,101,201,101,true,false));
  assertTrue(g.allows(true));assertFalse(g.allows(false));g.pause();assertFalse(g.allows(true));
 }
 @Test public void epochsAndResume(){
  HapticGate g=new HapticGate();assertFalse(g.configure(1,100,200,100,true,true));g.resume(100);
  assertTrue(g.configure(1,100,200,100,true,true));assertFalse(g.configure(1,100,200,100,true,true));
  assertTrue(g.pulse(1,100,200,100,100,true,0,false));g.pause();assertFalse(g.pulse(1,100,200,100,150,true,2,false));
  g.resume(150);assertFalse(g.configure(2,149,200,150,true,true));assertTrue(g.configure(3,150,200,150,true,false));
  assertFalse(g.pulse(3,150,200,150,200,false,2,false));assertFalse(g.pulse(1,150,200,150,200,true,2,false));assertTrue(g.pulse(3,150,200,150,200,true,2,false));
 }
 @Test public void deadlinesAndPriority(){
  HapticGate g=new HapticGate();g.resume(100);assertTrue(g.configure(2,100,200,100,true,true));
  assertFalse(g.pulse(2,100,130,150,100,true,0,false));assertFalse(g.pulse(2,200,250,150,100,true,0,false));
  assertTrue(g.pulse(2,150,200,150,100,true,0,false));assertFalse(g.pulse(2,150,200,150,110,true,0,false));assertTrue(g.pulse(2,150,200,150,110,false,2,false));
  assertTrue(g.pulse(2,150,200,150,150,false,2,true));assertFalse(g.pulse(2,150,200,150,499,false,2,true));assertTrue(g.pulse(2,150,200,150,500,false,2,true));
 }
}
