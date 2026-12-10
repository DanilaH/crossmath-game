import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
const out='.test-output/playtest43';await mkdir(out,{recursive:true});
const stampPath='native/android/app/src/main/assets/public/native-build.json',apkPath='native/android/app/build/outputs/apk/releaseCheck/app-releaseCheck.apk';
const saved=await readFile(stampPath),stamp=JSON.parse(saved),apk=await readFile(apkPath),sha=b=>createHash('sha256').update(b).digest('hex');
assert.equal(stamp.releaseCandidate,true);const attempts=[];
try{
 for(const kind of ['actual-rc','production-shaped-legacy']){
  if(kind==='production-shaped-legacy')await writeFile(stampPath,JSON.stringify({...stamp,channel:'release',releaseCandidate:false,additionalBank:false,leagueEnabled:false,freeIssuancePolicy:'legacy',contentLab:false,leagueLab:false,winBonusCandidate:false,demoCommerce:false}));
  const r=spawnSync('./gradlew',['--no-daemon','preReleaseBuild'],{cwd:'native/android',encoding:'utf8',maxBuffer:8*1024*1024});
  const log=(r.stdout??'')+(r.stderr??'');await writeFile(`${out}/production-${kind}.log`,log);
  assert.notEqual(r.status,0,'Non-store build must be rejected');assert.ok(log.includes('Store release requires its own verified web payload'),'Expected explicit production gate, not an unrelated Gradle failure');attempts.push({profile:kind,status:'PASS',expectedBuildExit:r.status,matchedExplicitClosedGate:true});
 }
}finally{await writeFile(stampPath,saved);}
const releaseFiles=await import('node:fs/promises').then(fs=>fs.readdir('native/android/app/build/outputs/apk/release').catch(e=>{if(e.code==='ENOENT')return [];throw e;}));assert.equal(releaseFiles.some(n=>n.endsWith('.apk')),false,'No production APK may be created');
assert.ok((await readFile(stampPath)).equals(saved));assert.ok((await readFile(apkPath)).equals(apk),'Guard probes may not change the assembled candidate');
await writeFile(out+'/production-guards.json',JSON.stringify({status:'PASS',scope:'Two actual Gradle preReleaseBuild attempts; no assembleRelease/signing/key generation/IDs. Production-shaped legacy marker is temporary test input, not a product activation.',source:process.env.GITHUB_SHA??'local',attempts,webStampRestoredByteForByte:true,assembledCandidateUnchanged:true,candidateSha256:sha(apk),nonStorePayload:'REJECTED',productionApkCreated:false,productionKeyGenerated:false,sdkRuntime:'NOT RUN'},null,2)+'\n');console.log('PT43 production guard PASS · actual RC and production-shaped legacy both refused; candidate APK and native web stamp unchanged');
