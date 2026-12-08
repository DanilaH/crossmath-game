import assert from 'node:assert/strict';
import {readFile,readdir,appendFile} from 'node:fs/promises';
const plan=JSON.parse(await readFile('tools/ci/web-plan.json','utf8'));
const root='.test-output/ci-gate',dirs=await readdir(root).catch(()=>[]);
let minutes=0;
const summary=['| Web group | Result | Commands | Measured command time |','| --- | --- | ---: | ---: |'];
const chosen={},problems=[];
for(const [group,spec] of Object.entries(plan.groups)){
 try{
  const prefix='crossmath-web-gate-'+group+'-';
  const matches=dirs.filter(d=>d.startsWith(prefix)&&/^\d+$/.test(d.slice(prefix.length))).sort((a,b)=>Number(b.slice(prefix.length))-Number(a.slice(prefix.length)));
  assert.ok(matches.length,'Missing '+group);
  const dir=root+'/'+matches[0];chosen[group]=dir;
  const r=JSON.parse(await readFile(dir+'/ci-timings/'+group+'.json','utf8'));
  assert.equal(r.source,process.env.CI_SOURCE_REVISION);assert.equal(r.name,group);
  const t=r.rows.reduce((n,x)=>n+(Number.isFinite(x.seconds)?x.seconds:0),0);minutes+=t/60;
  summary.push('| '+group+' | '+r.status+' | '+r.rows.length+'/'+spec.commands.length+' | '+t.toFixed(1)+' s |');
  assert.equal(r.status,'PASS',group);
  assert.deepEqual(r.rows.map(x=>x.command),spec.commands,group+' command coverage');
  assert.ok(r.rows.every((x,i)=>x.index===i&&x.status==='PASS'&&Number.isFinite(x.seconds)&&x.seconds>=0),group+' incomplete');
 }catch(error){problems.push(group+': '+error.message);if(!summary.some(s=>s.startsWith('| '+group+' |')))summary.push('| '+group+' | MISSING / INVALID | — | — |');}
}
try{
 const banks=JSON.parse(await readFile('src/content/additionalBoards.json','utf8'));
 const expected=new Set(banks.flatMap(p=>[480,568].flatMap(h=>['ru','en'].flatMap(l=>['light','dark'].map(t=>[p.puzzleId,h,l,t].join(':'))))));
 const seen=new Set();
 for(const h of [480,568]){
  const r=JSON.parse(await readFile(chosen['rc-banner-'+h]+'/rc30-banner/report.json','utf8'));
  assert.equal(r.status,'PASS');assert.equal(r.rows.length,banks.length*4);assert.equal(r.cases,r.rows.length);
  for(const row of r.rows){
   const k=[row.puzzleId,row.fullHeight,row.language,row.theme].join(':');
   assert.ok(row.fullHeight===h&&expected.has(k)&&!seen.has(k),k+' duplicate/unexpected');
   assert.ok(row.tap&&row.drag&&row.undo&&row.lastTrayItem&&row.bannerHideShowRetained,k);seen.add(k);
  }
 }
 assert.equal(seen.size,expected.size);assert.equal(seen.size,720);
 const ack=JSON.parse(await readFile(chosen['rc-banner-ack']+'/rc30-banner/layout-fault-report.json','utf8'));
 assert.equal(ack.status,'PASS');assert.equal(ack.rows.length,0);
 assert.deepEqual(ack.layoutFaults.map(x=>x.language+':'+x.theme).sort(),['en:dark','en:light','ru:dark','ru:light']);
 assert.ok(ack.layoutFaults.every(x=>x.resizeNotificationsWithheld));
 summary.push('','RC-02: '+seen.size+' full board cases and 4 delayed-layout cases.');
}catch(error){problems.push('RC-02 coverage: '+error.message);}
summary.push('','Total reported web command time: '+minutes.toFixed(1)+' runner-minutes (not wall time).');
if(problems.length)summary.push('','Gate failed: '+problems.length+' invalid/incomplete groups or coverage checks.');
if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,summary.join('\n')+'\n');
console.log(summary.join('\n'));
assert.deepEqual(problems,[],'No missing, failed, duplicated or stale evidence may be accepted');
