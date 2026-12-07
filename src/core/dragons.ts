// Dragon records and stat generation.
import type { Balance, StatName, Stats } from "./data";
import type { Elements } from "./elements";
import type { Rng } from "./rng";

export interface Dragon {
  id: number;
  name: string;
  element: string;
  stats: Stats;
  /** Feeding progress towards the next point in each stat. */
  statXp: Stats;
  parentIds: number[];
  generation: number;
  bornAt: number; // game-clock ms
  /** The dragon can breed again from this time (game-clock ms). */
  restUntil: number;
}

/**
 * Spread `points` across the five stats: every stat starts at the minimum, then each
 * remaining point lands on a stat with probability proportional to the element's affinity.
 */
export function rollStats(rng: Rng, weights: Stats, balance: Balance, points = balance.stats.creationPoints): Stats {
  const names = balance.stats.names as StatName[];
  const { minPerStat, maxPerStat } = balance.stats;
  const stats = Object.fromEntries(names.map((s) => [s, minPerStat])) as Stats;
  let left = points - minPerStat * names.length;
  while (left > 0) {
    const open = names.filter((s) => stats[s] < maxPerStat);
    if (!open.length) break;
    stats[rng.weighted(open, open.map((s) => weights[s]))] += 1;
    left--;
  }
  return stats;
}

export function createStarterDragon(
  id: number,
  name: string,
  element: string,
  rng: Rng,
  elements: Elements,
  balance: Balance,
  now: number,
): Dragon {
  return {
    id,
    name,
    element,
    stats: rollStats(rng, elements.affinity(element), balance),
    statXp: zeroStats(balance),
    parentIds: [],
    generation: 0,
    bornAt: now,
    restUntil: 0,
  };
}

export function zeroStats(balance: Balance): Stats {
  return Object.fromEntries((balance.stats.names as StatName[]).map((s) => [s, 0])) as Stats;
}
