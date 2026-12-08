import assert from 'node:assert/strict';
import {appendFileSync} from 'node:fs';
const needs=JSON.parse(process.env.JOB_RESULTS??'{}'),expected=process.argv.slice(2);
const lines=['| Job | Result |','| --- | --- |',...expected.map(name=>'| '+name+' | '+(needs[name]?.result??'MISSING')+' |')];
if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
assert.deepEqual(Object.keys(needs).sort(),expected.sort(),'Unexpected or missing dependency');
for(const name of expected)assert.equal(needs[name]?.result,'success',name+' must succeed, not skip or cancel');
