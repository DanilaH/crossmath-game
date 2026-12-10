import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,rm,cp} from 'node:fs/promises';
import {spawnSync,execFileSync} from 'node:child_process';
import {performance} from 'node:perf_hooks';
const plan=JSON.parse(await readFile('tools/ci/web-plan.json','utf8'));
const name=process.argv[2],group=plan.groups[name];
assert.ok(group,'Unknown CI group '+name);
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
assert.equal(source,process.env.CI_SOURCE_REVISION??source);
const out='.test-output/ci-timings';await mkdir(out,{recursive:true});
const rows=[];
const analyticsReport='.test-output/playtest42/report.json';
const analyticsProducer='node tools/playtest42-browser.mjs';
const analyticsConsumer='node tools/playtest42-contract.mjs';
let failed=false,buildReady=true;
const report=async status=>writeFile(out+'/'+name+'.json',JSON.stringify({source,name,status,rows},null,2)+'\n');
await report('RUNNING');
try{
 if(group.mode!=='none'){
  assert.equal((await readFile('.test-output/ci-web-inputs/source.txt','utf8')).trim(),source);
  await rm('dist',{force:true,recursive:true});
  await cp('.test-output/ci-web-inputs/'+group.mode,'dist',{recursive:true});
  const stamp=JSON.parse(await readFile('dist/native-build.json','utf8'));
  assert.equal(Boolean(stamp.releaseCandidate),group.mode==='rc');
 }
 for(const [index,command] of group.commands.entries()){
  const isBuild=command.startsWith('npm run build:');
  if(!isBuild&&!buildReady){rows.push({index,command,status:'NOT RUN',seconds:0,reason:'Required lab build failed'});failed=true;await report('RUNNING');continue;}
  if(command===analyticsProducer)await rm(analyticsReport,{force:true});
  if(command===analyticsConsumer){
   const producer=rows.find(row=>row.command===analyticsProducer);
   const current=producer?.status==='PASS'&&await readFile(analyticsReport,'utf8').then(text=>JSON.parse(text).status==='PASS').catch(()=>false);
   if(!current){rows.push({index,command,status:'DEPENDENCY FAILED',seconds:0,reason:'Playtest42 browser did not produce a current successful report'});failed=true;await report('RUNNING');continue;}
  }
  console.log('::group::'+name+' '+(index+1)+'/'+group.commands.length+' '+command);
  const start=performance.now();
  const run=spawnSync('/bin/bash',['-eo','pipefail','-c',command],{stdio:'inherit',env:process.env});
  const status=run.status===0?'PASS':'FAIL';
  const seconds=Math.round((performance.now()-start)/100)/10;
  if(isBuild)buildReady=status==='PASS';
  rows.push({index,command,status,seconds,exitCode:run.status,signal:run.signal,error:run.error?.message});
  failed ||= status!=='PASS';
  console.log('::endgroup::');
  console.log(name+' '+status+' '+seconds+'s '+command);
  await report('RUNNING');
 }
 await report(failed?'FAIL':'PASS');
 if(failed)process.exitCode=1;
}catch(error){await report('FAIL');throw error;}
