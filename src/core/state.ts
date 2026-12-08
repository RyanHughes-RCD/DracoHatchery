// The whole saved game. Everything the game needs to resume lives here; nothing else is saved.
import type { GameData } from "./data";
import { createStarterDragon, type Dragon } from "./dragons";
import { Elements } from "./elements";
import type { Egg } from "./breeding";
import { startBuildingLevels, type Build, type Decoration } from "./buildings";
import type { Expedition } from "./expeditions";
import type { RefineJob } from "./refining";
import { Rng, randomSeed } from "./rng";

export const SAVE_VERSION = 6;

export interface GameState {
  version: number;
  createdAt: number;
  savedAt: number;
  /** Debug time skip, added to the real clock. */
  clockOffsetMs: number;
  mapSeed: number;
  /** Cleared forest plots, as "px,py" plot coordinates. */
  clearedPlots: string[];
  gold: number;
  inventory: Record<string, number>;
  dragons: Dragon[];
  nextDragonId: number;
  discovered: string[];
  expeditions: Expedition[];
  nextExpeditionId: number;
  eggs: Egg[];
  nextEggId: number;
  /** Building levels by id (0 = empty lot). */
  buildings: Record<string, number>;
  builds: Build[];
  nextBuildId: number;
  decorations: Decoration[];
  nextDecorationId: number;
  /** Passive gold has been added up to this time. */
  goldAccruedAt: number;
  /** Refining jobs running at the stations. */
  refining: RefineJob[];
  nextRefineId: number;
}

export function startPlots(data: GameData): string[] {
  const { sizeTiles, plotSizeTiles, startPlotRadius } = data.balance.map;
  const plots = Math.floor(sizeTiles / plotSizeTiles);
  const c = Math.floor(plots / 2);
  const out: string[] = [];
  for (let y = c - startPlotRadius; y <= c + startPlotRadius; y++)
    for (let x = c - startPlotRadius; x <= c + startPlotRadius; x++) out.push(`${x},${y}`);
  return out;
}

export function newGame(data: GameData, now: number, seed = randomSeed()): GameState {
  const rng = new Rng(seed);
  const elements = new Elements(data);
  const dragons = data.balance.start.dragons.map((d, i) =>
    createStarterDragon(i + 1, d.name, d.element, rng, elements, data.balance, now),
  );
  return {
    version: SAVE_VERSION,
    createdAt: now,
    savedAt: now,
    clockOffsetMs: 0,
    mapSeed: rng.int(2 ** 31),
    clearedPlots: startPlots(data),
    gold: data.balance.start.gold,
    inventory: { ...data.balance.start.inventory },
    dragons,
    nextDragonId: dragons.length + 1,
    discovered: [...new Set(dragons.map((d) => d.element))],
    expeditions: [],
    nextExpeditionId: 1,
    eggs: [],
    nextEggId: 1,
    buildings: startBuildingLevels(),
    builds: [],
    nextBuildId: 1,
    decorations: [],
    nextDecorationId: 1,
    goldAccruedAt: now,
    refining: [],
    nextRefineId: 1,
  };
}
