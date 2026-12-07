// Breeding in the Gene Pool: element odds, eggs, and hatching.
// The baby is rolled once, when the egg is laid, from a stored seed, so reloading can't change it.
import namesJson from "../data/names.json";
import type { Balance, StatName, Stats } from "./data";
import { rollStats, zeroStats, type Dragon } from "./dragons";
import type { Elements } from "./elements";
import { dragonsAway } from "./expeditions";
import { Rng } from "./rng";
import type { GameState } from "./state";

export const DRAGON_NAMES: string[] = namesJson.names;

export interface Egg {
  id: number;
  parentIds: [number, number];
  parentElements: [string, string];
  /** What hatches. Hidden from the player until it does. */
  element: string;
  stats: Stats;
  generation: number;
  name: string;
  laidAt: number;
  hatchAt: number;
  seed: number;
}

export interface Outcome {
  element: string;
  chance: number;
}

export class BreedingError extends Error {}

/** Possible babies of two elements, with their chances. Order: parent A, parent B, combined. */
export function breedingOutcomes(elements: Elements, a: string, b: string, balance: Balance): Outcome[] {
  const cfg = balance.breeding;
  if (a === b) return [{ element: a, chance: 1 }];
  const combined = elements.combine(a, b);
  if (combined)
    return [
      { element: a, chance: cfg.recipe.parentA },
      { element: b, chance: cfg.recipe.parentB },
      { element: combined, chance: cfg.recipe.combined },
    ];
  return [
    { element: a, chance: cfg.noRecipe.parentA },
    { element: b, chance: cfg.noRecipe.parentB },
  ];
}

/** Hatch time depends only on the pair (the highest tier it could make), so it gives nothing away. */
export function hatchMs(elements: Elements, outcomes: Outcome[], balance: Balance): number {
  const tier = Math.max(...outcomes.map((o) => elements.get(o.element).tier));
  return (balance.breeding.hatchMinutesBase + balance.breeding.hatchMinutesPerTier * tier) * 60_000;
}

export function isEggReady(egg: Egg, now: number): boolean {
  return now >= egg.hatchAt;
}

/** How many more dragons fit (eggs count as dragons). */
export function roomLeft(state: GameState, balance: Balance): number {
  return balance.breeding.maxDragons - state.dragons.length - state.eggs.length;
}

/** Why this dragon can't breed right now, or null if it can. */
export function breedBlocker(state: GameState, dragon: Dragon, now: number): string | null {
  if (dragonsAway(state, now).has(dragon.id)) return "Out on an expedition";
  if (dragon.restUntil > now) return "Resting";
  return null;
}

/** Why breeding can't happen at all right now (full hatchery or no room), or null. */
export function hatcheryBlocker(state: GameState, balance: Balance): string | null {
  if (state.eggs.length >= balance.breeding.maxEggs) return `The nest holds ${balance.breeding.maxEggs} eggs. Hatch one first.`;
  if (roomLeft(state, balance) <= 0) return `Your hatchery has room for ${balance.breeding.maxDragons} dragons, eggs included.`;
  return null;
}

export function breed(
  state: GameState,
  aId: number,
  bId: number,
  now: number,
  seed: number,
  elements: Elements,
  balance: Balance,
): Egg {
  if (aId === bId) throw new BreedingError("Pick two different dragons.");
  const a = state.dragons.find((d) => d.id === aId);
  const b = state.dragons.find((d) => d.id === bId);
  if (!a || !b) throw new BreedingError("That dragon isn't here.");
  for (const d of [a, b]) {
    const why = breedBlocker(state, d, now);
    if (why) throw new BreedingError(`${d.name} can't breed right now (${why.toLowerCase()}).`);
  }
  const full = hatcheryBlocker(state, balance);
  if (full) throw new BreedingError(full);

  const cfg = balance.breeding;
  const rng = new Rng(seed);
  const outcomes = breedingOutcomes(elements, a.element, b.element, balance);
  const element = rng.weighted(
    outcomes.map((o) => o.element),
    outcomes.map((o) => o.chance),
  );
  const fresh = rollStats(rng, elements.affinity(element), balance);
  const { minPerStat, maxPerStat } = balance.stats;
  const stats = zeroStats(balance);
  for (const s of balance.stats.names as StatName[]) {
    const avg = (a.stats[s] + b.stats[s]) / 2;
    stats[s] = Math.min(maxPerStat, Math.max(minPerStat, Math.round(cfg.inheritShare * avg + (1 - cfg.inheritShare) * fresh[s])));
  }
  const taken = new Set(state.dragons.map((d) => d.name));
  const free = DRAGON_NAMES.filter((n) => !taken.has(n));
  const egg: Egg = {
    id: state.nextEggId++,
    parentIds: [a.id, b.id],
    parentElements: [a.element, b.element],
    element,
    stats,
    generation: Math.max(a.generation, b.generation) + 1,
    name: rng.pick(free.length ? free : DRAGON_NAMES),
    laidAt: now,
    hatchAt: now + hatchMs(elements, outcomes, balance),
    seed,
  };
  state.eggs.push(egg);
  const rest = now + cfg.restMinutes * 60_000;
  a.restUntil = rest;
  b.restUntil = rest;
  return egg;
}

export interface Hatched {
  dragon: Dragon;
  /** True if this is the first dragon of its element. */
  discovered: boolean;
}

export function hatchEgg(state: GameState, eggId: number, name: string, now: number, balance: Balance): Hatched {
  const idx = state.eggs.findIndex((e) => e.id === eggId);
  if (idx < 0) throw new BreedingError("That egg has already hatched.");
  const egg = state.eggs[idx];
  if (!isEggReady(egg, now)) throw new BreedingError("The egg isn't ready yet.");
  const clean = name.trim().slice(0, balance.stats.nameMaxLength) || egg.name;
  const dragon: Dragon = {
    id: state.nextDragonId++,
    name: clean,
    element: egg.element,
    stats: { ...egg.stats },
    statXp: zeroStats(balance),
    parentIds: [...egg.parentIds],
    generation: egg.generation,
    bornAt: now,
    restUntil: 0,
  };
  state.eggs.splice(idx, 1);
  state.dragons.push(dragon);
  const discovered = !state.discovered.includes(egg.element);
  if (discovered) state.discovered.push(egg.element);
  return { dragon, discovered };
}
