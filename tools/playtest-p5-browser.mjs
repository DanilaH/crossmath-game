import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from '@playwright/test';
import {createServer} from 'vite';
import {serve,episode,tap,save} from './qa/rc30-harness.mjs';

const out='.test-output/playtest-p5';
await mkdir(out,{recursive:true});
const model=await createServer({mode:'release-candidate',server:{middlewareMode:true,watch:null},appType:'custom'});
const {createSave}=await model.ssrLoadModule('/src/app/model.ts');
const host=await serve(process.env.P5_WEB),browser=await chromium.launch(),views=[];
const finished=page=>page.locator('#result[data-stage=settled]:visible').waitFor();
const paid=page=>page.locator('#apply-help[data-help-kind="explain"]:enabled').waitFor();
async function prices(page,amount,currency){
  for(const id of ['help-price','reveal-price']){
    const price=page.locator('#'+id);
    assert.equal(await price.isVisible(),true);
    assert.equal(await price.innerText(),String(amount));
    assert.equal(await price.locator('img.icon-'+currency).count(),1);
  }
}
const windowPaint=page=>page.evaluate(()=>window.rc30.windowPaint.at(-1));
const waitWindowPaint=async(page,previous,same,after=previous.revision)=>{
  const expected=await page.waitForFunction(({previous,same,after})=>{
  const paint=window.rc30.windowPaint.at(-1);
  if(!paint||paint.revision<=after||document.documentElement.dataset.windowRevision!==String(paint.revision))return false;
  return ((JSON.stringify({...paint,revision:0})===JSON.stringify({...previous,revision:0}))===same)&&paint;
  },{previous,same,after});
  const paint=await expected.jsonValue();await expected.dispose();
  const {height}=page.viewportSize();
  for(const [edge,y] of [['top',0],['bottom',height-1]]){
    const bytes=await page.screenshot({clip:{x:1,y,width:1,height:1},scale:'css'});
    const rgb=await page.evaluate(async data=>{
      const image=new Image();image.src=`data:image/png;base64,${data}`;await image.decode();
      const canvas=document.createElement('canvas'),context=canvas.getContext('2d');
      context.drawImage(image,0,0);return [...context.getImageData(0,0,1,1).data].slice(0,3);
    },bytes.toString('base64'));
    const commanded=paint[edge][0].slice(1).match(/../g).map(channel=>parseInt(channel,16));
    assert.ok(rgb.every((value,i)=>Math.abs(value-commanded[i])<=18),`${edge} revision ${paint.revision}: ${rgb} versus ${commanded}`);
  }
};
const dimensions=page=>page.locator('#help-dialog').evaluate(dialog=>{
  const box=dialog.getBoundingClientRect(),content=dialog.querySelector('#help-content');
  const reachable=id=>{
    const element=document.getElementById(id),r=element.getBoundingClientRect();
    return r.height>=44&&r.y>=0&&r.bottom<=innerHeight&&element.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  };
  return {width:box.width,height:box.height,view:[innerWidth,innerHeight],scroll:content.scrollHeight-content.clientHeight,
    close:reachable('close-help'),primary:reachable('apply-help'),reveal:reachable('reveal')};
});
try {
  for(const [width,height] of [[320,480],[360,640],[390,844],[412,915]]){
    for(const language of ['ru','en'])for(const theme of ['light','dark']){
      const seed=createSave('p5-'+language,'2026-12-02T00:00:00Z','UTC','first');
      Object.assign(seed.settings,{language,theme,sound:false,vibration:false});
      const {page,context}=await episode(browser,host.url,seed,{width,height,banner:true,protocol:4,config:{commerce:true}});
      try{
        await page.waitForFunction(()=>innerHeight<480||window.rc30.journal().calls.some(call=>call.format==='banner'&&call.visible));
        await page.waitForFunction(()=>window.rc30.windowPaint.length>0);
        const helpFits=await page.locator('#help > span').evaluate(label=>{
          const line=document.createRange();line.selectNodeContents(label);
          const text=line.getBoundingClientRect(),button=label.parentElement.getBoundingClientRect();
          return line.getClientRects().length===1&&text.left>=button.left-.5&&text.right<=button.right+.5;
        });
        assert.ok(helpFits,`Hint label fits on one line (${width}×${height}, ${language}, ${theme})`);
        const desk=await windowPaint(page);
        await tap(page,'#help');
        await waitWindowPaint(page,desk,false);
        assert.notDeepEqual((await windowPaint(page)).top,desk.top);
        assert.notDeepEqual((await windowPaint(page)).bottom,desk.bottom);
        await paid(page);
        await prices(page,60,'coin');
        const box=await dimensions(page);
        assert.ok(box.close&&box.primary&&box.reveal,JSON.stringify(box));
        assert.equal(box.scroll,0);
        assert.ok(box.height<=228,JSON.stringify(box));
        assert.equal((await save(page)).attempt.hintsUsed,0);
        if(width===390&&language==='ru')await page.screenshot({path:`${out}/hint-${theme}.png`});
        const dialogRevision=(await windowPaint(page)).revision;
        await tap(page,'#close-help');
        await waitWindowPaint(page,desk,true,dialogRevision);
        assert.equal((await save(page)).profile.coins,seed.profile.coins);
        await tap(page,'#help');
        await paid(page);
        await page.locator('#apply-help').evaluate(button=>{button.click();button.click();});
        await finished(page);
        const after=await save(page),receipts=Object.values(after.helpReceipts);
        assert.equal(receipts.length,1);
        assert.equal(receipts[0].kind,'explain');
        assert.equal(receipts[0].costCoins,60);
        assert.ok(await page.locator('#board .hint-target').count());
        assert.equal(after.profile.coins,seed.profile.coins-60+after.result.coins);
        views.push({width,height,language,theme,box});
      }finally {await context.close();}
    }
  }

  {
    const seed=createSave('p5-tabs','2026-12-02T00:00:00Z','UTC','first');
    seed.meta.screen='home';
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,banner:true,protocol:4,config:{commerce:true}});
    try{
      await page.waitForFunction(()=>innerHeight<844&&window.rc30.windowPaint.length>0);
      const geometry=()=>page.evaluate(()=>['screen-header','hub','root-tabs'].map(id=>{
        const {x,y,width,height}=document.getElementById(id).getBoundingClientRect();
        return [x,y,width,height];
      }));
      const home=await geometry();
      for(const screen of ['calendar','modes','profile','home']){
        await tap(page,'#tab-'+screen);
        await page.waitForFunction(screen=>document.getElementById('hub').dataset.screen===screen,screen);
        assert.deepEqual(await geometry(),home,'The app frame should stay put on '+screen);
      }
      const desk=await windowPaint(page);
      await tap(page,'#pause');
      await waitWindowPaint(page,desk,false);
      assert.notDeepEqual((await windowPaint(page)).top,desk.top);
      assert.notDeepEqual((await windowPaint(page)).bottom,desk.bottom);
      const dialogRevision=(await windowPaint(page)).revision;
      await tap(page,'#resume');
      await waitWindowPaint(page,desk,true,dialogRevision);
    }finally{await context.close();}
  }

  for(const late of [false,true]){
    const seed=createSave('p5-video-'+late,'2026-12-02T00:00:00Z','UTC','first');
    seed.profile.coins=20;
    const {page,context}=await episode(browser,host.url,seed,{width:320,height:480,banner:true,protocol:4,config:{commerce:true}});
    try{
      await tap(page,'#help');
      assert.equal(await page.locator('#apply-help').isDisabled(),true);
      await tap(page,'#ad-hint');
      await page.waitForFunction(()=>window.rc30.live);
      await page.evaluate(late=>{
        const id=window.rc30.live.options.id;
        window.rc30.finish(late?null:'earned');
        if(late)setTimeout(()=>window.rc30.lateEarn(id),80);
      },late);
      await paid(page);
      await prices(page,1,'hint');
      const earned=await save(page);
      assert.equal(earned.profile.hintCredits,1);
      assert.equal(earned.profile.coins,20);
      assert.equal(earned.attempt.hintsUsed,0);
      await tap(page,'#apply-help');
      await finished(page);
      const applied=await save(page);
      assert.equal(applied.profile.hintCredits,0);
      assert.equal(Object.values(applied.helpReceipts)[0].costCredits,1);
      assert.equal(applied.profile.coins,20+applied.result.coins);
    }finally{await context.close();}
  }

  const rapidMoves=[];
  {
    const seed=createSave('p5-rapid','2026-12-02T00:00:00Z','UTC','first');
    Object.assign(seed.attempt,{puzzleId:'cm-own-01-013',trayOrder:['t0','t1','t2','t3'],
      placements:{3:'t3'},boardRevision:2});
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,banner:true,protocol:4,config:{commerce:true}});
    try{
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.waitForFunction(()=>window.rc30.journal().calls.some(call=>call.format==='banner'&&call.visible));
      await page.evaluate(()=>{
        window.rapidConfirmations=[];
        window.addEventListener('crossmath-feedback',e=>{
          if(e.detail.key==='right-contact'&&e.detail.scheduled)window.rapidConfirmations.push(performance.now());
        });
      });
      await tap(page,'[data-token="t0"]');await tap(page,'[data-cell="0"]');
      const firstWave=await page.evaluate(()=>{
        const leaves=[...document.querySelectorAll('.board-paint.solved')];
        window.firstWave=leaves.flatMap(leaf=>leaf.getAnimations());
        return window.firstWave.map(animation=>animation.playState);
      });
      assert.equal(firstWave.length,5);
      assert.ok(firstWave.includes('running'));
      await tap(page,'[data-token="t1"]');await tap(page,'[data-cell="4"]');
      const afterSecond=await page.evaluate(()=>window.firstWave.map(animation=>animation.playState));
      assert.ok(afterSecond.every(state=>state!=='idle'),'An independent move must not cancel the active wave');
      assert.equal(await page.locator('.board-paint.solved').count(),10);
      await page.waitForFunction(()=>window.rapidConfirmations.length===2);
      assert.equal((await save(page)).attempt.status,'playing');
      rapidMoves.push({firstWave,afterSecond,confirmations:await page.evaluate(()=>window.rapidConfirmations)});

      await tap(page,'#undo');
      await tap(page,'[data-token="t1"]');await tap(page,'[data-cell="4"]');
      await tap(page,'#undo');
      assert.equal(await page.locator('.board-paint.solved').count(),5);
      const beforeIdle=await page.evaluate(()=>window.rapidConfirmations.length);
      await page.waitForTimeout(410);
      assert.equal(await page.evaluate(()=>window.rapidConfirmations.length),beforeIdle,'Undo leaves no stale confirmation');
    }finally{await context.close();}
  }

  const formats=[[390,844,'ru','light'],[320,480,'en','dark'],[360,640,'ru','light',true]];
  const victory=[];
  for(const [width,height,language,theme,forcedOverflow=false] of formats){
    const seed=createSave('p5-victory','2026-12-02T00:00:00Z','UTC','first');
    const bridge=width===390||forcedOverflow;
    if(bridge)Object.assign(seed.attempt,{puzzleId:'cm-own-01-013',trayOrder:['t0','t1','t2','t3'],
      placements:{3:'t3',4:'t1'},boardRevision:2});
    Object.assign(seed.settings,{language,theme});
    const video=process.env.P5_RECORD==='1'?out:undefined;
    const {page,context}=await episode(browser,host.url,seed,{width,height,banner:true,protocol:4,config:{commerce:true},video,realPerformance:true});
    try{
      await page.emulateMedia({reducedMotion:'no-preference'});
      if(forcedOverflow){
        await page.addStyleTag({content:'.board-scroll{max-height:105px}'});
        assert.ok(await page.locator('.board-scroll').evaluate(scroll=>scroll.scrollHeight>scroll.clientHeight));
      }
      await page.evaluate(()=>{
        const trace=window.p5Visual={frames:[],audio:[],cues:[]};
        window.addEventListener('crossmath-feedback',event=>trace.audio.push({...event.detail,at:performance.now()}));
        document.addEventListener('crossmath-result-cue',event=>trace.cues.push({...event.detail,at:performance.now()}));
        const board=document.getElementById('board'),result=document.getElementById('result');
        const directions={top:[0,-1],right:[1,0],bottom:[0,1],left:[-1,0]};
        const capture=()=>{
          const style=getComputedStyle(board),matrix=new DOMMatrix(style.transform),root=board.getBoundingClientRect();
          const celebrating=board.hasAttribute('data-victory');
          const effect=document.querySelector('.board-impact');
          const dust=effect?.querySelector('.impact-dust'),cracks=effect?.querySelector('.impact-cracks');
          const dustOpacity=dust?+getComputedStyle(dust).opacity:0;
          const crackOpacity=cracks?+getComputedStyle(cracks).opacity:0;
          const clouds={};
          if(celebrating){
            const scroll=board.closest('.board-scroll'),bounds=(scroll.hasAttribute('data-victory-bleed')?scroll.closest('.play-area'):scroll).getBoundingClientRect();
            if(scroll.hasAttribute('data-victory-bleed'))trace.bleeds=true;
            const clipped=box=>box.top<Math.max(0,bounds.top)-1||box.bottom>Math.min(innerHeight,bounds.bottom)+1||
              box.left<Math.max(0,bounds.left)-1||box.right>Math.min(innerWidth,bounds.right)+1;
            if(clipped(root))trace.clipped=true;
            const visibleEffects=[
              ...(crackOpacity>.1?cracks.querySelectorAll('path'):[]),
              ...(dustOpacity>.1?effect.querySelectorAll('.impact-cloud,.impact-dust circle'):[]),
            ];
            if(visibleEffects.length){
              const tiles=[...board.querySelectorAll('.board-square')].map(tile=>tile.getBoundingClientRect());
              for(const shape of visibleEffects){
                const box=shape.getBoundingClientRect();
                if(clipped(box))trace.effectClipped=true;
                const tile=tiles.find(tile=>box.left<tile.right-.5&&box.right>tile.left+.5&&box.top<tile.bottom-.5&&box.bottom>tile.top+.5);
                if(tile&&!trace.effectInside)trace.effectInside={edge:shape.closest('[data-edge]').dataset.edge,shape:shape.outerHTML,box:box.toJSON(),tile:tile.toJSON(),scale:matrix.a};
                if(shape.classList.contains('impact-cloud')){
                  const edge=shape.closest('[data-edge]').dataset.edge,[dx,dy]=directions[edge];
                  clouds[edge]=((box.left+box.right)*dx+(box.top+box.bottom)*dy)/2;
                }
              }
            }
          }
          for(const node of board.querySelectorAll('.given,.op')){
            if(!node.getAnimations().length)continue;
            const {left,top,width,height}=node.getBoundingClientRect(),style=getComputedStyle(node);
            const expectedX=root.left+(parseFloat(style.left)||0)*matrix.a,expectedY=root.top+(parseFloat(style.top)||0)*matrix.d;
            if(Math.abs(left+width/2-expectedX)>1||Math.abs(top+height/2-expectedY)>1)trace.offCenter=true;
          }
          const paint=[...board.querySelectorAll('.board-paint')].map(node=>+getComputedStyle(node).opacity);
          const compressed=cell=>board.querySelector(`[data-cell="${cell}"] .tile`)?.getAnimations().some(
            animation=>animation.effect.getKeyframes().some(frame=>frame.transform?.startsWith('scale(')));
          trace.frames.push({at:performance.now(),stage:result.dataset.stage,paint,celebrating,scale:matrix.a,scaleY:matrix.d,y:matrix.m42,
            shadow:!!document.querySelector('.board-victory-shadow'),
            recessed:[...board.querySelectorAll('.board-recess')].some(recess=>recess.getAnimations().length&&+getComputedStyle(recess).opacity>.3),
            leftPressed:compressed(3),rightPressed:compressed(4),
            dustOpacity,crackOpacity,clouds,
            dust:effect?.querySelectorAll('.impact-dust circle').length??0,
            cracks:[...new Set([...cracks?.querySelectorAll('path')??[]].map(path=>path.dataset.edge))]});
          if(trace.frames.length<300)requestAnimationFrame(capture);
        };
        requestAnimationFrame(capture);
      });
      if(video)await page.waitForTimeout(300);
      if(bridge){
        assert.equal(await page.locator('.board-paint.solved').count(),5);
        await tap(page,'[data-token="t0"]');await tap(page,'[data-cell="0"]');
        await page.waitForFunction(()=>window.p5Visual.frames.some(frame=>frame.leftPressed));
        assert.equal(await page.locator('.board-paint.solved').count(),10);
        assert.equal(await page.evaluate(()=>window.p5Visual.frames.some(frame=>frame.rightPressed)),false);
        if(video)await page.waitForTimeout(150);
        await tap(page,'[data-token="t2"]');await tap(page,'[data-cell="1"]');
      }else{
        await tap(page,'[data-token="t0"]');await tap(page,'[data-cell="2"]');
      }
      await finished(page);
      const trace=await page.evaluate(()=>({...window.p5Visual,haptics:window.rc30.haptics}));
      const wave=trace.frames.filter(frame=>frame.paint.some(opacity=>opacity>0&&opacity<1));
      const flight=trace.frames.filter(frame=>frame.celebrating&&frame.shadow&&frame.stage==='board-win');
      const ground=flight[0]?.scale??1;
      const air=flight.filter(frame=>frame.scale>ground*1.035);
      assert.ok(flight.every(frame=>Math.abs(frame.scale-frame.scaleY)<.001&&Math.abs(frame.y-flight[0].y)<.1),'Flat lift keeps one board center and one scale');
      assert.equal(trace.clipped,undefined,'Victory stays inside all clipping bounds');
      assert.equal(trace.effectClipped,undefined,'Dust and cracks have room beyond the board rim');
      assert.equal(trace.effectInside,undefined,'The impact shapes stay outside all board cells');
      assert.equal(!!trace.bleeds,!forcedOverflow,'Only a board that fits can paint outside its scrollport');
      assert.ok(trace.frames.some(frame=>frame.recessed),'A fixed socket lights its inset at contact');
      const impact=trace.frames.find(frame=>frame.dust>0&&frame.cracks.length===4&&frame.dustOpacity>.3&&frame.crackOpacity>.5&&frame.stage==='board-win');
      assert.ok(wave.length&&air.length&&impact,'Paint, lift, and visible dust and cracks before the result overlay');
      for(const edge of ['top','right','bottom','left']){
        const positions=trace.frames.map(frame=>frame.clouds[edge]).filter(Number.isFinite);
        assert.ok(positions.at(-1)-positions[0]>1,`Dust moves away from the ${edge} edge`);
      }
      assert.equal(trace.offCenter,undefined,'Compressed givens and operators stay centered');
      assert.ok(wave[0].at<air[0].at&&air[0].at<impact.at);
      assert.equal(trace.cues.filter(cue=>cue.key==='board-win').length,1);
      assert.equal(trace.audio.filter(cue=>cue.key==='stone'&&cue.scheduled).length,2);
      if(bridge)assert.ok(trace.frames.some(frame=>frame.leftPressed&&frame.rightPressed),'The final bridge compresses both islands');
      assert.ok(trace.haptics.some(entry=>entry.method==='pulse'&&entry.options.priority===2));
      assert.equal(await page.locator('.board-impact').count(),0);
      assert.equal(await page.locator('.board-victory-shadow').count(),0);
      assert.equal(await page.locator('.board-scroll[data-victory-bleed]').count(),0);
      const after=await save(page);
      await page.reload();await finished(page);
      assert.deepEqual((await save(page)).result,after.result);
      assert.equal(await page.locator('.board-impact').count(),0);
      victory.push({width,height,language,theme,waveAt:wave[0].at,airAt:air[0].at,impactAt:impact.at,
        stages:trace.cues,frames:trace.frames,audio:trace.audio,haptics:trace.haptics});
    }finally {
      const recording=page.video();
      await context.close();
      if(recording)await recording.saveAs(`${out}/win-${width}x${height}.webm`);
    }
  }
  await writeFile(out+'/report.json',JSON.stringify({views,rapidMoves,victory},null,2)+'\n');
  console.log(`P5 browser PASS · ${views.length} hint layouts, 2 rewarded orders, rapid independent moves and Undo, ${victory.length} rendered victory sequences`);
}finally{
  await browser.close();
  host.close();
  await model.close();
}
