import {it,expect,vi,afterEach} from 'vitest';
const native=vi.hoisted(()=>({enabled:false,configure:vi.fn(async(_value:Record<string,unknown>)=>({accepted:true})),pulse:vi.fn(async(_value:Record<string,unknown>)=>({accepted:true}))}));
vi.mock('@capacitor/core',()=>({Capacitor:{isNativePlatform:()=>native.enabled},registerPlugin:()=>native}));
import {Haptics} from '../src/app/haptics';
import {Feedback} from '../src/ui/feedback';
afterEach(()=>{vi.unstubAllGlobals();vi.clearAllMocks();native.enabled=false;});
it('uses only native transport, strictly newer configure epochs, equal pulse epochs and short deadlines',async()=>{
 const vibrate=vi.fn();vi.stubGlobal('navigator',{vibrate});native.enabled=true;const h=new Haptics();
 h.setEligibility(true,true);await Promise.resolve();await Promise.resolve();h.pulse(7,'ui',0);
 expect(native.configure).toHaveBeenCalledTimes(1);expect(native.pulse).toHaveBeenCalledTimes(1);expect(vibrate).not.toHaveBeenCalled();
 const config=native.configure.mock.calls[0]![0] as unknown as {epoch:number};const pulse=native.pulse.mock.calls[0]![0] as unknown as {epoch:number;deadline:number;issuedAt:number};
 expect(pulse.epoch).toBe(config.epoch);expect(pulse.deadline-pulse.issuedAt).toBeLessThanOrEqual(120);
 h.setEligibility(false,false);h.pulse(15,'gameplay',2);expect(native.pulse).toHaveBeenCalledTimes(1);
 const next=native.configure.mock.calls[1]![0] as unknown as {epoch:number};expect(next.epoch).toBeGreaterThan(config.epoch);h.dispose();
});
it('drops repeated generic pulses and permits an immediate semantic replacement without a queue',()=>{
 let now=100;vi.spyOn(performance,'now').mockImplementation(()=>now);const vibrate=vi.fn();vi.stubGlobal('navigator',{vibrate});const h=new Haptics();h.setEligibility(true,true);vibrate.mockClear();
 h.pulse(7,'ui',0);now=110;h.pulse(7,'ui',0);expect(vibrate).toHaveBeenCalledTimes(1);h.pulse(8,'gameplay',2);expect(vibrate).toHaveBeenCalledTimes(2);
 now=150;h.pulse(7,'gameplay',2,true);now=499;h.pulse(7,'gameplay',2,true);expect(vibrate).toHaveBeenCalledTimes(3);now=500;h.pulse(7,'gameplay',2,true);expect(vibrate).toHaveBeenCalledTimes(4);h.dispose();vi.restoreAllMocks();
});
it('preserves an allowed UI pulse across a soft gameplay block, then cancels on hard block or explicit skip',()=>{
 const vibrate=vi.fn();vi.stubGlobal('navigator',{vibrate});const h=new Haptics();h.setEligibility(true,true);h.pulse(7,'ui');
 expect(vibrate.mock.calls.map(c=>c[0])).toEqual([7]);h.setEligibility(true,false);expect(vibrate.mock.calls.map(c=>c[0])).toEqual([7]);
 h.setEligibility(false,false);expect(vibrate).toHaveBeenLastCalledWith(0);h.setEligibility(true,true);h.cancel();expect(vibrate).toHaveBeenLastCalledWith(0);h.dispose();
});
it('lets the rank celebration replace a just-started XP pulse in the same result frame',()=>{
 native.enabled=true;const feedback=new Feedback(()=>({theme:'light',language:'ru',sound:false,vibration:true,reducedMotion:false,timerVisible:false}));
 feedback.resultCue('xp-fill',50);feedback.resultCue('rank-up',50);
 expect(native.pulse.mock.calls.map(c=>c[0].pattern)).toEqual([[10],[12,29,12,29,16]]);feedback.dispose();
});
