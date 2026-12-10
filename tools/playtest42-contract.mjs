import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const out='.test-output/playtest42';await mkdir(out,{recursive:true});
const text=p=>readFile(p,'utf8'),sha=s=>createHash('sha256').update(s).digest('hex');
const main=await text('src/main.ts'),session=await text('src/app/session.ts'),events=await text('src/analytics/events.ts');
assert.ok(main.includes('new GameSession(state,repository,()=>crypto.randomUUID())'));
assert.ok(session.includes('public measurements:Measurements=disabledMeasurements'));
assert.ok(events.includes('export const disabledMeasurements=new Measurements();'));
assert.ok(events.includes('this.inFlight>=32'));
for(const method of ['fetch(','localStorage','indexedDB','Worker(','sendBeacon(','AppMetrica.activate'])assert.equal(events.includes(method),false,method+' must not exist in own adapter');
const sdkRoot='native/android/app/src',java=[];
async function files(path){for(const f of await readdir(path,{withFileTypes:true})){const p=path+'/'+f.name;if(f.isDirectory())await files(p);else if(p.endsWith('.java'))java.push([p,await text(p)]);}}await files(sdkRoot);
for(const [p,source] of java){if(!p.endsWith('/releaseCheck/java/com/danilah/crossmath/ads/AppMetricaMapping.java'))assert.equal(/AppMetrica\s*\.\s*(activate|reportEvent)\s*\(/.test(source),false,p+' no activation outside the internal test implementation');assert.equal(/getAdvertisingId|getImei|getDeviceID|getDeviceId|setUserProfileID|requestLocationUpdates/.test(source),false,p+' no own identifier/location collection');}
const mapping=await text(sdkRoot+'/releaseCheck/java/com/danilah/crossmath/ads/AppMetricaMapping.java');assert.ok(mapping.includes('AppMetrica.reportEvent(name,fields)'));
assert.ok(mapping.indexOf('if(BuildConfig.INTERNAL_ANALYTICS_KEY.isEmpty())return ProductAnalytics.DISABLED;')<mapping.indexOf('AppMetrica.activate('));
for(const profile of ['debug','release'])assert.ok((await text(sdkRoot+'/'+profile+'/java/com/danilah/crossmath/ads/AppMetricaMapping.java')).includes('return ProductAnalytics.DISABLED'));
const bridge=await text('src/analytics/android.ts');
assert.ok(bridge.includes("(await bridge.configuration()).channel==='test'"));
const gradle=await text('native/android/app/build.gradle');assert.ok(gradle.includes("releaseCheckImplementation 'io.appmetrica.analytics:analytics:8.6.0'"));assert.ok(gradle.includes("System.getenv('CROSSMATH_INTERNAL_ANALYTICS_TEST')=='1'"));assert.ok(gradle.includes("Release candidate requires separate production activation approval"));
for(const dir of ['dist']){const collected=[];async function scan(path){for(const f of await readdir(path,{withFileTypes:true})){const p=path+'/'+f.name;if(f.isDirectory())await scan(p);else if(/\.(js|html)$/.test(p))collected.push(await text(p));}}await scan(dir);assert.equal(collected.join('').includes('qa42Events'),false,'No test collector/global in packaged RC');}
// Definition checks only. Synthetic cohorts do not measure or estimate actual player retention.
const day=s=>Math.floor(Date.parse(s+'T00:00:00Z')/86400000);
function retention(cohorts,through,n){const eligible=cohorts.filter(c=>c.channel==='production'&&day(through)-day(c.first)>=n);return {denominator:eligible.length,numerator:eligible.filter(c=>c.visits.some(v=>v.conscious&&day(v.day)-day(c.first)===n)).length};}
const synthetic=[{channel:'production',first:'2026-10-01',visits:[{day:'2026-10-02',conscious:true},{day:'2026-10-08',conscious:true},{day:'2026-10-31',conscious:true}]},{channel:'production',first:'2026-10-01',visits:[{day:'2026-10-02',conscious:false},{day:'2026-10-09',conscious:true}]},{channel:'test',first:'2026-10-01',visits:[{day:'2026-10-02',conscious:true}]},{channel:'demo',first:'2026-10-01',visits:[{day:'2026-10-02',conscious:true}]},{channel:'production',first:'2026-11-30',visits:[]}];
const definitions=Object.fromEntries([1,7,30].map(n=>['D'+n,retention(synthetic,'2026-11-30',n)]));for(const r of Object.values(definitions))assert.deepEqual(r,{denominator:2,numerator:1});
const browser=JSON.parse(await text(out+'/report.json')),trace=[...browser.cases.at(-2).events,...browser.cases.at(-1).events],counts={};for(const event of trace)counts[event.name]=(counts[event.name]??0)+1;
assert.ok(Object.keys(counts).every(n=>n.length>0&&n.length<=128));
const report={status:'PASS',version:JSON.parse(await text('package.json')).version,scope:'SYNTHETIC QA ONLY. No player metrics, retention estimate, external upload or live SDK delivery.',defaultCustomTelemetry:'DISABLED',sourceProof:{main:sha(main),session:sha(session),events:sha(events),nativeApiMapping:sha(mapping),nativeBuildPolicy:sha(gradle)},actualApi:{dependency:'io.appmetrica.analytics:analytics:8.6.0',mapping:'AppMetrica.reportEvent(String,Map<String,Object>)',execution:'default disabled, requires isolated test key and explicit test build; live delivery not exercised here'},syntheticEventCounts:counts,syntheticDefinitionTests:definitions,coverageLimits:['One exact packaged default-off browser case; four separate source-harness UI cases.','SDK callback values are scripted. Actual SDK/device/network behavior NOT RUN.','Only actual shown callback is ad_shown; admission and banner visibility cannot be impressions.','No callback-only fill-rate denominator, server delivery, revenue or retention claim.','Default app does not subscribe to custom diagnostics or instantiate a collecting sink.']};
await writeFile(out+'/contract-report.json',JSON.stringify(report,null,2)+'\n');console.log('PT42 contract PASS · default no-op/test-only SDK mapping/build isolation; exact-day retention definitions synthetic only');
