import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const base=JSON.parse(await readFile('docs/acceptance/monetization27/BASELINE.json','utf8'));
const sha=data=>createHash('sha256').update(data).digest('hex');
// #34 explicitly authorizes these exact input/Sort/tint changes over 0.5.31.
// Reverse only their frozen spans, then retain every older MON27/UI32/RC check.
const p1Scopes=['playtest36','playtest37','playtest38','playtest39','playtest41','playtest42','playtest44','playtest45','playtest46','playtest47','playtest48','playtest49','playtest50','playtest51','playtest51-fix','playtest51-toolbar','playtest52','playtest53','playtest54','playtest55','p4-final','p5-final','p5-phone','p5-depth','playtest59','star-race'];
const p1Changes=await Promise.all([...p1Scopes,'content04','ux61','rc62-feel-ux','play-goals-top','input-latency','next-on-confirmation','race-finish','league-equations','race-board-width','playtest64','audit63','audit63-r','audit63-r2','home-grid-restore','issue64','issue64-addendum','notifications','store-release','integration-health','clock-selection','daily-pixel2-qa','admission-trace-qa','reward-preparation','reward-preparation-two-phase','analytics-default-on'].map(async scope=>JSON.parse(await readFile(`docs/acceptance/${scope}/authorized-source-changes.json`,'utf8'))));
const retired=new Set(p1Changes.flat().filter(edit=>edit.removed).map(edit=>edit.path));
async function current(path){
 try{
  const bytes=await readFile(path);
  assert.ok(!retired.has(path),path+' must have been removed');
  return bytes;
 }catch(error){
  if(error.code==='ENOENT'&&retired.has(path))return Buffer.alloc(0);
  throw error;
 }
}
function beforeP1(path,bytes){
 for(const scope of [...p1Changes].reverse()){
  const edit=scope.find(e=>e.path===path);if(!edit)continue;
  assert.equal(sha(bytes),edit.afterSha256,path+' exact authorized source');
  let text=bytes.toString();
  if(edit.removed){
   assert.equal(text,'',path+' approved removal');
   assert.equal(edit.changes.length,1);
   assert.equal(edit.changes[0].after,'');
   text=edit.changes[0].before;
  }else for(const {before,after} of edit.changes){
   assert.equal(text.split(after).length,2,path+' unique authorized span');
   text=text.replace(after,before);
  }
  assert.equal(sha(text),edit.beforeSha256,path+' exact prior authorized source');bytes=Buffer.from(text);
 }
 return bytes;
}
for(const path of new Set(p1Changes.flat().map(edit=>edit.path)))beforeP1(path,await current(path));
const pt34=JSON.parse(await readFile('docs/acceptance/playtest34/authorized-source-changes.json','utf8'));
function before34(path,bytes){
 bytes=beforeP1(path,bytes);
 const edit=pt34.find(e=>e.path===path);if(!edit)return bytes;
 assert.equal(sha(bytes),edit.afterSha256,path+' exact authorized PT34 source');
 let text=bytes.toString();for(const {before,after} of edit.changes){assert.equal(text.split(after).length,2,path+' unique PT34 span');text=text.replace(after,before);}
 assert.equal(sha(text),edit.beforeSha256,path+' exact pre-PT34 source');return Buffer.from(text);
}
for(const edit of pt34)before34(edit.path,await current(edit.path));
for(const {path,sha256} of base.unchanged){
 let bytes=before34(path,await current(path));
 if(path==='src/meta/progress.ts'){
  const added="  if(m.leagueOrigin!==undefined&&m.leagueOrigin!=='home'&&m.leagueOrigin!=='profile')throw Error('Corrupt league origin');\n";
  const text=bytes.toString();assert.equal(text.split(added).length,2);bytes=Buffer.from(text.replace(added,''));
 }
 if(path==='src/ui/board.ts'){
  // UX-QA32 authorizes only the reviewed keyed-tray presentation and tall-view layout diff.
  const changes=JSON.parse(await readFile('docs/acceptance/ui32/authorized-board-presentation.json','utf8'));
  let text=bytes.toString();
  for(const {before,after} of changes){assert.equal(text.split(after).length,2,'Exactly one approved UI32 presentation span');text=text.replace(after,before);}
  bytes=Buffer.from(text);
 }
 if(path==='src/help/reveal.ts'){
  // FUNC-01 authorizes only the frozen additional table, not different Reveal mechanics.
  const added="// Frozen public IDs only: no laboratory catalog or answer dependency in Explain.\nimport additionalAnswers from '../content/additionalAnswers.json';\n";
  const text=bytes.toString();assert.equal(text.split(added).length,2);
  bytes=Buffer.from(text.replace(added,'').replace('{...answers, ...newAnswers, ...additionalAnswers}','{...answers, ...newAnswers}'));
 }
 if(path==='src/app/model.ts')bytes=Buffer.from(bytes.toString().replace("[routes.version,'calendar-v2','calendar-v3'].includes(assignment.calendarVersion)","[routes.version,dailyVersion].includes(assignment.calendarVersion)").replace("assignment.calendarVersion !== routes.version ?","assignment.calendarVersion === dailyVersion ?"));
 if(path==='src/ui/play.css'){
  // RC-02 permits precisely this compact-viewport fix, not a blanket new baseline.
  // All other CSS and the complete BoardView/gesture implementation still hash to MON27.
  const current=`@media (max-height: 510px) {
  #play-screen.is-solving .play-area { gap: 2px; }
  #play-screen.is-solving .traybox { --tray-rows: 1; }
  #play-screen.is-solving .traybox:has(#tray-nav:not([hidden])) .tray {
    margin-inline-end: 101px;
  }
  #play-screen.is-solving #tray-nav { grid-auto-flow: column; }
}`;
  const original=current.replace('  #play-screen.is-solving .play-area { gap: 2px; }\n','').replaceAll('#play-screen.is-solving ','#play-screen.is-solving .has-tall-board ');
  const text=bytes.toString();assert.equal(text.split(current).length,2,'Exactly one authorized RC-02 block');
  bytes=Buffer.from(text.replace(current,original));
 }
 assert.equal(sha(bytes),sha256,path+' immutable contract (calendar decoder / exact RC-02 layout block only)');
}
for(const {path,sha256,removeOnly} of base.onlyCandidateModeFlag){
 let text=beforeP1(path,await current(path)).toString();
 text=text.replace("import {productProfile} from '../product/releaseProfile';\n",'').replace("import {product} from '../product/releaseProfile';\n",'');
 text=text.replace('productProfile(import.meta.env.MODE).issuance',"['issuance-pilot','content-lab','league-lab','win-rv-lab'].includes(import.meta.env.MODE) ? pilotIssuancePolicy : 'legacy'");
 text=text.replace('export const leagueEnabled=__CROSSMATH_LEAGUE__;',"export const leagueEnabled=import.meta.env.MODE==='league-lab'||import.meta.env.MODE==='win-rv-lab';");
 assert.equal(sha(text.replace(removeOnly,'')),sha256,path+' product availability flags only; algorithms immutable');
}
const ledger=JSON.parse(await readFile('docs/porting/ADOPTION_LEDGER.json','utf8'));
const raceLedgerEdits=JSON.parse(await readFile('docs/acceptance/star-race/authorized-ledger-projection.json','utf8'));
const pending=new Map(raceLedgerEdits.map(edit=>[edit.id,edit]));
assert.equal(pending.size,raceLedgerEdits.length,'Only unique Race source IDs may change');
const ledgerProjection=ledger.features.map(feature=>{
 const observed=[feature.status,feature.comparison],approved=pending.get(feature.id);
 if(!approved)return [feature.id,...observed];
 assert.deepEqual(observed,approved.after,feature.id+' exact authorized Race comparison');
 pending.delete(feature.id);
 return [feature.id,...approved.before];
});
assert.equal(pending.size,0,'Every approved Race source ID is present');
assert.equal(sha(JSON.stringify(ledgerProjection)),base.sourceProjectionSha256);
assert.equal(ledger.features.length,base.sourceIDs);assert.deepEqual(ledger.sourceInventory,base.sourceInventory);
console.log('MON27 invariant hashes PASS · '+base.unchanged.length+' contracts (exact files + calendar decoder / exact RC-02 layout block), '+base.onlyCandidateModeFlag.length+' flag-only files, '+base.sourceIDs+' reference IDs');
