// Base buildings, their upgrades, unlocking islands and decorations.
// Everything here is plain data in the save plus timers on the game clock.
import buildingsJson from "../data/buildings.json";
import decorationArtJson from "../data/generated/decoration-art.json";
import buildingArtJson from "../data/generated/building-art.json";
import decorationShadowsJson from "../data/generated/decoration-shadows.json";
import type { GameData } from "./data";
import { item } from "./items";
import { islandDef, ISLANDS, neighbours, type IslandMap } from "./map";
import type { GameState } from "./state";

export interface Cost {
  gold?: number;
  items?: Record<string, number>;
}

export interface Effects {
  restMinutes: number;
  maxEggs: number;
  hatchSpeed: number;
  maxDragons: number;
  goldPerHour: number;
  goldCap: number;
  offlineHours: number;
  maxActive: number;
  maxParty: number;
  lengths: string[];
}
export type EffectKey = keyof Effects;

export interface LevelDef {
  cost?: Cost;
  minutes?: number;
  effects: Partial<Effects>;
}

export interface BuildingDef {
  id: string;
  name: string;
  description: string;
  /** Island that has to be unlocked before it can be built (it can then go on any island you own). */
  island: string;
  /** Where a building you start with stands in a new game: its top corner in tiles from that island's middle tile. */
  lot?: [number, number];
  startLevel: number;
  action?: "breed" | "nest" | "explore" | "bag" | "refine";
  /** levels[n] = level n; null where the building can't be at that level. */
  levels: (LevelDef | null)[];
}

export interface DecorationDef {
  id: string;
  name: string;
  /** Build menu section: decor, tree or magic. */
  group: "decor" | "tree" | "magic";
  cost: Cost;
  goldPerHour: number;
  /** Island biomes whose dragons love it (habitats.json). */
  biomes: string[];
}

export type Build =
  | { id: number; kind: "building"; building: string; toLevel: number; startAt: number; doneAt: number }
  | { id: number; kind: "island"; island: string; startAt: number; doneAt: number };

export interface Decoration {
  id: number;
  type: string;
  /** Tile it stands on, or null while it's put away. */
  tile: [number, number] | null;
}

export class BuildError extends Error {}

const json = buildingsJson as unknown as {
  builders: number;
  effectLabels: Record<EffectKey, { label: string; unit: string }>;
  buildings: Record<string, Omit<BuildingDef, "id">>;
  decorations: Record<string, Omit<DecorationDef, "id">>;
};

export const BUILDERS = json.builders;
export const EFFECT_LABELS = json.effectLabels;
export const BUILDINGS: BuildingDef[] = Object.entries(json.buildings).map(([id, b]) => ({ id, ...b }));
export const DECORATIONS: DecorationDef[] = Object.entries(json.decorations).map(([id, d]) => ({ id, ...d }));

export function building(id: string): BuildingDef {
  const b = BUILDINGS.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown building "${id}"`);
  return b;
}

const SHEET_DECORATIONS = new Set<string>(decorationArtJson);
const SHEET_BUILDINGS = new Set<string>(buildingArtJson);

/** Image for a building at a level (0 = empty lot; also "construction"): drawn art, else the placeholder. */
export function buildingArt(id: string, level?: number): string {
  const name = level === undefined ? id : level === 0 ? "lot" : `${id}_${level}`;
  return SHEET_BUILDINGS.has(name) ? `generated/buildings/${name}.png` : `art/buildings/${name}.png`;
}

/** The shadow a building's art casts (made by scripts/build-buildings.mjs), if it has drawn art. */
export function buildingShadowArt(id: string, level?: number): string | null {
  const name = level === undefined ? id : level === 0 ? "lot" : `${id}_${level}`;
  return SHEET_BUILDINGS.has(name) ? `generated/buildings/${name}_shadow.png` : null;
}

/** Image for a decoration: drawn art from assets-source/decorations, else the placeholder. */
/** The shadow an upright decoration casts (made by scripts/build-decorations.mjs). */
const DECORATION_SHADOWS = new Set<string>(decorationShadowsJson);
export function decorationShadowArt(id: string): string | null {
  return DECORATION_SHADOWS.has(id) ? `generated/decorations/${id}_shadow.png` : null;
}

export function decorationArt(id: string): string {
  return SHEET_DECORATIONS.has(id) ? `generated/decorations/${id}.png` : `art/decorations/${id}.png`;
}

export function decoration(id: string): DecorationDef {
  const d = DECORATIONS.find((x) => x.id === id);
  if (!d) throw new Error(`Unknown decoration "${id}"`);
  return d;
}

export function maxLevel(b: BuildingDef): number {
  return b.levels.length - 1;
}

export function startBuildingLevels(): Record<string, number> {
  return Object.fromEntries(BUILDINGS.map((b) => [b.id, b.startLevel]));
}

export function levelOf(state: GameState, id: string): number {
  return state.buildings[id] ?? building(id).startLevel;
}

/** Effects of one building at a level: each level's effects on top of the levels below. */
export function buildingEffects(b: BuildingDef, level: number): Partial<Effects> {
  const out: Partial<Effects> = {};
  for (let l = 0; l <= level; l++) Object.assign(out, b.levels[l]?.effects ?? {});
  return out;
}

/** Everything the buildings currently allow, merged into one object. */
export function effects(state: GameState): Effects {
  const out: Partial<Effects> = {};
  for (const b of BUILDINGS) Object.assign(out, buildingEffects(b, levelOf(state, b.id)));
  return out as Effects;
}

// ------------------------------------------------------------------ spots and tiles

/** The 2x2 footprint whose top corner is (x, y). */
export function footprint(x: number, y: number): [number, number][] {
  return [
    [x, y],
    [x + 1, y],
    [x, y + 1],
    [x + 1, y + 1],
  ];
}

/** Where a building you start with stands in a new game (absolute top tile), or null. */
export function startSpot(b: BuildingDef): [number, number] | null {
  if (!b.lot || b.startLevel < 1) return null;
  const [ax, ay] = islandDef(b.island).anchor;
  return [ax + b.lot[0], ay + b.lot[1]];
}

export function startBuildingSpots(): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const b of BUILDINGS) {
    const t = startSpot(b);
    if (t) out[b.id] = t;
  }
  return out;
}

/** Top corner tile of a building's footprint, or null until the player has placed it. */
export function spotOf(state: GameState, id: string): [number, number] | null {
  return state.buildingSpots[id] ?? null;
}

/** A building can be built once the island it needs is unlocked. */
export function buildingUnlocked(state: GameState, b: BuildingDef): boolean {
  return state.islands.includes(b.island);
}

/** Tiles taken by placed buildings and decorations, leaving out one building (when moving it). */
export function occupiedTiles(state: GameState, _data?: GameData, except?: string): Set<string> {
  const out = new Set<string>();
  for (const [id, t] of Object.entries(state.buildingSpots)) if (id !== except && t) for (const [x, y] of footprint(t[0], t[1])) out.add(`${x},${y}`);
  for (const d of state.decorations) if (d.tile) out.add(`${d.tile[0]},${d.tile[1]}`);
  return out;
}

/** Can building `id` stand with its top corner at (x, y)? All four tiles open ground on your islands. */
export function canPlaceBuilding(state: GameState, map: IslandMap, id: string, x: number, y: number): boolean {
  const taken = occupiedTiles(state, undefined, id);
  return footprint(x, y).every(([tx, ty]) => {
    const t = map.tile(tx, ty);
    return !!t && !t.object && !taken.has(`${tx},${ty}`);
  });
}

const NO_ROOM = "It doesn't fit there. Pick an open 2x2 patch on one of your islands.";

/** Move a building (or give an unplaced one its spot). */
export function placeBuilding(state: GameState, id: string, x: number, y: number, map: IslandMap): void {
  if (!canPlaceBuilding(state, map, id, x, y)) throw new BuildError(NO_ROOM);
  state.buildingSpots[id] = [x, y];
}

// ------------------------------------------------------------------ costs

export function canAfford(state: GameState, cost: Cost): boolean {
  if ((cost.gold ?? 0) > state.gold + 1e-9) return false;
  return Object.entries(cost.items ?? {}).every(([id, n]) => (state.inventory[id] ?? 0) >= n);
}

/** What's missing, as text ("40 gold, 3 Pine Log"), or null. */
export function shortfall(state: GameState, cost: Cost): string | null {
  const parts: string[] = [];
  const g = (cost.gold ?? 0) - Math.floor(state.gold);
  if (g > 0) parts.push(`${g} gold`);
  for (const [id, n] of Object.entries(cost.items ?? {})) {
    const lack = n - (state.inventory[id] ?? 0);
    if (lack > 0) parts.push(`${lack} ${item(id).name}`);
  }
  return parts.length ? parts.join(", ") : null;
}

export function pay(state: GameState, cost: Cost): void {
  const missing = shortfall(state, cost);
  if (missing) throw new BuildError(`You need ${missing} more.`);
  state.gold -= cost.gold ?? 0;
  for (const [id, n] of Object.entries(cost.items ?? {})) {
    state.inventory[id] -= n;
    if (state.inventory[id] <= 0) delete state.inventory[id];
  }
}

// ------------------------------------------------------------------ builds

export function builderFree(state: GameState): boolean {
  return state.builds.length < BUILDERS;
}

export function buildFor(state: GameState, buildingId: string): Extract<Build, { kind: "building" }> | undefined {
  return state.builds.find((b): b is Extract<Build, { kind: "building" }> => b.kind === "building" && b.building === buildingId);
}

/** The next level's definition, or null at max level. */
export function nextLevel(state: GameState, id: string): LevelDef | null {
  const b = building(id);
  const l = levelOf(state, id);
  return l < maxLevel(b) ? b.levels[l + 1] : null;
}

/**
 * Start building or upgrading. A building that has no spot yet needs `at`: the top corner tile
 * the player picked, checked against `map`.
 */
export function startUpgrade(state: GameState, id: string, now: number, at?: { x: number; y: number; map: IslandMap }): Build {
  const b = building(id);
  const next = nextLevel(state, id);
  if (!next) throw new BuildError(`${b.name} is already at its highest level.`);
  if (buildFor(state, id)) throw new BuildError(`${b.name} is already being built.`);
  if (!buildingUnlocked(state, b)) throw new BuildError(`Unlock ${islandDef(b.island).name} first.`);
  if (!builderFree(state)) throw new BuildError("Your builder is busy. Wait for the current job to finish.");
  if (at) {
    if (!canPlaceBuilding(state, at.map, id, at.x, at.y)) throw new BuildError(NO_ROOM);
  } else if (!spotOf(state, id)) throw new BuildError(`Pick a spot for the ${b.name} first.`);
  pay(state, next.cost ?? {});
  if (at) state.buildingSpots[id] = [at.x, at.y];
  const build: Build = { id: state.nextBuildId++, kind: "building", building: id, toLevel: levelOf(state, id) + 1, startAt: now, doneAt: now + (next.minutes ?? 0) * 60_000 };
  state.builds.push(build);
  return build;
}

/** Finish every build whose time is up. Returns what finished. */
export function completeBuilds(state: GameState, now: number): Build[] {
  const done = state.builds.filter((b) => b.doneAt <= now).sort((a, b) => a.doneAt - b.doneAt);
  for (const b of done) {
    if (b.kind === "building") state.buildings[b.building] = Math.max(levelOf(state, b.building), b.toLevel);
    else if (!state.islands.includes(b.island)) state.islands.push(b.island);
  }
  state.builds = state.builds.filter((b) => b.doneAt > now);
  return done;
}

// ------------------------------------------------------------------ islands

export function islandBuild(state: GameState, id: string): Extract<Build, { kind: "island" }> | undefined {
  return state.builds.find((b): b is Extract<Build, { kind: "island" }> => b.kind === "island" && b.island === id);
}

/** Locked islands next to an unlocked one (and not already being unlocked). */
export function unlockableIslands(state: GameState): string[] {
  return ISLANDS.filter((i) => !state.islands.includes(i.id) && !islandBuild(state, i.id) && neighbours(i.id).some((n) => state.islands.includes(n))).map((i) => i.id);
}

export function startUnlockIsland(state: GameState, id: string, now: number): Build {
  const isl = islandDef(id);
  if (state.islands.includes(id)) throw new BuildError(`${isl.name} is already yours.`);
  if (!unlockableIslands(state).includes(id)) throw new BuildError(`Unlock an island next to ${isl.name} first.`);
  if (!builderFree(state)) throw new BuildError("Your builder is busy. Wait for the current job to finish.");
  pay(state, isl.cost);
  const build: Build = { id: state.nextBuildId++, kind: "island", island: id, startAt: now, doneAt: now + isl.minutes * 60_000 };
  state.builds.push(build);
  return build;
}

// ------------------------------------------------------------------ decorations

export function buyDecoration(state: GameState, type: string): Decoration {
  const def = decoration(type);
  pay(state, def.cost);
  const d: Decoration = { id: state.nextDecorationId++, type, tile: null };
  state.decorations.push(d);
  return d;
}

export function canPlaceAt(state: GameState, map: IslandMap, data: GameData, x: number, y: number): boolean {
  const t = map.tile(x, y);
  if (!t || t.object) return false;
  return !occupiedTiles(state, data).has(`${x},${y}`);
}

export function placeDecoration(state: GameState, id: number, x: number, y: number, map: IslandMap, data: GameData): void {
  const d = state.decorations.find((v) => v.id === id);
  if (!d) throw new BuildError("That decoration is gone.");
  const was = d.tile;
  d.tile = null; // so it doesn't block its own old spot
  if (!canPlaceAt(state, map, data, x, y)) {
    d.tile = was;
    throw new BuildError("It doesn't fit there. Pick an empty tile on one of your islands.");
  }
  d.tile = [x, y];
}

export function putAwayDecoration(state: GameState, id: number): void {
  const d = state.decorations.find((v) => v.id === id);
  if (d) d.tile = null;
}
