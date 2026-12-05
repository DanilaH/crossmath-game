import {describe,expect,it} from 'vitest';
import {decodeSave} from '../src/app/model';
import type {Save} from '../src/app/model';
import {SaveRepository} from '../src/app/saveRepository';
import {GameSession} from '../src/app/session';
import {advanceLeague,joinLeague,leagueEnabled,validateLeague} from '../src/meta/league';
import {leagueAliases,leagueAliasPools,leagueAliasVersion} from '../src/meta/leagueAliases';
import {leagueBackScreen,wonResultOrigin} from '../src/meta/leagueOrigin';
import baseline from '../docs/acceptance/playtest41/baseline-inputs.json';

const old=baseline.cases.find(item=>item.name==='rank-league-rare')!;
const weekMs=7*86_400_000;

describe('P4 #55 League roster and return context',()=>{
  it('keeps the 192 curated handles unique, bounded and visible in NFC',()=>{
    expect(leagueAliasPools.map(pool=>pool.length)).toEqual([60,68,32,32]);
    expect(leagueAliases.size).toBe(192);
    const segmenter=new Intl.Segmenter(undefined,{granularity:'grapheme'});
    const casefold=new Set<string>();
    for(const alias of leagueAliases){
      expect(alias).toBe(alias.normalize('NFC').trim());
      expect(alias).not.toMatch(/[\p{C}\p{Zl}\p{Zp}]/u);
      expect([...segmenter.segment(alias)].length).toBeLessThanOrEqual(16);
      casefold.add(alias.toLowerCase().normalize('NFC'));
    }
    expect(casefold.size).toBe(192);
  });

  it('keeps 52 weeks across eight profiles deterministic, mixed and disjoint from adjacent weeks',()=>{
    for(let profile=0;profile<8;profile++){
      let prior=new Set<string>();
      const mixes=new Set<string>();
      const id='qa55-'+profile;
      for(let week=0;week<52;week++){
        const now=new Date(Date.parse(old.now)+week*weekMs).toISOString();
        const state=joinLeague(undefined,id,'UTC',now)!;
        const active=state.active!,names=active.bots.map(b=>b.name[0]);
        expect(active.rosterVersion).toBe(leagueAliasVersion);
        expect(new Set(names).size).toBe(9);
        expect(new Set(active.bots.map(b=>b.avatar)).size).toBe(9);
        expect(active.bots.every(b=>b.name[0]===b.name[1])).toBe(true);
        expect(names.some(name=>prior.has(name))).toBe(false);
        const mix=leagueAliasPools.map(pool=>names.filter(n=>pool.includes(n)).length);
        expect(mix.every(count=>count>0)).toBe(true);
        mixes.add(mix.join(','));
        prior=new Set(names);
        expect(joinLeague(undefined,id,'UTC',now)).toEqual(state);
        validateLeague(JSON.parse(JSON.stringify(state)),{id,timeZone:'UTC'});
      }
      expect(mixes.size).toBeGreaterThan(8);
    }
  });

  it('loads the old planHash exactly and changes only new-week identities for the same schedule seed',()=>{
    const save=decodeSave(old.seed),state=save.league!,legacy=state.active!;
    expect(legacy.rosterVersion).toBeUndefined();
    expect(legacy.planHash).toBe(3452958599);
    const now=new Date(legacy.joinedAt).toISOString();
    const newPlan=joinLeague(undefined,save.profile.id,save.profile.timeZone,now)!.active!;
    expect(newPlan.id).toBe(legacy.id);
    expect(newPlan.seed).toBe(legacy.seed);
    expect(newPlan.policy).toEqual(legacy.policy);
    expect(newPlan.activityWindows).toEqual(legacy.activityWindows);
    expect(newPlan.bots.map(({name,...schedule})=>schedule)).toEqual(legacy.bots.map(({name,...schedule})=>schedule));
    const rollover=new Date(legacy.endAt).toISOString(),snapshot=JSON.stringify(legacy);
    advanceLeague(state,rollover);
    const history=structuredClone(state.history);
    const next=joinLeague(state,save.profile.id,save.profile.timeZone,rollover)!;
    expect(next.history).toEqual(history);
    expect(next.active?.rosterVersion).toBe(leagueAliasVersion);
    expect(JSON.stringify(legacy)).toBe(snapshot);
    advanceLeague(next,new Date(next.active!.endAt).toISOString());
    validateLeague(next,save.profile);
    expect(next.history.at(-1)?.rosterVersion).toBe(leagueAliasVersion);
  });

  it.runIf(leagueEnabled)('writes discovery and return identity together, survives cold leave, and discards stale context',async()=>{
    let rejectWrite=false,now=old.now,sequence=0;
    const storage=new Map<string,string>();
    const repo=new SaveRepository({
      getItem:async key=>storage.get(key)??null,
      setItem:async (key,value)=>{if(rejectWrite)throw Error('Injected storage failure');storage.set(key,value);},
      removeItem:async key=>{storage.delete(key);},
    },()=>decodeSave(old.seed));
    const session=new GameSession(await repo.load(),repo,()=>`qa55-${++sequence}`,()=>now);
    await session.command(old.last as Parameters<GameSession['command']>[0]);
    const won=structuredClone(session.state),origin=wonResultOrigin(won)!;
    expect(origin.resultId).toBe(won.result!.id);

    rejectWrite=true;
    await expect(session.openLeagueFromResult(origin,true)).rejects.toThrow();
    expect(session.state).toEqual(won);
    rejectWrite=false;
    expect(await session.openLeagueFromResult({...origin,attemptId:'unrelated'},true)).toBe(false);
    expect(await session.openLeagueFromResult(origin,true)).toBe(true);
    const restored=new GameSession(await repo.load(),repo,()=>`qa55-${++sequence}`,()=>now);
    expect(restored.state.meta.leagueResultReturn).toEqual(origin);
    expect(leagueBackScreen(restored.state)).toBe('play');
    expect(restored.state.meta.discovery?.seen).toContain('league');
    const stale:Save=structuredClone(restored.state);
    stale.meta.leagueResultReturn!.slot='free';
    const fallback=decodeSave(stale);
    expect(fallback.meta.leagueResultReturn).toBeUndefined();
    expect(leagueBackScreen(fallback)).toBe('profile');
    expect(fallback.result).toEqual(won.result);

    now=new Date(won.league!.active!.endAt).toISOString();
    await restored.restore();
    expect(leagueBackScreen(restored.state)).toBe('play');
    await restored.navigate(leagueBackScreen(restored.state));
    expect(restored.state.meta.leagueResultReturn).toBeUndefined();
    expect(restored.state.attempt).toEqual(won.attempt);
    expect(restored.state.result).toEqual(won.result);
    expect(restored.state.profile).toEqual(won.profile);
    expect(restored.state.ads).toEqual(won.ads);
    expect(restored.state.league!.history).toHaveLength(1);
    expect(restored.state.league!.history[0]!.points).toBe(won.result!.league!.toPoints);
  });
});
