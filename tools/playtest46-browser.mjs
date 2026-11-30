import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {serve,episode,tap,save} from './qa/rc30-harness.mjs';

const out='.test-output/playtest46';
await mkdir(out,{recursive:true});
const vite=await createServer({mode:'release-candidate',server:{middlewareMode:true,hmr:false}});
const {createSave}=await vite.ssrLoadModule('/src/app/model.ts');
const {campaignSequence}=await vite.ssrLoadModule('/src/content/catalog.ts');
const now='2026-08-31T12:00:00Z';
const host=await serve(),browser=await chromium.launch();
const cases=[];
try{
  for(const [width,height] of [[320,480],[360,640],[390,844],[412,915]])for(const language of ['ru','en'])for(const theme of ['light','dark']){
    const seed=createSave('pt46',now,'UTC','pt46');
    seed.meta.screen='calendar';
    seed.settings.language=language;seed.settings.theme=theme;
    seed.profile.solvedIds=campaignSequence(seed.contentVersion).slice(0,5);
    const {page,context}=await episode(browser,host.url,seed,{width,height,protocol:4,now});
    const measured=await page.evaluate(()=>{
      const hub=document.getElementById('hub'),rect=hub.getBoundingClientRect();
      const dates=[...document.querySelector('.month-grid').children].slice(7);
      const r=document.querySelector('#daily-play').getBoundingClientRect();
      return {days:dates.length,rows:new Set(dates.map(e=>e.getBoundingClientRect().top)).size,
        documentScroll:document.documentElement.scrollHeight-innerHeight,scroll:hub.scrollHeight-hub.clientHeight,
        playInView:r.top>=rect.top&&r.bottom<=rect.bottom+1,
        arrows:['calendar-prev-month','calendar-next-month'].map(id=>document.getElementById(id).getBoundingClientRect().width)};
    });
    assert.equal(measured.days,42);assert.equal(measured.rows,6);
    assert.ok(measured.documentScroll<=1);
    assert.equal(measured.playInView,true);
    if(width>=360)assert.ok(measured.scroll<=1,JSON.stringify({width,height,language,theme,measured}));
    assert.deepEqual(measured.arrows,[44,44]);
    assert.equal(await page.locator('#month-day-2026-08-01').isEnabled(),true);
    assert.equal(await page.locator('#calendar-prev-month').isDisabled(),true);
    const key=`${width}x${height}-${language}-${theme}`;
    await page.screenshot({path:`${out}/${key}.png`});
    if(width===390){
      await tap(page,'#month-day-2026-08-01');
      assert.equal((await save(page)).meta.calendarSelectedDay,'2026-08-01');
      await tap(page,'#daily-play');
      const entered=await save(page);
      assert.equal(entered.attempt.dayKey,'2026-08-01');
      assert.equal(entered.meta.assignments['2026-08-01'].puzzleId,entered.attempt.puzzleId);
    }
    cases.push({key,measured});
    await context.close();
  }
  await writeFile(`${out}/report.json`,JSON.stringify(cases,null,2));
  console.log('PT46: six fixed weeks, raw date touch, past assignment, pinned play, RU/EN and light/dark PASS');
}finally{await browser.close();await host.close();await vite.close();}
