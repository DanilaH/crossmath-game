export const raceTarget = 30;
export const raceFee = 20;
export const racePrizes = [50, 20, 0] as const;
export const raceUnlockWins = 15;
export const strengthNames = ['easy', 'comparable', 'strong', 'overwhelming'] as const;
export type RaceStrength = typeof strengthNames[number];

export interface RaceOpponent {
  alias: string;
  avatar: number;
  strength: RaceStrength;
  factor: number;
  burst: boolean;
  seed: number;
}
export interface RaceBoard {
  scores: [number, number, number];
  reached: [number, number, number];
  at: number;
  bots: [BotProgress, BotProgress];
}
interface BotProgress {
  rng: number;
  work: number;
  threshold: number;
  packet: number;
}
export const nextRaceRandom = (seed: number) => (Math.imul(seed, 1664525) + 1013904223) >>> 0;

function nextPacket(rng: number, burst: boolean, work = 0): BotProgress {
  const roll = nextRaceRandom(rng);
  const packet = burst ? 2 + roll % 2 : 1 + roll % 3;
  const next = nextRaceRandom(roll);
  return {rng: next, work, packet, threshold: packet * (880_000 + (next % 240_001))};
}
export function initialRaceBoard(at: number, opponents: readonly [RaceOpponent, RaceOpponent]): RaceBoard {
  return {at, scores: [0, 0, 0], reached: [at, at, at],
    bots: [nextPacket(opponents[0].seed, opponents[0].burst), nextPacket(opponents[1].seed, opponents[1].burst)]};
}
export function raceOrder({scores, reached}: Pick<RaceBoard, 'scores' | 'reached'>): number[] {
  return [0, 1, 2].sort((a, b) => scores[b]! - scores[a]! || reached[a]! - reached[b]! || a - b);
}
export function advanceRaceBoard(board: RaceBoard, to: number, playerStars: number, pace: number,
  opponents: readonly [RaceOpponent, RaceOpponent]): RaceBoard {
  if (board.scores.includes(raceTarget) || to < board.at) return board;
  const next = structuredClone(board);
  const rates = opponents.map(bot => Math.max(1, Math.round(pace * bot.factor * 1_000_000 / 60_000)));
  const add = (i: number, stars: number) => {
    next.scores[i] = Math.min(raceTarget, next.scores[i]! + stars);
    next.reached[i] = next.at;
  };
  while (true) {
    const due = next.bots.map((bot, i) => next.at + Math.ceil((bot.threshold - bot.work) / rates[i]!));
    const at = Math.min(to, ...due);
    next.bots.forEach((bot, i) => bot.work += (at - next.at) * rates[i]!);
    next.at = at;
    for (const i of [0, 1] as const) {
      const bot = next.bots[i];
      if (due[i] !== at) continue;
      add(i + 1, bot.packet);
      next.bots[i] = nextPacket(bot.rng, opponents[i].burst, bot.work - bot.threshold);
    }
    if (at === to && playerStars > 0) add(0, playerStars);
    if (at === to || next.scores.includes(raceTarget)) return next;
  }
}
