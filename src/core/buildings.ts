// Base buildings, their upgrades, clearing forest plots and decorations.
// Everything here is plain data in the save plus timers on the game clock.
import buildingsJson from "../data/buildings.json";
import treesJson from "../data/generated/trees.json";
import buildingArtJson from "../data/generated/building-art.json";
import { DATA, type GameData } from "./data";
import { item } from "./items";
import type { BaseMap } from "./map";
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
  lot: [number, number];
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
}

export type Build =
  | { id: number; kind: "building"; building: string; toLevel: number; startAt: number; doneAt: number }
  | { id: number; kind: "plot"; plot: string; startAt: number; doneAt: number };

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
  plots: { goldBase: number; goldPerPlot: number; minutesBase: number; minutesPerPlot: number; reward: Record<string, number> };
  decorations: Record<string, Omit<DecorationDef, "id">>;
};

export const BUILDERS = json.builders;
export const EFFECT_LABELS = json.effectLabels;
export const PLOT_RULES = json.plots;
export const BUILDINGS: BuildingDef[] = Object.entries(json.buildings).map(([id, b]) => ({ id, ...b }));
export const DECORATIONS: DecorationDef[] = Object.entries(json.decorations).map(([id, d]) => ({ id, ...d }));

export function building(id: string): BuildingDef {
  const b = BUILDINGS.find((x) => x.id === id);
  if (!b) throw new Error(`Unknown building "${id}"`);
  return b;
}

const SHEET_DECORATIONS = new Set(treesJson.decorations);
const SHEET_BUILDINGS = new Set<string>(buildingArtJson);

/** Image for a building at a level (0 = empty lot): art from the building sheets, else the placeholder. */
export function buildingArt(id: string, level: number): string {
  if (level === 0) return "art/buildings/lot.png";
  return SHEET_BUILDINGS.has(`${id}_${level}`) ? `generated/buildings/${id}_${level}.png` : `art/buildings/${id}_${level}.png`;
}

/** Image for a decoration: tree decorations are cut from the tree sheets, the rest are drawn art. */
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

// ------------------------------------------------------------------ lots and tiles

/** Middle of the map in tiles; lots are measured from here. */
export function mapMiddle(data: GameData): number {
  return Math.floor(data.balance.map.sizeTiles / 2);
}

/** Top corner tile of a building's 2x2 footprint. */
export function lotTile(b: BuildingDef, data: GameData): { x: number; y: number } {
  const m = mapMiddle(data);
  return { x: m + b.lot[0], y: m + b.lot[1] };
}

export function lotTiles(b: BuildingDef, data: GameData): [number, number][] {
  const t = lotTile(b, data);
  return [
    [t.x, t.y],
    [t.x + 1, t.y],
    [t.x, t.y + 1],
    [t.x + 1, t.y + 1],
  ];
}

/** A lot can be built on once all its tiles are cleared (some lots sit in forest plots). */
export function lotCleared(state: GameState, b: BuildingDef, data: GameData = DATA): boolean {
  const size = data.balance.map.plotSizeTiles;
  return lotTiles(b, data).every(([x, y]) => state.clearedPlots.includes(`${Math.floor(x / size)},${Math.floor(y / size)}`));
}

/** Tiles taken by buildings (built or not) and placed decorations. */
export function occupiedTiles(state: GameState, data: GameData): Set<string> {
  const out = new Set<string>();
  for (const b of BUILDINGS) for (const [x, y] of lotTiles(b, data)) out.add(`${x},${y}`);
  for (const d of state.decorations) if (d.tile) out.add(`${d.tile[0]},${d.tile[1]}`);
  return out;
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

export function startUpgrade(state: GameState, id: string, now: number): Build {
  const b = building(id);
  const next = nextLevel(state, id);
  if (!next) throw new BuildError(`${b.name} is already at its highest level.`);
  if (buildFor(state, id)) throw new BuildError(`${b.name} is already being built.`);
  if (!lotCleared(state, b)) throw new BuildError(`Clear the forest there first.`);
  if (!builderFree(state)) throw new BuildError("Your builder is busy. Wait for the current job to finish.");
  pay(state, next.cost ?? {});
  const build: Build = { id: state.nextBuildId++, kind: "building", building: id, toLevel: levelOf(state, id) + 1, startAt: now, doneAt: now + (next.minutes ?? 0) * 60_000 };
  state.builds.push(build);
  return build;
}

/** Finish every build whose time is up. Returns what finished. */
export function completeBuilds(state: GameState, now: number): Build[] {
  const done = state.builds.filter((b) => b.doneAt <= now).sort((a, b) => a.doneAt - b.doneAt);
  for (const b of done) {
    if (b.kind === "building") state.buildings[b.building] = Math.max(levelOf(state, b.building), b.toLevel);
    else {
      if (!state.clearedPlots.includes(b.plot)) state.clearedPlots.push(b.plot);
      for (const [id, n] of Object.entries(PLOT_RULES.reward)) state.inventory[id] = (state.inventory[id] ?? 0) + n;
    }
  }
  state.builds = state.builds.filter((b) => b.doneAt > now);
  return done;
}

// ------------------------------------------------------------------ forest plots

function plotsPerSide(data: GameData): number {
  return Math.floor(data.balance.map.sizeTiles / data.balance.map.plotSizeTiles);
}

/** Uncleared plots next to the clearing (and not already being cleared). */
export function clearablePlots(state: GameState, data: GameData): string[] {
  const n = plotsPerSide(data);
  const cleared = new Set(state.clearedPlots);
  const busy = new Set(state.builds.flatMap((b) => (b.kind === "plot" ? [b.plot] : [])));
  const out: string[] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const k = `${x},${y}`;
      if (cleared.has(k) || busy.has(k)) continue;
      if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => cleared.has(`${x + dx},${y + dy}`))) out.push(k);
    }
  return out;
}

export function plotJob(state: GameState, data: GameData): { cost: Cost; minutes: number } {
  const startCount = (2 * data.balance.map.startPlotRadius + 1) ** 2;
  const n = Math.max(0, state.clearedPlots.length - startCount);
  return { cost: { gold: PLOT_RULES.goldBase + PLOT_RULES.goldPerPlot * n }, minutes: PLOT_RULES.minutesBase + PLOT_RULES.minutesPerPlot * n };
}

export function startClearPlot(state: GameState, plot: string, now: number, data: GameData): Build {
  if (!clearablePlots(state, data).includes(plot)) throw new BuildError("That part of the forest can't be cleared yet.");
  if (!builderFree(state)) throw new BuildError("Your builder is busy. Wait for the current job to finish.");
  const job = plotJob(state, data);
  pay(state, job.cost);
  const build: Build = { id: state.nextBuildId++, kind: "plot", plot, startAt: now, doneAt: now + job.minutes * 60_000 };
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

export function canPlaceAt(state: GameState, map: BaseMap, data: GameData, x: number, y: number): boolean {
  const t = map.tile(x, y);
  if (!t || !t.cleared || t.object) return false;
  return !occupiedTiles(state, data).has(`${x},${y}`);
}

export function placeDecoration(state: GameState, id: number, x: number, y: number, map: BaseMap, data: GameData): void {
  const d = state.decorations.find((v) => v.id === id);
  if (!d) throw new BuildError("That decoration is gone.");
  const was = d.tile;
  d.tile = null; // so it doesn't block its own old spot
  if (!canPlaceAt(state, map, data, x, y)) {
    d.tile = was;
    throw new BuildError("It doesn't fit there. Pick an empty patch of grass.");
  }
  d.tile = [x, y];
}

export function putAwayDecoration(state: GameState, id: number): void {
  const d = state.decorations.find((v) => v.id === id);
  if (d) d.tile = null;
}
