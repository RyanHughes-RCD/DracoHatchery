// The whole saved game. Everything the game needs to resume lives here; nothing else is saved.
import type { GameData } from "./data";
import { createStarterDragon, type Dragon } from "./dragons";
import { Elements } from "./elements";
import type { Egg } from "./breeding";
import { startBuildingLevels, startBuildingSpots, type Build, type Decoration } from "./buildings";
import type { Expedition } from "./expeditions";
import type { RefineJob } from "./refining";
import { START_ISLANDS } from "./map";
import { Rng, randomSeed } from "./rng";

export const SAVE_VERSION = 12;

export interface GameState {
  version: number;
  createdAt: number;
  savedAt: number;
  /** Debug time skip, added to the real clock. */
  clockOffsetMs: number;
  mapSeed: number;
  /** Unlocked islands, by id. */
  islands: string[];
  gold: number;
  inventory: Record<string, number>;
  dragons: Dragon[];
  /** Dragons put away in storage: off the islands, out of the nest's count. */
  storage: Dragon[];
  nextDragonId: number;
  discovered: string[];
  expeditions: Expedition[];
  nextExpeditionId: number;
  eggs: Egg[];
  nextEggId: number;
  /** Building levels by id (0 = empty lot). */
  buildings: Record<string, number>;
  /** Top corner tile of each placed building's 2x2 footprint. Buildings not yet built have none. */
  buildingSpots: Record<string, [number, number]>;
  builds: Build[];
  nextBuildId: number;
  decorations: Decoration[];
  nextDecorationId: number;
  /** Passive gold has been added up to this time. */
  goldAccruedAt: number;
  /** Gold waiting in each island's bubble, to be tapped and banked. */
  pendingGold: Record<string, number>;
  /** Expedition loot the player has ever brought home, by item id (in the order first found). */
  foundItems: string[];
  /** First-time tutorial: the step reached, or done once finished or skipped. */
  tutorial: { step: number; done: boolean };
  /** Refining jobs running at the stations. */
  refining: RefineJob[];
  nextRefineId: number;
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
    islands: [...START_ISLANDS],
    gold: data.balance.start.gold,
    inventory: { ...data.balance.start.inventory },
    dragons,
    storage: [],
    nextDragonId: dragons.length + 1,
    discovered: [...new Set(dragons.map((d) => d.element))],
    expeditions: [],
    nextExpeditionId: 1,
    eggs: [],
    nextEggId: 1,
    buildings: startBuildingLevels(),
    buildingSpots: startBuildingSpots(),
    builds: [],
    nextBuildId: 1,
    decorations: [],
    nextDecorationId: 1,
    goldAccruedAt: now,
    pendingGold: { home: data.balance.start.goldBubble ?? 0 },
    foundItems: [],
    tutorial: { step: 0, done: false },
    refining: [],
    nextRefineId: 1,
  };
}
