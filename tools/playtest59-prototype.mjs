import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {chromium} from '@playwright/test';
import {episode,serve} from './qa/rc30-harness.mjs';

const out=process.argv[2]??'.test-output/playtest59/Daily-UX.html';
const {fixtures}=JSON.parse(await readFile('.test-output/meta18/fixtures.json','utf8'));
const built=await serve(process.env.P59_WEB);
const browser=await chromium.launch();
const snapshots={};
try {
  for(const language of ['ru','en']){
    for(const [view,base,screen] of [
      ['calendar','after-15','calendar'],['profile','after-15','profile'],
      ['play','before-8','play'],['result','trophy-result','play'],
    ]){
      const seed=structuredClone(fixtures[base]);
      Object.assign(seed.settings,{language,theme:'light',sound:false,vibration:false});
      seed.meta.screen=screen;
      const {page,context}=await episode(browser,built.url,seed,{width:390,height:844,protocol:4,config:{commerce:true}});
      try {
        snapshots[language+':'+view]=await page.evaluate(()=>{
          const shell=document.querySelector('#shell').cloneNode(true);
          shell.querySelector('#game-root')?.replaceChildren();
          return {classes:document.body.className,screen:document.body.dataset.screen,shell:shell.outerHTML,
            settings:document.querySelector('#pause-dialog').outerHTML,card:document.querySelector('#card-dialog').outerHTML};
        });
      } finally {await context.close();}
    }
  }
  const index=await readFile(resolve(process.env.P59_WEB??'dist','index.html'),'utf8');
  const sheet=index.match(/href="([^"]+\.css)"/)?.[1];
  assert.ok(sheet,'Built game CSS');
  const root=resolve(process.env.P59_WEB??'dist'), path=resolve(root,sheet.replace(/^\//,''));
  let css=await readFile(path,'utf8');
  const mediaType={woff2:'font/woff2',webp:'image/webp',svg:'image/svg+xml',png:'image/png'};
  for(const ref of new Set([...css.matchAll(/url\(["']?([^)"']+)["']?\)/g)].map(match=>match[1]))){
    if(ref.startsWith('data:'))continue;
    const name=ref.split('/').at(-1),ext=name.split('.').at(-1);
    if(!mediaType[ext])continue;
    const asset=await readFile(ref.startsWith('/')?resolve(root,ref.slice(1)):resolve(dirname(path),ref)).catch(()=>null);
    if(asset)css=css.replaceAll(ref,'data:'+mediaType[ext]+';base64,'+asset.toString('base64'));
  }
  for(const state of Object.values(snapshots))for(const key of ['shell','settings','card']){
    const html=state[key];
    for(const ref of new Set([...html.matchAll(/\bsrc="((?:\/|\.\/)[^"?#]+)"/g)].map(match=>match[1]))){
      const ext=ref.split('.').at(-1);
      if(!mediaType[ext])continue;
      const asset=await readFile(resolve(root,ref.replace(/^\//,''))).catch(()=>null);
      if(asset)state[key]=state[key].replaceAll(`src="${ref}"`,`src="data:${mediaType[ext]};base64,${asset.toString('base64')}"`);
    }
  }
  // The standalone file contains fixtures and styles only. No game runtime or live bridges.
  const template=await readFile('docs/acceptance/playtest59/daily-prototype.html','utf8');
  await mkdir(dirname(out),{recursive:true});
  await writeFile(out,template.replace('/* GAME_STYLES */',()=>css).replace('/* GAME_FIXTURES */',()=>JSON.stringify(snapshots).replaceAll('<','\\u003c')));
} finally {await browser.close();built.close();}
