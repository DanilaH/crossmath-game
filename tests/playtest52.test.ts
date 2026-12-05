import {describe,expect,it} from 'vitest';
import {ForegroundTransition} from '../src/platform/foregroundTransition';

describe('P4 Next after fullscreen',()=>{
  it.each(['sdk-first','foreground-first'])('consumes the exact result once when %s',order=>{
    const gate=new ForegroundTransition<string,string>();
    const ticket=gate.request('attempt:result','next');
    const advanced:string[]=[];
    const navigate=(target:string)=>{
      advanced.push(target);
      expect(gate.tryRun('attempt:result',true,navigate)).toBe(false);
    };
    if(order==='sdk-first')gate.complete(ticket);
    expect(gate.tryRun('attempt:result',order==='foreground-first',navigate)).toBe(false);
    gate.complete(ticket);
    expect(gate.tryRun('attempt:result',false,navigate)).toBe(false);
    expect(gate.tryRun('attempt:result',true,navigate)).toBe(true);
    gate.complete(ticket);
    expect(gate.tryRun('attempt:result',true,navigate)).toBe(false);
    expect(advanced).toEqual(['next']);
  });

  it('rejects a restarted attempt and a late SDK callback from a replaced ticket',()=>{
    const gate=new ForegroundTransition<string,number>();
    const old=gate.request('attempt-a:result-a',1);
    const current=gate.request('attempt-b:result-b',2);
    const called:number[]=[];
    const run=(n:number)=>called.push(n);
    gate.complete(old);
    expect(gate.tryRun('attempt-b:result-b',true,run)).toBe(false);
    gate.complete(current);
    expect(gate.tryRun('attempt-c:result-c',true,run)).toBe(false);
    expect(gate.tryRun('attempt-b:result-b',true,run)).toBe(false);
    expect(called).toEqual([]);
  });
});
