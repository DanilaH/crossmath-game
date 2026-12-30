import {expect,it,vi} from 'vitest';
vi.mock('../src/ui/navigationFocus',()=>({navigationFocus:vi.fn()}));
import {GameUi} from '../src/ui/gameUi';
import {ResourceSheet} from '../src/ui/resourceSheet';

// Exercise the actual entry methods without constructing gameplay DOM or a fake SDK.
it('Android Back consumes pending ad preparation before any modal closes',()=>{
 const cancelPreparingReward=vi.fn(()=>true),skipOpening=vi.fn(()=>false),close=vi.fn(()=>true);
 const ui=Object.assign(Object.create(GameUi.prototype),{ads:{cancelPreparingReward},resultPresentation:{skipOpening},resources:{close}});
 expect(ui.onBack()).toBe(true);
 expect(cancelPreparingReward).toHaveBeenCalledOnce();
 expect(skipOpening).not.toHaveBeenCalled();expect(close).not.toHaveBeenCalled();
});
it('resource close and dialog cancel share a guarded entry that does not dismiss the input owner early',()=>{
 const cancelPreparingReward=vi.fn(()=>true),close=vi.fn(),block=vi.fn(),unstable=vi.fn();
 const sheet=Object.assign(Object.create(ResourceSheet.prototype),{dialog:{open:true,close},ads:{cancelPreparingReward},block,unstable});
 expect(sheet.close()).toBe(true);expect(cancelPreparingReward).toHaveBeenCalledOnce();
 expect(close).not.toHaveBeenCalled();expect(block).not.toHaveBeenCalled();expect(unstable).not.toHaveBeenCalled();
 cancelPreparingReward.mockReturnValue(false);
 expect(sheet.close()).toBe(true);
 expect(close).toHaveBeenCalledOnce();expect(block).toHaveBeenCalledWith(false);
});
