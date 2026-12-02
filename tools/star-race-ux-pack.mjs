import fs from 'node:fs';
import path from 'node:path';
const out='.test-output/star-race-ux',site=out+'/site';
let html=fs.readFileSync(site+'/star-race-ux.html','utf8');
const script=html.match(/<script\b[^>]*src="([^"]+)"[^>]*><\/script>/);
const css=html.match(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/);
if(!script||!css)throw Error('Missing built script or CSS');
const resolve=uri=>path.resolve(site,uri);
const js=fs.readFileSync(resolve(script[1]),'utf8').replace(/<\/script/gi,'<\\/script');
const style=fs.readFileSync(resolve(css[1]),'utf8');
const audio={};
for(const file of fs.readdirSync(site+'/audio').filter(n=>n.endsWith('.wav'))){audio[file.slice(0,-4)]='data:audio/wav;base64,'+fs.readFileSync(site+'/audio/'+file).toString('base64');}
const loader='<script>window.__raceAudio='+JSON.stringify(audio)+';const f=window.fetch.bind(window);window.fetch=(input,opts)=>{const u=new URL(input instanceof Request?input.url:String(input),document.baseURI);const k=u.pathname.match(/\\/audio\\/([^/]+)\\.wav$/);return k&&window.__raceAudio[k[1]]?f(window.__raceAudio[k[1]],opts):f(input,opts)};<\/script>';
html=html.replace(css[0],()=>'<style>'+style+'</style>').replace(script[0],()=>loader+'<script type="module">'+js+'<\/script>');
fs.writeFileSync(out+'/Star-Race-UX2.html',html);
console.log('portable html',fs.statSync(out+'/Star-Race-UX2.html').size);
