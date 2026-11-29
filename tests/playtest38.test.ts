import {describe,it,expect} from 'vitest';
import {createSave,decodeSave} from '../src/app/model';
import {feedbackEligibility} from '../src/ui/feedback';
import manifest from '../tools/audio38/manifest.json';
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
 it('ships exact licensed, bounded PCM samples and two alternatives in all four categories',()=>{
  let bytes=0;
  for(const clip of manifest.clips){const file=readFileSync(clip.path);expect(createHash('sha256').update(file).digest('hex')).toBe(clip.sha256);expect(file.subarray(0,4).toString()).toBe('RIFF');if(!clip.audition)bytes+=file.length;}
  expect(bytes).toBe(manifest.runtimeBytes);expect(bytes).toBeLessThanOrEqual(500*1024);expect(manifest.conservativeFourVoicePeakDbFS).toBeLessThan(-1);
  for(const category of ['wood','ui','right','win'])for(const alternative of ['A','B'])expect(manifest.clips.some(c=>c.key===category+'-'+alternative&&c.audition)).toBe(true);
  for(const source of manifest.sources)expect(createHash('sha256').update(readFileSync(source.file)).digest('hex')).toBe(source.originalSha256);
 });
});
