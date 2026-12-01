import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

export const kitVisualRevision='29ddd2881b941575b163d13358757331f8cecc50';
const hashes={
  'visual-audit-check.mjs':'9046d9c5b565195b2243a4d03698100a295d8393f7b9d9698edfc73d0cc95825',
  'critical-actions-check.mjs':'fccbb32db9d0adf7b2f1e72b4bdd93b41ef0ed898e623fdeca2590187ef31aca',
};

export async function p4VisualEvidence(){
  const {P4_VISUAL_KIT:kit,P4_VISUAL_PROVENANCE:record}=process.env;
  assert.ok(kit&&record,'P4 requires the pinned visual tools and APK provenance');
  const provenance=JSON.parse(await readFile(record,'utf8'));
  assert.equal(provenance.kitVisualRevision,kitVisualRevision);
  const {candidate,baseline}=provenance;
  for(const sample of [candidate,baseline]){
    assert.match(sample.source,/^[a-f0-9]{40}$/);
    assert.match(sample.apkSha256,/^[a-f0-9]{64}$/);
    assert.ok(sample.web);
  }
  assert.notEqual(candidate.source,baseline.source);
  const modules=await Promise.all(Object.entries(hashes).map(async([name,hash])=>{
    const path=resolve(kit,'tools',name);
    assert.equal(createHash('sha256').update(await readFile(path)).digest('hex'),hash,name);
    return import(pathToFileURL(path));
  }));
  const [{inspectVisualAudit,assertKnownVisualFixes},{inspectInitialActions}]=modules;

  async function audit(page,cases){
    const results=await inspectVisualAudit(page,cases);
    assert.deepEqual(results.map(r=>r.id),cases.map(c=>c.id),'Each named audit must return an observation');
    return results;
  }
  function requireCandidate(rows){
    assert.ok(rows.length);
    for(const row of rows){
      assert.notEqual(row.status,'fail',JSON.stringify(row));
      if(row.status==='unknown'){
        assert.equal(row.kind,'text',JSON.stringify(row));
        assert.ok(row.unknown.length&&row.unknown.every(reason=>['complex-clip','contrast-not-simple'].includes(reason)),JSON.stringify(row));
      }
    }
  }
  function knownFixes(before,after,caseIds){
    const baselineSource=baseline.source+':'+baseline.apkSha256;
    const candidateSource=candidate.source+':'+candidate.apkSha256;
    assertKnownVisualFixes({source:baselineSource,errors:[],cases:before},{source:candidateSource,errors:[],cases:after},
      {baselineSource,candidateSource,caseIds});
  }
  return {candidate,baseline,provenance,audit,requireCandidate,knownFixes,inspectInitialActions};
}
