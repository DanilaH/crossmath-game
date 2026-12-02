import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const output='.test-output/star-race-ux';
await mkdir(output+'/evidence',{recursive:true});
const browser=await chromium.launch({headless:true});
const report=[];
try{
 for(const [width,height] of [[320,480],[360,640],[390,844]]){
  const page=await browser.newPage({viewport:{width,height},hasTouch:true,isMobile:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4178/star-race-ux.html');await page.waitForSelector('#hub button:has-text("Подробнее")');
  await page.getByRole('button',{name:'Подробнее',exact:true}).click();
  await page.getByRole('button',{name:'Начать гонку',exact:true}).click();
  await page.waitForSelector('#board [data-cell]');
  // Real input: place 3 at the right intersection in the known field 13, then undo.
  await page.locator('#tray [data-token="t1"]').tap();
  await page.locator('#board [data-cell="4"]').tap();
  await page.waitForFunction(()=>document.querySelector('#board [data-cell="4"] .tile')?.textContent?.trim()==='3');
  await page.locator('#undo').tap();
  await page.waitForFunction(()=>!document.querySelector('#board [data-cell="4"] .tile')?.textContent?.trim());
  const size=async()=>{await page.waitForTimeout(120);return page.locator('#board').evaluate(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height,hit:getComputedStyle(e).getPropertyValue('--hit')}})};
  const lab=async(label)=>{await page.locator('#pause').click();await page.getByRole('button',{name:label,exact:false}).click();};
  const a=await size();await page.screenshot({path:output+'/evidence/'+width+'-A.png'});
  await lab('Компоновка B');const b=await size();await page.screenshot({path:output+'/evidence/'+width+'-B.png'});
  await lab('Контроль без индикатора');const baseline=await size();
  await lab('Плотное / обычное поле');const denseBase=await size();
  await lab('Компоновка A');const denseA=await size();
  await lab('Компоновка B');const denseB=await size();
  await lab('Все мета-награды');await lab('Финал гонки');
  await page.waitForSelector('#result:not([hidden])');
  const next=page.locator('#next');const bounds=await next.boundingBox();assert(bounds&&bounds.y>=0&&bounds.y+bounds.height<=height-50,'Next must fit the simulated usable viewport');
  assert.equal(await next.evaluate(e=>document.elementFromPoint(e.getBoundingClientRect().x+e.getBoundingClientRect().width/2,e.getBoundingClientRect().y+e.getBoundingClientRect().height/2)?.closest('button')===e),true);
  await page.screenshot({path:output+'/evidence/'+width+'-collision.png'});
  await next.click();await page.waitForSelector('#result[hidden]',{state:'attached'});
  await lab('Соперник финишировал');assert.equal(await page.locator('#result').isHidden(),true);
  await page.locator('#home').click();await page.getByRole('button',{name:'Продолжить поле',exact:true}).click();
  assert.equal(await page.locator('#board').isVisible(),true);
  assert.deepEqual(errors,[]);
  report.push({width,height,baseline,a,b,denseBase,denseA,denseB,next:bounds,layoutTradeoff:{A:denseA.height-denseBase.height,B:denseB.height-denseBase.height},note:'fixture values, not real ads, device or human feel'});
  await page.close();
 }
 await writeFile(output+'/report.json',JSON.stringify({status:'PASS',geometry:report},null,2));
}finally{await browser.close();}
