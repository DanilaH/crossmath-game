import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
/** Actual CDP frames + captured WebAudio. Requires unfaked performance/timeOrigin. */
export async function capture38(page,directory){
 directory=resolve(directory);await mkdir(directory,{recursive:true});
 await page.evaluate(()=>{
  const c=window.audio38={chunks:[]},connect=AudioNode.prototype.connect;
  AudioNode.prototype.connect=function(destination,...args){const result=connect.call(this,destination,...args);
   if(destination===this.context.destination){
    if(!c.recorder){c.bus=this.context.createMediaStreamDestination();c.recorder=new MediaRecorder(c.bus.stream,{mimeType:'audio/webm;codecs=opus'});c.recorder.ondataavailable=e=>c.chunks.push(e.data);c.started=performance.timeOrigin+performance.now();c.recorder.start();}
    connect.call(this,c.bus);
   }return result;
  };
 });
 const cdp=await page.context().newCDPSession(page),frames=[];
 cdp.on('Page.screencastFrame',f=>{frames.push(f);void cdp.send('Page.screencastFrameAck',{sessionId:f.sessionId}).catch(()=>{});});
 await cdp.send('Page.startScreencast',{format:'jpeg',quality:90,everyNthFrame:1});await page.waitForTimeout(100);
 return async()=>{
  await page.waitForTimeout(200);
  const audio=await page.evaluate(async()=>{const c=window.audio38;if(!c.recorder)return;await new Promise(done=>{c.recorder.onstop=done;c.recorder.stop();});const bytes=new Uint8Array(await new Blob(c.chunks).arrayBuffer());let data='';for(let i=0;i<bytes.length;i+=16384)data+=String.fromCharCode(...bytes.subarray(i,i+16384));return {started:c.started,data:btoa(data)};});
  await cdp.send('Page.stopScreencast');await cdp.detach();assert.ok(audio&&frames.length>10,'Actual frames/audio captured');
  const ordered=frames.filter((f,i)=>!i||f.metadata.timestamp>frames[i-1].metadata.timestamp),entries=[];
  for(const [i,f]of ordered.entries()){const name=String(i).padStart(5,'0')+'.jpg';await writeFile(directory+'/'+name,Buffer.from(f.data,'base64'));entries.push(`file ${name}\nduration ${Math.max(.001,(ordered[i+1]?.metadata.timestamp??f.metadata.timestamp+.2)-f.metadata.timestamp)}`);}
  await writeFile(directory+'/frames.txt',entries.join('\n')+'\n');await writeFile(directory+'/audio.webm',Buffer.from(audio.data,'base64'));
  const offset=(audio.started-ordered[0].metadata.timestamp*1000)/1000;assert.ok(Math.abs(offset)<1,'Real epoch alignment; no fake performance clock');
  execFileSync('ffmpeg',['-v','error','-y','-f','concat','-safe','0','-i',directory+'/frames.txt','-itsoffset',String(offset),'-i',directory+'/audio.webm','-vf','fps=30,format=yuv420p','-c:v','libx264','-crf','22','-preset','fast','-c:a','aac','-movflags','+faststart',directory+'/screen-audio-1x.mp4']);
  const pcm=execFileSync('ffmpeg',['-v','error','-i',directory+'/audio.webm','-f','f32le','-ac','1','-']);let peak=0;
  for(let i=0;i<pcm.length;i+=4)peak=Math.max(peak,Math.abs(pcm.readFloatLE(i)));
  const peakDbFS=20*Math.log10(peak);assert.ok(peak>.001&&peakDbFS<=-1,'Actual non-silent captured mix has headroom');
  const timing={offsetSeconds:offset,frames:ordered.length,firstFrameEpoch:ordered[0].metadata.timestamp*1000,audioStartEpoch:audio.started,peakDbFS,speed:1,scope:'Actual packaged browser + captured WebAudio, simulated native transport; no physical motor or Android SDK proof'};await writeFile(directory+'/timing.json',JSON.stringify(timing,null,2)+'\n');return timing;
 };
}
