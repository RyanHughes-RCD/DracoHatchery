// Refining: stations turn raw loot into planks, ingots, cut gems, leather, trinkets and dishes.
// Jobs are plain data in the save plus a finish time on the game clock; outputs land in the
// inventory when the time is up.
import refiningJson from "../data/refining.json";
import { building, BuildError, levelOf, maxLevel } from "./buildings";
import { item, type Rarity } from "./items";
import type { GameState } from "./state";

export interface Recipe {
  id: string;
  station: string;
  inputs: Record<string, number>;
  outputs: Record<string, number>;
  /** The rarest item in the recipe. Decides the station level it needs and how long it takes. */
  tier: Rarity;
}

export interface StationLevel {
  slots: number;
  /** Time per item as a % of the base time. */
  speed: number;
}

export interface RefineJob {
  id: number;
  station: string;
  recipe: string;
  count: number;
  startAt: number;
  doneAt: number;
}

const json = refiningJson as unknown as {
  tierLevel: Record<Rarity, number>;
  secondsPerCraft: Record<Rarity, number>;
  maxBatch: number;
  stations: Record<string, { levels: (StationLevel | null)[] }>;
  recipes: Recipe[];
};

export const RECIPES: Recipe[] = json.recipes;
export const STATION_IDS = Object.keys(json.stations);
export const MAX_BATCH = json.maxBatch;
export const TIER_LEVEL = json.tierLevel;

export function recipe(id: string): Recipe {
  const r = RECIPES.find((x) => x.id === id);
  if (!r) throw new Error(`Unknown recipe "${id}"`);
  return r;
}

export function isStation(buildingId: string): boolean {
  return buildingId in json.stations;
}

export function recipesFor(station: string): Recipe[] {
  return RECIPES.filter((r) => r.station === station);
}

/** Slots and speed at a level (level 0 = not built: no slots). */
export function stationLevel(station: string, level: number): StationLevel {
  return json.stations[station]?.levels[level] ?? { slots: 0, speed: 100 };
}

export function stationStats(state: GameState, station: string): StationLevel {
  return stationLevel(station, levelOf(state, station));
}

/** Station level a recipe needs. */
export function recipeLevel(r: Recipe): number {
  return json.tierLevel[r.tier];
}

/** Milliseconds to make `count` of a recipe at a station level. */
export function craftMs(r: Recipe, count: number, level: number): number {
  const speed = stationLevel(r.station, Math.max(1, level)).speed;
  return Math.round(json.secondsPerCraft[r.tier] * 1000 * count * (speed / 100));
}

export function jobsAt(state: GameState, station: string): RefineJob[] {
  return state.refining.filter((j) => j.station === station);
}

/** How many of a recipe the inventory can pay for (capped at the batch limit). */
export function maxCraftable(state: GameState, r: Recipe): number {
  let n = MAX_BATCH;
  for (const [id, q] of Object.entries(r.inputs)) n = Math.min(n, Math.floor((state.inventory[id] ?? 0) / q));
  return Math.max(0, n);
}

/** Why a recipe can't start right now, or null. */
export function refineBlocker(state: GameState, r: Recipe, count = 1): string | null {
  const level = levelOf(state, r.station);
  const name = building(r.station).name;
  if (level === 0) return `Build the ${name} first.`;
  if (level < recipeLevel(r)) return `Needs ${name} level ${recipeLevel(r)}.`;
  if (jobsAt(state, r.station).length >= stationStats(state, r.station).slots)
    return level < maxLevel(building(r.station)) ? "Every slot is busy. Upgrade for more." : "Every slot is busy.";
  if (count < 1 || maxCraftable(state, r) < count) return "Not enough materials.";
  return null;
}

/** Start a job: pays the inputs now; the outputs arrive when it's done. */
export function startRefine(state: GameState, recipeId: string, count: number, now: number): RefineJob {
  const r = recipe(recipeId);
  const n = Math.min(Math.floor(count), MAX_BATCH);
  const why = refineBlocker(state, r, n);
  if (why) throw new BuildError(why);
  for (const [id, q] of Object.entries(r.inputs)) {
    state.inventory[id] -= q * n;
    if (state.inventory[id] <= 0) delete state.inventory[id];
  }
  const job: RefineJob = { id: state.nextRefineId++, station: r.station, recipe: r.id, count: n, startAt: now, doneAt: now + craftMs(r, n, levelOf(state, r.station)) };
  state.refining.push(job);
  return job;
}

/** What a job gives when it's done. */
export function jobOutputs(job: RefineJob): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, q] of Object.entries(recipe(job.recipe).outputs)) out[id] = q * job.count;
  return out;
}

/** Finish every job whose time is up. Returns what finished. */
export function completeRefining(state: GameState, now: number): RefineJob[] {
  const done = state.refining.filter((j) => j.doneAt <= now).sort((a, b) => a.doneAt - b.doneAt);
  for (const j of done) for (const [id, n] of Object.entries(jobOutputs(j))) state.inventory[id] = (state.inventory[id] ?? 0) + n;
  state.refining = state.refining.filter((j) => j.doneAt > now);
  return done;
}

/** "3 Green Wood Plank" style text for a set of items. */
export function itemsText(items: Record<string, number>): string {
  return Object.entries(items)
    .map(([id, n]) => `${n} ${item(id).name}`)
    .join(", ");
}

/** Raw items the player holds that this station refines (for badges and hints). */
export function hasWorkFor(state: GameState, station: string): boolean {
  return levelOf(state, station) > 0 && recipesFor(station).some((r) => recipeLevel(r) <= levelOf(state, station) && maxCraftable(state, r) > 0);
}
