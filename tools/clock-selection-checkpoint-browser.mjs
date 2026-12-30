import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {episode,save,serve,tap,ready} from './qa/rc30-harness.mjs';

const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const host=await serve(process.env.CLOCK_WEB??'dist'),browser=await chromium.launch();
const token='[data-token="t0"]',cell='#board [data-cell="0"]';
const stamp=s=>({revision:s.revision,boardRevision:s.attempt.boardRevision,elapsed:s.attempt.elapsedPlaying,placements:s.attempt.placements,history:s.attempt.history.length,commandIds:s.attempt.commandIds.length});
const held=p=>p.evaluate(()=>window.rc30.writeHeld());
const arm=p=>p.evaluate(()=>window.rc30.configure({holdWrite:true}));
const waitHeld=p=>p.waitForFunction(()=>window.rc30.writeHeld());
const release=p=>p.evaluate(()=>window.rc30.releaseWrite());
const waitPersist=async(p,rev)=>p.waitForFunction(rev=>JSON.parse(localStorage.getItem('crossmath.save.v1')).revision>rev,rev);
try {
  for(const kind of ['one-move','unselect','cap','background','unselected-control']){
    const seed=createSave('clock-selection-'+kind,'2026-12-02T00:00:00Z','UTC','first');
    // Same actual valid board used by issue64-addendum-browser.mjs D02.
    Object.assign(seed.attempt,{puzzleId:'cm-own-01-013',trayOrder:['t0','t1','t2','t3'],placements:{3:'t3'},boardRevision:2});
    seed.meta.screen='play';seed.attempt.userPaused=false;
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,clockInstall:true,denyExternal:true,config:{commerce:true,windowTrace:true}});
    try{
      await page.locator('#pause:not([disabled])').waitFor();
      const initial=await save(page),before=stamp(initial);
      if(kind!=='unselected-control'){
        await tap(page,token);
        await page.locator(token+'.selected').waitFor();
      }
      await arm(page);
      await page.clock.fastForward(12000);
      if(kind==='unselected-control'){
        await waitHeld(page);
      }else{
        // Negative control: old runtime would already be in a held write here.
        assert.equal(await held(page),false,'Passive write started during selection');
        assert.deepEqual(stamp(await save(page)),before);
        if(kind==='one-move'){
          // ONE real tap; no harness helper retries or writer waits before dispatch.
          const target=page.locator(cell);
          assert.ok(await target.evaluate(n=>{const r=n.getBoundingClientRect();return n.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
          await target.tap();
          await waitHeld(page);
        }else if(kind==='unselect'){
          await tap(page,token);
          assert.equal(await page.locator(token+'.selected').count(),0);
          await page.clock.fastForward(3000);
          await waitHeld(page);
        }else if(kind==='cap'){
          // 12 + 30 = 42 elapsed, beyond 40 second passive cap.
          await page.clock.fastForward(30000);
          await waitHeld(page);
        }else{
          await page.evaluate(()=>window.rc30.background(false));
          await waitHeld(page); // Explicit lifecycle flush must ignore selection.
        }
      }
      assert.deepEqual(stamp(await save(page)),before,'Unacknowledged write must not publish');
      await release(page);
      await waitPersist(page,before.revision);
      const after=stamp(await save(page));
      assert(after.elapsed>=before.elapsed+10);
      if(kind==='one-move'){
        assert.equal(after.boardRevision,before.boardRevision+1);
        assert.equal(after.placements['0'],'t0');
        assert.equal(after.history,before.history+1);
        assert.equal(after.commandIds,before.commandIds+1);
        await page.reload();await ready(page);
        const restored=stamp(await save(page));
        assert.equal(restored.boardRevision,after.boardRevision);
        assert.deepEqual(restored.placements,after.placements);
        assert.equal(restored.history,after.history);
        assert.equal(restored.commandIds,after.commandIds);
        assert(restored.elapsed>=after.elapsed);
      }else{
        assert.equal(after.boardRevision,before.boardRevision);
        assert.deepEqual(after.placements,before.placements);
        assert.equal(after.commandIds,before.commandIds);
      }
      console.log(kind,'PASS',JSON.stringify({before,after}));
    }finally{await context.close();}
  }
}finally{await browser.close();await host.close();await model.close();}
