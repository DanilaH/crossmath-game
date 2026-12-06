import assert from 'node:assert/strict';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {chromium} from '@playwright/test';
import {capture38} from './qa/capture38.mjs';
import {episode,save,serve,tap} from './qa/rc30-harness.mjs';

const [oldWeb,alternateAudio]=process.argv.slice(2);
assert.ok(oldWeb&&alternateAudio,'Supply the exact signed 0.5.40 web payload and the built B palette');
const output='.test-output/playtest50';
await mkdir(output,{recursive:true});
await cp('dist',output+'/packaged-b',{recursive:true});
await cp(alternateAudio,output+'/packaged-b/audio',{recursive:true});
const {cases}=JSON.parse(await readFile('docs/acceptance/playtest41/baseline-inputs.json','utf8'));
const scenario=cases.find(row=>row.name==='rank-league-rare');
const browser=await chromium.launch(),rows=[];
try{
  for(const [palette,web] of [['0.5.40',oldWeb],['A','dist'],['B',output+'/packaged-b']]){
    const seed=structuredClone(scenario.seed);
    Object.assign(seed.settings,{sound:true,vibration:true,reducedMotion:false});
    const host=await serve(web);
    const {page,context}=await episode(browser,host.url,seed,{width:390,height:844,now:scenario.now,realPerformance:true,protocol:4,config:{offline:true}});
    try{
      await page.emulateMedia({reducedMotion:'no-preference'});
      await page.waitForTimeout(350);
      await page.evaluate(()=>{
        window.p3Audio=[];
        window.addEventListener('crossmath-feedback',event=>window.p3Audio.push({...event.detail,at:performance.now()}));
      });
      const directory=output+'/'+palette;
      const finish=await capture38(page,directory);
      const began=Date.now();
      const at=async(ms,action)=>{
        await page.waitForTimeout(Math.max(0,began+ms-Date.now()));
        await action();
      };
      await at(0,()=>tap(page,'#sort'));
      await at(1120,()=>tap(page,'#board [data-cell="2"]'));
      await at(1500,()=>tap(page,'#return'));
      await at(3000,()=>tap(page,'[data-token="t1"]'));
      await at(4000,()=>tap(page,'#board [data-cell="2"]'));
      await at(5130,()=>tap(page,'#board [data-cell="2"]'));
      await at(5500,()=>tap(page,'#return'));
      await at(7000,()=>tap(page,'#sort'));
      await at(8500,()=>tap(page,'[data-token="t0"]'));
      await at(9700,()=>tap(page,'#board [data-cell="2"]'));
      await at(11500,()=>tap(page,'[data-token="t1"]'));
      await at(12700,()=>tap(page,'#board [data-cell="4"]'));
      await at(16700,()=>tap(page,'#result-main'));
      await at(20000,async()=>{});
      const capture=await finish();
      const cues=await page.evaluate(()=>window.p3Audio);
      assert.ok(cues.some(cue=>cue.key.startsWith('wrong')&&cue.scheduled),JSON.stringify(cues));
      for(const key of ['sort','pick','coin','rank'])assert.ok(cues.some(cue=>cue.key===key&&cue.scheduled),key+': '+JSON.stringify(cues));
      assert.ok((await save(page)).profile.rank>seed.profile.rank);
      const mix=execFileSync('ffmpeg',['-v','error','-i',directory+'/audio.webm','-ac','1','-ar','24000','-f','f32le','-']);
      const squares=[];
      for(let i=0;i+9600<=mix.length;i+=9600){
        let sum=0;
        for(let j=i;j<i+9600;j+=4)sum+=mix.readFloatLE(j)**2;
        if(sum/2400>1e-5)squares.push(sum/2400);
      }
      assert.ok(squares.length>=7);
      const activeRmsDb=10*Math.log10(squares.reduce((a,b)=>a+b)/squares.length);
      const appliedGainDb=Math.min(-27-activeRmsDb,-2-capture.peakDbFS);
      execFileSync('ffmpeg',['-v','error','-y','-i',directory+'/audio.webm',
        '-af',`aresample=24000:async=1:first_pts=0,volume=${appliedGainDb}dB,apad=whole_len=480000,atrim=end_sample=480000`,'-ac','1','-ar','24000',
        output+`/Crossmath-sound-${palette}.wav`]);
      rows.push({palette,activeRmsDb,appliedGainDb,capture,cues});
    }finally{await context.close();host.close();}
  }
  await writeFile(output+'/audio-comparison.json',JSON.stringify(rows,null,2)+'\n');
}finally{await browser.close();}
