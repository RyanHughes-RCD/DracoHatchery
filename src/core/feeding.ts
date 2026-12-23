// Feeding dragons to raise their stats.
import type { Balance, StatName } from "./data";
import type { Dragon } from "./dragons";
import { item } from "./items";
import { dragonsAway } from "./expeditions";
import type { GameState } from "./state";

export class FeedError extends Error {}

/** XP needed to raise a stat from `value` to `value + 1`. */
export function xpToNext(value: number, balance: Balance): number {
  const f = balance.feeding;
  return Math.round(f.xpBase * Math.pow(f.xpGrowth, value - 1));
}

/** XP one piece of this food gives when feeding this stat. */
export function nutritionFor(itemId: string, stat: StatName, balance: Balance): number {
  const it = item(itemId);
  if (it.category !== "food" || !it.nutrition) return 0;
  return it.bonusStat === stat ? Math.round(it.nutrition * balance.feeding.bonusMultiplier) : it.nutrition;
}

export interface FeedResult {
  stat: StatName;
  eaten: number;
  gained: number; // stat points gained
  value: number; // new stat value
  maxed: boolean;
}

/** Feed up to `count` of a food to one stat. Stops early if the stat hits its cap. */
export function feed(state: GameState, dragonId: number, stat: StatName, itemId: string, count: number, balance: Balance, now = 0): FeedResult {
  const dragon = state.dragons.find((d) => d.id === dragonId);
  if (!dragon) throw new FeedError("That dragon isn't here.");
  if (dragonsAway(state, now).has(dragonId)) throw new FeedError(`${dragon.name} is out on an expedition.`);
  const xpEach = nutritionFor(itemId, stat, balance);
  if (xpEach <= 0) throw new FeedError("Dragons can't eat that.");
  const have = state.inventory[itemId] ?? 0;
  if (have <= 0) throw new FeedError(`You have no ${item(itemId).name}.`);
  const max = balance.stats.maxPerStat;
  if (dragon.stats[stat] >= max) throw new FeedError(`${dragon.name}'s ${stat} is already at the maximum.`);

  const before = dragon.stats[stat];
  let eaten = 0;
  while (eaten < Math.min(count, have) && dragon.stats[stat] < max) {
    eaten++;
    addXp(dragon, stat, xpEach, balance);
  }
  state.inventory[itemId] = have - eaten;
  if (state.inventory[itemId] <= 0) delete state.inventory[itemId];
  return { stat, eaten, gained: dragon.stats[stat] - before, value: dragon.stats[stat], maxed: dragon.stats[stat] >= max };
}

function addXp(dragon: Dragon, stat: StatName, xp: number, balance: Balance): void {
  const max = balance.stats.maxPerStat;
  dragon.statXp[stat] += xp;
  while (dragon.stats[stat] < max && dragon.statXp[stat] >= xpToNext(dragon.stats[stat], balance)) {
    dragon.statXp[stat] -= xpToNext(dragon.stats[stat], balance);
    dragon.stats[stat] += 1;
  }
  if (dragon.stats[stat] >= max) dragon.statXp[stat] = 0;
}

export function renameDragon(state: GameState, dragonId: number, name: string, balance: Balance): string {
  const clean = name.replace(/\s+/g, " ").trim();
  if (!clean) throw new FeedError("Names can't be empty.");
  if (clean.length > balance.stats.nameMaxLength) throw new FeedError(`Names can be at most ${balance.stats.nameMaxLength} letters.`);
  const d = state.dragons.find((x) => x.id === dragonId) ?? state.storage.find((x) => x.id === dragonId);
  if (!d) throw new FeedError("That dragon isn't here.");
  d.name = clean;
  return clean;
}
