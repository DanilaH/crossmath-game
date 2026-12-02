import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {ready,serve} from './qa/rc30-harness.mjs';

const fixtures='docs/experiments/wide-arithmetic';
const boards=JSON.parse(await readFile(fixtures+'/boards.json','utf8'));
const answers=JSON.parse(await readFile(fixtures+'/answers.json','utf8'));
const server=await serve();
const browser=await chromium.launch();

async function checkFit(locator, expected, inset=0){
  await locator.waitFor();
  const {text,inner,outer,left,right}=await locator.evaluate(node=>{
    const range=document.createRange(),face=node.getBoundingClientRect();
    range.selectNodeContents(node);
    const content=range.getBoundingClientRect();
    return {text:node.textContent,inner:content.width,outer:face.width,left:content.left-face.left,right:face.right-content.right};
  });
  assert.equal(text,String(expected));
  assert(inner>0&&inner<=outer&&left>=inset&&right>=inset,JSON.stringify({text,inner,outer,left,right}));
}

try {
  for(const [width,height,bank,id] of [
    [320,480,'wideExpert','cm-lab-wide-expert-1-01'],
    [360,640,'wideDaily','cm-lab-wide-daily-1-01'],
  ]){
    const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,reducedMotion:'reduce'});
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(String(error)));
    await page.goto(server.url+'content-lab.html');
    await ready(page);
    await page.locator('#lab-bank').selectOption(bank);
    const puzzle=boards.find(p=>p.puzzleId===id);
    const answer=answers[id].answer;
    const cell=answer.findIndex(v=>v>120);
    const value=answer[cell];
    const tile=page.locator('[data-cell="'+cell+'"] .tile');
    const token=page.locator('[data-token="t'+puzzle.tray.indexOf(value)+'"]');
    await token.scrollIntoViewIfNeeded();
    await page.evaluate(()=>document.fonts.ready);
    await checkFit(token,value,1);
    const from=await token.boundingBox(),to=await tile.boundingBox();
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
    await page.mouse.down();
    await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:10});
    await checkFit(page.locator('#ghost'),value);
    await page.mouse.up();
    await tile.filter({hasText:String(value)}).waitFor();
    await checkFit(tile,value,1);
    await page.reload();
    await ready(page);
    assert.equal(await page.locator('#lab-bank').inputValue(),bank);
    await checkFit(tile,value,1);
    await page.locator('#help').tap();
    await page.locator('#help-dialog[open]').waitFor();
    await page.locator('#apply-help').tap();
    await page.locator('#help-dialog:not([open])').waitFor({state:'attached'});
    assert.deepEqual(errors,[]);
    await context.close();
    console.log(bank,width+'×'+height,value,'tray, drag, placement, reload and help PASS');
  }
} finally {
  await browser.close();
  server.close();
}
