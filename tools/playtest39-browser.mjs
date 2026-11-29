import {chromium} from '@playwright/test';import {createServer} from 'vite';import {mkdir,writeFile} from 'node:fs/promises';import assert from 'node:assert/strict';
import {serve,episode,save} from './qa/rc30-harness.mjs';
const out='.test-output/playtest39';await mkdir(out,{recursive:true});
const modules=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});const {createSave}=await modules.ssrLoadModule('/src/app/model.ts');
const browser=await chromium.launch(),host=await serve(),rows=[];
async function open(page){await page.locator('#pause').tap();await page.locator('#settings-options summary').tap();await page.locator('#privacy-open').tap();await page.locator('#privacy-dialog[open]').waitFor();}
try{
 for(const [width,height] of [[320,480],[360,640],[390,844],[412,915]])for(const language of ['ru','en']){
  const seed=createSave('privacy39-'+width+language,'2026-11-29T12:00:00Z','UTC','attempt');seed.settings.language=language;
  const {page,context}=await episode(browser,host.url,seed,{width,height,config:{privacy:{},offline:true},realPerformance:true});const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await open(page);assert.equal(await page.locator('#privacy-save').isDisabled(),true);assert.equal(await page.locator('[id^=privacy-age-][aria-pressed=true]').count(),0);assert.equal(await page.locator('[id^=privacy-consent-][aria-pressed=true]').count(),0);
  const before=await save(page);await page.locator('#privacy-age-adult').tap();assert.equal(await page.locator('#privacy-save').isDisabled(),true);await page.locator('#privacy-consent-no').tap();
  await page.evaluate(()=>window.rc30.configure({privacyFail:true}));await page.locator('#privacy-save').tap();await page.waitForTimeout(120);assert.deepEqual(await page.evaluate(()=>window.rc30.config().privacy),{});
  await page.evaluate(()=>window.rc30.configure({privacyFail:false}));await page.locator('#privacy-save').tap();await page.waitForFunction(()=>window.rc30.config().privacy.consent===false);await page.waitForTimeout(100);
  assert.deepEqual(await page.evaluate(()=>window.rc30.config().privacy),{ageRestricted:false,consent:false});
  const after=await save(page);assert.deepEqual(after.profile,before.profile);assert.deepEqual(after.settings,before.settings);assert.deepEqual(after.ads,before.ads);
  const dims=await page.locator('#privacy-dialog button').evaluateAll(nodes=>nodes.map(n=>({id:n.id,height:n.getBoundingClientRect().height,width:n.getBoundingClientRect().width})));assert.ok(dims.every(d=>d.height>=48&&d.width>0));
  await page.evaluate(()=>window.rc30.back());await page.waitForFunction(()=>!document.getElementById('privacy-dialog').open);assert.equal(await page.locator('#pause-dialog').evaluate(n=>n.open),true);await page.locator('#privacy-open').tap();await page.locator('#privacy-dialog[open]').waitFor();await page.locator('#privacy-close').scrollIntoViewIfNeeded();await page.screenshot({path:out+`/privacy-${width}-${language}.png`});await page.locator('#privacy-close').tap();assert.equal(await page.locator('#pause-dialog').evaluate(n=>n.open),true);
  await page.reload();await page.locator('#privacy-open').waitFor({state:'attached'});await page.waitForTimeout(100);assert.deepEqual(await page.evaluate(()=>window.rc30.config().privacy),{ageRestricted:false,consent:false});assert.deepEqual(errors,[]);
  rows.push({case:'actual choice UI, failed write, decline, reload, unchanged game economy',width,height,language,dims,scope:'Scripted native transport, not SDK paint or device proof'});await context.close();
 }
 for(const ageRestricted of [false,true])for(const consent of [false,true]){
  const seed=createSave('privacy-combo','2026-11-29T12:00:00Z','UTC','attempt');const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,config:{privacy:{ageRestricted,consent}}});
  if(!ageRestricted&&!consent){await page.locator('#pause').tap();await page.locator('#settings-options summary').tap();await page.locator('#language').selectOption('en');await page.waitForFunction(()=>document.getElementById('privacy-open').textContent==='Ads and data');await page.locator('#language').selectOption('ru');await page.waitForFunction(()=>document.getElementById('privacy-open').textContent==='Реклама и данные');await page.locator('#privacy-open').tap();}else await open(page);assert.equal(await page.locator(ageRestricted?'#privacy-age-child':'#privacy-age-adult').getAttribute('aria-pressed'),'true');assert.equal(await page.locator(consent?'#privacy-consent-yes':'#privacy-consent-no').getAttribute('aria-pressed'),'true');
  rows.push({case:'saved explicit combination',ageRestricted,consent});await context.close();
 }
 await writeFile(out+'/report.json',JSON.stringify({status:'PASS',cases:rows,nativeSdk:'NOT RUN: scripted transport only'},null,2));console.log('PT39 privacy PASS · '+rows.length+' states; SDK runtime remains separate');
}finally{await browser.close();host.close();await modules.close();}
