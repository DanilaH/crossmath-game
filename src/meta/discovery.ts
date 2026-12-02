import type {Save} from '../app/model';
import {raceUnlocked} from './starRace';
import {product} from '../product/releaseProfile';
import {config} from '../content/catalog';

export const discoveryKeys=['free','daily','goals','league','workshop','race'] as const;
export type DiscoveryKey=typeof discoveryKeys[number];
export interface DiscoveryState {version:1;seen:DiscoveryKey[]}

export function discoveryAvailable(save:Save,key:DiscoveryKey):boolean{
  const wins=save.profile.solvedIds.length;
  switch(key){
    case 'free':return wins>=config.unlockProposal.freePlayAfterNewWins;
    case 'daily':return wins>=config.unlockProposal.dailyAfterNewWins;
    case 'goals':return !!save.meta.quests;
    case 'league':return !save.leagueQuarantine&&Boolean(save.result?.league||save.league?.active);
    case 'race':return product.candidate&&raceUnlocked(save);
    case 'workshop':return save.profile.fragments>=config.collection.fragmentsPerCard;
  }
}
