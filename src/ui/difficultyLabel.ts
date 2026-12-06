import type {Difficulty} from '../core/types';
import type {Language} from './locale';

const labels:Record<Difficulty,readonly [string,string]>={
  easy:['Лёгкий','Easy'],standard:['Обычный','Normal'],hard:['Сложный','Hard'],expert:['Очень сложный','Expert'],
};
export function difficultyLabel(difficulty:Difficulty,language:Language):string {
  return labels[difficulty][language==='ru'?0:1];
}
