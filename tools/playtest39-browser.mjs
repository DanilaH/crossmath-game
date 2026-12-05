// The current release gate replaces the retired #39 advertising setup flow.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {serve,episode,tap,save} from './qa/rc30-harness.mjs';

const out='.test-output/playtest39';
await mkdir(out,{recursive:true});
const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const host=await serve(),browser=await chromium.launch(),rows=[];
try{
  for(const {language,width,height,offline,legacyAdsNotice} of [
    {language:'ru',width:390,height:844,offline:false,legacyAdsNotice:false},
    {language:'en',width:320,height:480,offline:false,legacyAdsNotice:true},
    {language:'ru',width:390,height:844,offline:true,legacyAdsNotice:true},
  ]){
    const seed=createSave('pt56-'+language,'2026-12-01T12:00:00Z','UTC','attempt');
    seed.settings.language=language;
    const {page,context}=await episode(browser,host.url,seed,{width,height,banner:true,protocol:4,
      config:{commerce:true,offline,legacyAdsNotice}});
    try{
      const retired='#privacy-open,#privacy-dialog,.ads-setup-notice,[data-ad-privacy],#resources-privacy';
      assert.equal(await page.locator(retired).count(),0);
      assert.equal(await page.evaluate(()=>localStorage.getItem('crossmath.ads-setup-dismissed')),null);
      if(!offline){
        await page.waitForFunction(()=>window.rc30.journal().calls.some(call=>call.format==='banner'&&call.visible));
      }
      await tap(page,'#help');
      assert.equal(await page.locator('#ad-hint').isEnabled(),!offline);
      assert.equal(await page.locator(retired).count(),0);
      await tap(page,'#close-help');
      await tap(page,'#wallet');
      assert.equal(await page.locator('#store-hint').isEnabled(),!offline);
      assert.equal(await page.locator(retired).count(),0);
      await tap(page,'#resources-close');
      assert.deepEqual((await save(page)).profile,seed.profile);
      rows.push({language,width,height,offline,legacyAdsNotice});
    }finally{await context.close();}
  }
  await writeFile(out+'/report.json',JSON.stringify({status:'PASS',scope:'Packaged UI with scripted bridge',cases:rows},null,2)+'\n');
  console.log('PT56 automatic advertising UI PASS · first banner intent, Help/Resources readiness, offline, retired marker');
}finally{await browser.close();host.close();await model.close();}
