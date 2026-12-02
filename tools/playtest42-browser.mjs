import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from '@playwright/test';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {serve,episode,tap,save} from './qa/rc30-harness.mjs';
const out='.test-output/playtest42';await mkdir(out,{recursive:true});
const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const seed=createSave('qa42-browser-profile','2026-11-30T12:00:00Z','UTC','qa42-browser-attempt');
const host=await serve(),browser=await chromium.launch(),rows=[],errors=[];
// The default APK web is tested without an injected sink. Collecting is possible only in
// this separate source harness: no environment switch, debug menu or collector in dist.
const harness=await createServer({mode:'release-candidate',server:{host:'127.0.0.1',port:0,watch:null},plugins:[{name:'qa42-test-only-sink',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/main.ts'))return;
 assert.ok(code.includes('new GameSession(state,repository,()=>crypto.randomUUID())'));
 return code.replace("import {product} from './product/releaseProfile';", "import {product} from './product/releaseProfile';\nimport {Measurements} from './analytics/events';\nwindow.qa42Events=[];\nconst qa42Measurements=new Measurements({send:event=>{window.qa42Events.push(event);}},'test');")
 .replace('if(import.meta.env.DEV)','if(false)')
 .replace('new GameSession(state,repository,()=>crypto.randomUUID())','new GameSession(state,repository,()=>crypto.randomUUID(),undefined,qa42Measurements)');
}}]});
try{
 const stamp=JSON.parse(await readFile('dist/native-build.json','utf8'));assert.equal(stamp.releaseCandidate,true);assert.equal(stamp.contentLab,false);
 const ep=await episode(browser,host.url,seed,{width:390,height:844,protocol:4,realPerformance:true}),p=ep.page,network=[];p.on('pageerror',e=>errors.push(e.message));p.on('request',r=>{if(!r.url().startsWith(host.url)&&!r.url().startsWith('data:'))network.push(r.url());});
 await tap(p,'[data-token="t0"]');await tap(p,'[data-cell="2"]');await p.locator('#result:visible').waitFor();await p.reload();await p.locator('html[data-state=ready]').waitFor();assert.equal((await save(p)).result.first,true);assert.deepEqual(network,[]);assert.equal(await p.evaluate(()=>Object.hasOwn(window,'qa42Events')),false);rows.push({case:'exact packaged RC/default disabled, first move/win/reload; no test collector/global or external web request',status:'PASS'});await ep.context.close();
 await harness.listen();const address=harness.httpServer.address(),url=`http://127.0.0.1:${address.port}/`;
 const e=await episode(browser,url,seed,{width:390,height:844,protocol:4,realPerformance:true}),page=e.page;page.on('pageerror',err=>errors.push(err.message));
 const events=()=>page.evaluate(()=>window.qa42Events),wait=async(name,count=1)=>page.waitForFunction(({name,count})=>window.qa42Events.filter(e=>e.name===name).length>=count,{name,count});
 await wait('first_playable_open');assert.equal((await events()).filter(e=>e.name==='puzzle_started_by_player').length,0);
 await tap(page,'[data-token="t0"]');await tap(page,'[data-cell="2"]');await wait('puzzle_completed');const receipt=(await save(page)).result;
 let list=await events();assert.equal(list.filter(e=>e.name==='puzzle_completed').length,1);assert.equal(list.filter(e=>e.name==='puzzle_first_action').length,1);assert.ok(list.find(e=>e.name==='puzzle_first_action').params.latencyMs>0);assert.deepEqual(list.find(e=>e.name==='puzzle_completed').params,{first:true,activeSeconds:receipt.elapsedPlaying,assisted:false,coins:receipt.coins,xp:receipt.xp});rows.push({case:'source harness actual UI: first paint/preissued FTUE/first accepted move/committed win',events:list,status:'PASS'});
 await tap(page,'#next');await page.locator('#result').waitFor({state:'hidden'});await wait('result_action');
 await page.evaluate(()=>window.rc30.background(false));await page.waitForTimeout(60);await page.evaluate(()=>window.rc30.background(true));await page.waitForTimeout(60);assert.equal((await events()).filter(e=>e.name==='puzzle_left').length,0);
 await tap(page,'#home');await wait('puzzle_left');await tap(page,'#continue-game');await wait('puzzle_resumed_by_player');
 await tap(page,'#pause');await tap(page,'#restart');await tap(page,'#restart-yes');await wait('puzzle_restarted');
 await tap(page,'#help');await tap(page,'#help-dialog [data-help-kind="reveal"]:enabled');await wait('help_requested');await wait('help_outcome');
 assert.ok((await events()).some(e=>e.name==='help_outcome'&&e.params.outcome==='applied'&&e.params.coinsDebited===60));rows.push({case:'source harness actual Next/auto-background/explicit Home/resume/restart/direct reveal; no background abandonment',status:'PASS',events:await events()});
 await tap(page,'#help');await tap(page,'#ad-hint');await page.waitForFunction(()=>!!window.rc30.live);await wait('ad_admitted');assert.equal((await events()).filter(e=>e.name==='ad_shown').length,0);assert.equal((await events()).filter(e=>e.name==='ad_impression').length,0);
 await page.evaluate(()=>{const operation=window.rc30.live.options.presentationId;for(const phase of ['shown','impression','reward_callback'])window.rc30.nativeEvent('adDiagnostic',{format:'rewarded',phase,operation,outcome:phase==='reward_callback'?'earned':'none'});window.rc30.finish('earned');});
 await wait('ad_reward_settled');await wait('ad_terminal');assert.equal((await events()).filter(e=>e.name==='ad_return_to_input').length,0,'Help modal still blocks input');await tap(page,'#close-help');await wait('ad_return_to_input');
 list=await events();for(const name of ['ad_shown','ad_impression','ad_reward_settled','ad_return_to_input'])assert.equal(list.filter(e=>e.name===name).length,1,name);
 assert.deepEqual(list.find(e=>e.name==='ad_reward_settled').params,{kind:'hint',target:'profile',coins:0,credits:1,lives:0});
 assert.ok(list.every(e=>e.channel==='test'&&/^[a-f0-9]{64}$/.test(e.eventId)));assert.equal(JSON.stringify(list).includes('qa42-browser-profile'),false);assert.equal(JSON.stringify(list).includes('qa42-browser-attempt'),false);
 const completionKey=list.find(e=>e.name==='puzzle_completed').eventId;await page.reload();await page.locator('html[data-state=ready]').waitFor();await page.waitForTimeout(100);assert.equal((await events()).some(e=>e.name==='puzzle_completed'&&e.eventId===completionKey),false);
 rows.push({case:'source harness actual native adapter: admission/callbacks/settlement/modal/input and cold reload; scripted SDK evidence only',status:'PASS',events:list});await e.context.close();
 const dailyFixture=JSON.parse(await readFile('docs/acceptance/playtest41/baseline-inputs.json','utf8')).cases.find(q=>q.name==='monthly-trophy'),daily=await episode(browser,url,dailyFixture.seed,{width:390,height:844,protocol:4,now:dailyFixture.now,realPerformance:true});daily.page.on('pageerror',err=>errors.push(err.message));
 await tap(daily.page,'#home');await daily.page.waitForFunction(()=>window.qa42Events.some(e=>e.name==='daily_offered'&&e.params.surface==='home'));await tap(daily.page,'#daily-primary');await daily.page.waitForFunction(()=>window.qa42Events.some(e=>e.name==='daily_offered'&&e.params.surface==='calendar'));await tap(daily.page,'#daily-play');await tap(daily.page,`[data-token="${dailyFixture.last.tokenId}"]`);await tap(daily.page,`[data-cell="${dailyFixture.last.cellId}"]`);await daily.page.waitForFunction(()=>window.qa42Events.some(e=>e.name==='daily_completed'));const dailyEvents=await daily.page.evaluate(()=>window.qa42Events);assert.equal(dailyEvents.filter(e=>e.name==='daily_completed').length,1);assert.equal(dailyEvents.filter(e=>e.name==='daily_started').length,1);rows.push({case:'source harness actual unlocked Home/Calendar offer, conscious Daily resume and confirmed completion; synthetic valid precondition',status:'PASS',events:dailyEvents});await daily.context.close();
 assert.deepEqual(errors,[]);assert.equal(rows.length,5);await writeFile(out+'/report.json',JSON.stringify({status:'PASS',version:JSON.parse(await readFile('package.json','utf8')).version,stamp,scope:'One exact packaged default-off scenario; four separately instrumented actual-source UI scenarios. In-process QA sink/scripted native callbacks; NOT external analytics, vendor SDK runtime, Android or player metrics.',cases:rows},null,2));console.log('PT42 browser PASS · 5 scenarios: packaged no-op + separately instrumented UI/receipt/actual-callback classification');
}finally{await browser.close();host.close();await harness.close();await model.close();}
