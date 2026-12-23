// The shop: generation-0 eggs of discovered elements, so a lost line can always be started again.
import { DRAGON_NAMES, hatcheryBlocker, hatchMs, type Egg } from "./breeding";
import { effects, pay } from "./buildings";
import type { Balance } from "./data";
import { rollStats } from "./dragons";
import type { Elements } from "./elements";
import { Rng } from "./rng";
import type { GameState } from "./state";

export class ShopError extends Error {}

export function eggPrice(element: string, elements: Elements, balance: Balance): number {
  return balance.shop.eggBase + balance.shop.eggPerTier * elements.get(element).tier;
}

/** Why an egg can't be bought right now, or null if it can. */
export function buyEggBlocker(state: GameState, element: string, elements: Elements, balance: Balance): string | null {
  if (!state.discovered.includes(element)) return "Discover that element first.";
  const full = hatcheryBlocker(state);
  if (full) return full;
  const price = eggPrice(element, elements, balance);
  if (state.gold < price) return `That egg costs ${price} gold. You have ${Math.floor(state.gold)}.`;
  return null;
}

export function buyEgg(state: GameState, element: string, now: number, seed: number, elements: Elements, balance: Balance): Egg {
  const why = buyEggBlocker(state, element, elements, balance);
  if (why) throw new ShopError(why);
  pay(state, { gold: eggPrice(element, elements, balance) });
  const rng = new Rng(seed);
  const taken = new Set([...state.dragons, ...state.storage].map((d) => d.name));
  const free = DRAGON_NAMES.filter((n) => !taken.has(n));
  const egg: Egg = {
    id: state.nextEggId++,
    parentIds: [0, 0],
    parentElements: [element, element],
    element,
    stats: rollStats(rng, elements.affinity(element), balance, balance.stats.creationPoints),
    generation: 0,
    name: rng.pick(free.length ? free : DRAGON_NAMES),
    laidAt: now,
    hatchAt: now + hatchMs(false, balance, effects(state).hatchSpeed),
    seed,
  };
  state.eggs.push(egg);
  return egg;
}
