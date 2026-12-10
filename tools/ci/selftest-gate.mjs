// Pure infrastructure test: synthetic reports are confined to a temporary directory.
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,rename} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {spawnSync} from 'node:child_process';
const script=resolve('tools/ci/verify-web-gate.mjs');
const plan=JSON.parse(await readFile('tools/ci/web-plan.json','utf8'));
const cwd=await mkdtemp(resolve(tmpdir(),'crossmath-ci-gate-'));
const put=async(path,data)=>{const file=resolve(cwd,path);await mkdir(dirname(file),{recursive:true});await writeFile(file,JSON.stringify(data));};
const source='synthetic-only',groupPath=(g,n=1)=>'.test-output/ci-gate/crossmath-web-gate-'+g+'-'+n;
const report=(g)=>({source,name:g,status:'PASS',rows:plan.groups[g].commands.map((command,index)=>({command,index,status:'PASS',seconds:1}))});
const run=expected=>{const result=spawnSync(process.execPath,[script],{cwd,encoding:'utf8',env:{...process.env,CI_SOURCE_REVISION:source,GITHUB_STEP_SUMMARY:''}});assert.equal(result.status===0,expected,result.stdout+'\n'+result.stderr);};
try{
 await put('tools/ci/web-plan.json',plan);
 const banks=Array.from({length:90},(_,i)=>({puzzleId:'fixture-'+i}));
 await put('src/content/additionalBoards.json',banks);
 for(const g of Object.keys(plan.groups))await put(groupPath(g)+'/ci-timings/'+g+'.json',report(g));
 const rows=h=>banks.flatMap(b=>['ru','en'].flatMap(language=>['light','dark'].map(theme=>({...b,fullHeight:h,language,theme,tap:true,drag:true,undo:true,lastTrayItem:true,bannerHideShowRetained:true}))));
 const banner=h=>({status:'PASS',cases:360,rows:rows(h)});
 await put(groupPath('rc-banner-480')+'/rc30-banner/report.json',banner(480));
 await put(groupPath('rc-banner-568')+'/rc30-banner/report.json',banner(568));
 await put(groupPath('rc-banner-ack')+'/rc30-banner/layout-fault-report.json',{status:'PASS',rows:[],layoutFaults:['ru','en'].flatMap(language=>['light','dark'].map(theme=>({language,theme,resizeNotificationsWithheld:true})))});
 run(true);
 const duplicate=banner(480);duplicate.rows[0]=duplicate.rows[1];await put(groupPath('rc-banner-480')+'/rc30-banner/report.json',duplicate);run(false);
 await put(groupPath('rc-banner-480')+'/rc30-banner/report.json',banner(480));
 const g='rc-core',partial=report(g);partial.rows.pop();await put(groupPath(g)+'/ci-timings/'+g+'.json',partial);run(false);
 await put(groupPath(g)+'/ci-timings/'+g+'.json',report(g));
 await put(groupPath(g,2)+'/ci-timings/'+g+'.json',{...report(g),status:'FAIL'});run(false);
 await rm(resolve(cwd,groupPath(g,2)),{recursive:true});
 await put(groupPath(g,2)+'/ci-timings/'+g+'.json',{...report(g),source:'wrong-source'});run(false);
 await rm(resolve(cwd,groupPath(g,2)),{recursive:true});
 await rename(resolve(cwd,groupPath(g)),resolve(cwd,'not-an-artifact'));run(false);
 await rename(resolve(cwd,'not-an-artifact'),resolve(cwd,groupPath(g)));run(true);
 console.log('CI gate self-test PASS: complete, duplicate, partial, latest failed attempt, stale source, missing and restored evidence');
}finally{await rm(cwd,{recursive:true,force:true});}
