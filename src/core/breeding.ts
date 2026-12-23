// Breeding in the Gene Pool: element odds, eggs, and hatching.
// The baby is rolled once, when the egg is laid, from a stored seed, so reloading can't change it.
import eggsJson from "../data/generated/eggs.json";
import namesJson from "../data/names.json";
import { effects, pay } from "./buildings";
import type { Balance, StatName, Stats } from "./data";
import { rollStats, zeroStats, type Dragon } from "./dragons";
import type { Elements } from "./elements";
import { dragonsAway } from "./expeditions";
import { habitats } from "./habitats";
import { Rng } from "./rng";
import type { GameState } from "./state";

export const DRAGON_NAMES: string[] = namesJson.names;

export interface Egg {
  id: number;
  parentIds: [number, number];
  parentElements: [string, string];
  /** What hatches. Its egg sprite shows the element; its stats stay hidden until it hatches. */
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

function topTier(elements: Elements, outcomes: Outcome[]): number {
  return Math.max(...outcomes.map((o) => elements.get(o.element).tier));
}

/**
 * Hatch time: the first egg of a kind you've never hatched takes hatchMinutesNew, a kind you already
 * have takes hatchMinutesRepeat. `speed` is the Hatchery's hatchSpeed in percent.
 */
export function hatchMs(isNew: boolean, balance: Balance, speed = 100): number {
  const minutes = isNew ? balance.breeding.hatchMinutesNew : balance.breeding.hatchMinutesRepeat;
  return Math.round(minutes * 60_000 * (speed / 100));
}

/** Gold it costs to lay an egg from this pair. */
export function breedCost(elements: Elements, outcomes: Outcome[], balance: Balance): number {
  return balance.breeding.goldCostBase + balance.breeding.goldCostPerTier * topTier(elements, outcomes);
}

export function isEggReady(egg: Egg, now: number): boolean {
  return now >= egg.hatchAt;
}

/** How many more dragons fit (eggs count as dragons). */
export function roomLeft(state: GameState): number {
  return effects(state).maxDragons - state.dragons.length - state.eggs.length;
}

/** Why this dragon can't breed right now, or null if it can. */
export function breedBlocker(state: GameState, dragon: Dragon, now: number): string | null {
  if (dragonsAway(state, now).has(dragon.id)) return "Out on an expedition";
  if (dragon.restUntil > now) return "Resting";
  return null;
}

/** Why breeding can't happen at all right now (full hatchery or no room), or null. */
export function hatcheryBlocker(state: GameState): string | null {
  const e = effects(state);
  if (state.eggs.length >= e.maxEggs) return `The Hatchery holds ${e.maxEggs} eggs. Hatch one first, or upgrade it.`;
  if (roomLeft(state) <= 0) return `Your Dragon Nest has room for ${e.maxDragons} dragons, eggs included. Upgrade it to keep more.`;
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
  const full = hatcheryBlocker(state);
  if (full) throw new BreedingError(full);

  const cfg = balance.breeding;
  const eff = effects(state);
  const rng = new Rng(seed);
  const outcomes = breedingOutcomes(elements, a.element, b.element, balance);
  const cost = breedCost(elements, outcomes, balance);
  if (state.gold < cost) throw new BreedingError(`Laying this egg costs ${cost} gold. You have ${Math.floor(state.gold)}.`);
  pay(state, { gold: cost });
  const element = rng.weighted(
    outcomes.map((o) => o.element),
    outcomes.map((o) => o.chance),
  );
  // Each generation rolls from a bigger pool of stat points, so bred lines get stronger.
  const generation = Math.max(a.generation, b.generation) + 1;
  const fresh = rollStats(rng, elements.affinity(element), balance, balance.stats.creationPoints + balance.stats.pointsPerGeneration * generation);
  const { minPerStat, maxPerStat } = balance.stats;
  const stats = zeroStats(balance);
  for (const s of balance.stats.names as StatName[]) {
    const avg = (a.stats[s] + b.stats[s]) / 2;
    stats[s] = Math.min(maxPerStat, Math.max(minPerStat, Math.round(cfg.inheritShare * avg + (1 - cfg.inheritShare) * fresh[s])));
  }
  const taken = new Set([...state.dragons, ...state.storage].map((d) => d.name));
  const free = DRAGON_NAMES.filter((n) => !taken.has(n));
  const egg: Egg = {
    id: state.nextEggId++,
    parentIds: [a.id, b.id],
    parentElements: [a.element, b.element],
    element,
    stats,
    generation,
    name: rng.pick(free.length ? free : DRAGON_NAMES),
    laidAt: now,
    hatchAt: now + hatchMs(!state.discovered.includes(element), balance, eff.hatchSpeed),
    seed,
  };
  state.eggs.push(egg);
  // Happy dragons bounce back sooner.
  const homes = habitats(state);
  for (const p of [a, b]) p.restUntil = now + eff.restMinutes * 60_000 * (homes.get(p.id)?.mood.restMultiplier ?? 1);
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

export const EGG_ART = new Set<string>(eggsJson);

/** Image for an element's egg (falls back to the plain egg). */
export function eggArt(element: string): string {
  return EGG_ART.has(element) ? `generated/eggs/${element}.png` : "art/fx/egg.png";
}
