import {describe,it,expect} from 'vitest';
import {createSave,decodeSave} from '../src/app/model';
import {feedbackEligibility} from '../src/ui/feedback';
import historical from '../tools/audio38/manifest.json';
import a from '../tools/audio50/manifest-a.json';
import b from '../tools/audio50/manifest-b.json';
import provenance from '../tools/audio50/sources.json';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
describe('PT38 sampled feedback contracts',()=>{
 it('enables only genuinely new profiles and preserves all saved combinations',()=>{
  const seed=createSave('pt38','2026-11-29T12:00:00Z','UTC','first');expect(seed.settings).toMatchObject({sound:true,vibration:true});
  for(const sound of [false,true])for(const vibration of [false,true]){const s=structuredClone(seed);Object.assign(s.settings,{sound,vibration});expect(decodeSave(s).settings).toEqual(s.settings);}
 });
 it('retains legitimate dialog UI while additive hard blockers silence both channels',()=>{
  expect(feedbackEligibility([])).toEqual({ui:true,gameplay:true});
  for(const reason of ['user','modal','navigation','replace'])expect(feedbackEligibility([reason])).toEqual({ui:true,gameplay:false});
  for(const reason of ['native-background','document-hidden','window-blur','ad','disposed','unknown'])expect(feedbackEligibility(['user',reason])).toEqual({ui:false,gameplay:false});
 });
 it('ships licensed bounded PCM and records both complete physical palettes',()=>{
  let bytes=0;
  expect(a.samples.map(clip=>clip.file)).toEqual(b.samples.map(clip=>clip.file));
  for(const clip of a.samples){
   const file=readFileSync('public/audio/'+clip.file);
   expect(createHash('sha256').update(file).digest('hex')).toBe(clip.sha256);
   expect(file.subarray(0,4).toString()).toBe('RIFF');
   expect(file.readUInt32LE(24)).toBe(22050);
   expect(clip.peakDbFS).toBeLessThan(-1);
   bytes+=file.length;
  }
  expect(bytes).toBeLessThanOrEqual(500*1024);
  for(const source of Object.values(provenance))expect(source.license).toBe('CC0-1.0');
  for(const source of historical.sources)expect(createHash('sha256').update(readFileSync(source.file)).digest('hex')).toBe(source.originalSha256);
 });
});
