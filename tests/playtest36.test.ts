import {describe,it,expect} from 'vitest';
import {createSave,decodeSave} from '../src/app/model';
import {achievementGlyphs} from '../src/ui/achievementIcon';
import {humanDate} from '../src/ui/dateTicket';
import {config} from '../src/content/catalog';
describe('P1-01 cosmetic compatibility and calendar keys',()=>{
 it('defaults old preferences without resetting any game or receipt',()=>{
  const save=createSave('old','2026-11-28T12:00:00Z','UTC','old');
  const expected=structuredClone(save);delete save.settings.avatarIndex;
  expect(decodeSave(save)).toEqual(expected);expect(decodeSave(save).settings.avatarIndex??0).toBe(0);
 });
 it('accepts all portraits and only repairs invalid cosmetic fields',()=>{
  const save=createSave('portrait','2026-11-28T12:00:00Z','UTC','portrait');
  for(let i=0;i<16;i++){const next=structuredClone(save);next.settings.avatarIndex=i;expect(decodeSave(next).settings.avatarIndex).toBe(i);}
  for(const bad of [-1,16,2.5,'3',null]){
   const next=structuredClone(save);Object.assign(next.settings,{avatarIndex:bad});
   expect(decodeSave(next)).toEqual(save);
  }
 });
 it('has a distinct owned glyph for every configured achievement',()=>{
  expect(Object.keys(achievementGlyphs).sort()).toEqual(config.achievements.map(b=>b.id).sort());
  expect(new Set(Object.values(achievementGlyphs)).size).toBe(12);
 });
 it('formats leap dates and year boundaries without local time reinterpretation',()=>{
  expect(humanDate('2024-02-29','ru')).toContain('29 февраля 2024');
  expect(humanDate('2026-12-31','en')).toBe('31 December 2026');
  expect(humanDate('2027-01-01','en')).toBe('1 January 2027');
 });
});
