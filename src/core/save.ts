// Versioned save format: migrations, validation, and text export/import.
import { DATA } from "./data";
import { footprint, startBuildingLevels } from "./buildings";
import { islandDef, ISLANDS, START_ISLANDS } from "./map";
import { zeroStats } from "./dragons";
import { SAVE_VERSION, type GameState } from "./state";

type AnySave = Record<string, unknown> & { version: number };

/**
 * migrations[n] upgrades a version-n save to version n+1.
 * When the save format changes: bump SAVE_VERSION in state.ts and add a step here.
 */
export const migrations: Record<number, (save: AnySave) => AnySave> = {
  // v2 (M2): feeding progress per stat, and starter food for saves made before feeding existed.
  1: (s) => {
    if (!Array.isArray(s.dragons)) return { ...s, version: 2 }; // validation reports it
    const dragons = (s.dragons as Record<string, unknown>[]).map((d) => ({ ...d, statXp: d.statXp ?? zeroStats(DATA.balance) }));
    const inventory = s.inventory as Record<string, number>;
    const empty = !inventory || Object.keys(inventory).length === 0;
    return { ...s, version: 2, dragons, inventory: empty ? { ...DATA.balance.start.inventory } : inventory };
  },
  // v3 (M3): expeditions.
  2: (s) => ({ ...s, version: 3, expeditions: s.expeditions ?? [], nextExpeditionId: s.nextExpeditionId ?? 1 }),
  // v4 (M4): eggs, and a rest timer on every dragon for breeding.
  3: (s) => ({
    ...s,
    version: 4,
    dragons: Array.isArray(s.dragons) ? (s.dragons as Record<string, unknown>[]).map((d) => ({ ...d, restUntil: d.restUntil ?? 0 })) : s.dragons,
    eggs: s.eggs ?? [],
    nextEggId: s.nextEggId ?? 1,
  }),
  // v5 (M5): buildings, build timers, decorations and passive gold (counted from the last save).
  4: (s) => ({
    ...s,
    version: 5,
    buildings: s.buildings ?? startBuildingLevels(),
    builds: s.builds ?? [],
    nextBuildId: s.nextBuildId ?? 1,
    decorations: s.decorations ?? [],
    nextDecorationId: s.nextDecorationId ?? 1,
    goldAccruedAt: s.goldAccruedAt ?? s.savedAt ?? 0,
  }),
  // v6 (refining): items renamed to the sprite-sheet loot, refining jobs.
  5: (s) => ({
    ...s,
    version: 6,
    inventory: renameItems((s.inventory ?? {}) as Record<string, number>),
    refining: s.refining ?? [],
    nextRefineId: s.nextRefineId ?? 1,
  }),
  // v7 (floating islands): the forest clearing became islands. Plots are gone, so decorations go back
  // in storage (their old tiles mean nothing now) and plot clearing jobs are dropped. Players who
  // had cleared extra plots get the first islet for free.
  6: (s) => {
    const plots = Array.isArray(s.clearedPlots) ? s.clearedPlots.length : 0;
    const { clearedPlots: _, ...rest } = s;
    return {
      ...rest,
      version: 7,
      islands: plots > 9 ? [...START_ISLANDS, "mossy_islet"] : [...START_ISLANDS],
      decorations: Array.isArray(s.decorations) ? (s.decorations as Record<string, unknown>[]).map((d) => ({ ...d, tile: null })) : s.decorations,
      builds: Array.isArray(s.builds) ? (s.builds as Record<string, unknown>[]).filter((b) => b.kind !== "plot") : s.builds,
    };
  },
  // v8: passive gold collects in island bubbles you tap. Gold already banked stays banked.
  7: (s) => ({ ...s, version: 8, pendingGold: {} }),
  // v9: remember which expedition loot has been found, so the planner can show it. Start from what's in the bag.
  // v10: the first-time tutorial. Existing players have already learned the ropes.
  9: (s) => ({ ...s, version: 10, tutorial: { step: 0, done: true } }),
  // v11: players place buildings where they like. What's built (or being built) stays on its old lot.
  10: (s) => {
    const levels = (s.buildings ?? {}) as Record<string, number>;
    const building = new Set(Array.isArray(s.builds) ? (s.builds as Record<string, unknown>[]).filter((b) => b.kind === "building").map((b) => b.building as string) : []);
    const spots: Record<string, [number, number]> = {};
    for (const [id, [island, lx, ly]] of Object.entries(V10_LOTS)) {
      if ((levels[id] ?? 0) < 1 && !building.has(id)) continue;
      const [ax, ay] = islandDef(island).anchor;
      spots[id] = [ax + lx, ay + ly];
    }
    return { ...s, version: 11, buildingSpots: spots };
  },
  // v12: dragons can be put in storage.
  11: (s) => ({ ...s, version: 12, storage: [] }),
  8: (s) => ({ ...s, version: 9, foundItems: Object.keys((s.inventory as Record<string, number>) ?? {}).filter((id) => ((s.inventory as Record<string, number>)[id] ?? 0) > 0) }),
};

/** Where each building's fixed lot was before v11: island, then the top corner from its middle tile. */
export const V10_LOTS: Record<string, [string, number, number]> = {
  gene_pool: ["home", 1, -4],
  hatchery: ["home", -1, -4],
  nest: ["home", -3, -3],
  storehouse: ["home", 3, -2],
  expedition_gate: ["home", -5, 0],
  woodcutting: ["home", -4, 3],
  cookery: ["home", 4, 0],
  smelter: ["mossy_islet", -2, -4],
  gem_refinery: ["mossy_islet", 2, -4],
  leatherworks: ["pine_islet", -2, -4],
  bonecarver: ["pine_islet", 2, -4],
};

/** v5 item ids and what they became in v6 (null = no longer in the game). */
export const V6_ITEM_RENAMES: Record<string, string | null> = {
  pine_log: "greenwood_log",
  birch_log: "agedwood_log",
  oak_log: "wyrmwood_log",
  blossom_log: "runewood_log",
  heartwood: "ironwood_log",
  pine_resin: null,
  amber: null,
  river_fish: "bluegill",
  silver_salmon: "salmon",
  golden_trout: "swordfish",
  river_shell: null,
  kelp_ribbon: null,
  moon_pearl: "rough_opal",
  plump_quail: "raw_fowl",
  soft_feather: "feather",
  fox_tuft: null,
  antler_shed: "antlers",
  amethyst: "rough_amethyst",
  emerald: "rough_emerald",
  star_sapphire: "rough_sapphire",
};

function renameItems(inv: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, n] of Object.entries(inv)) {
    const to = id in V6_ITEM_RENAMES ? V6_ITEM_RENAMES[id] : id;
    if (to) out[to] = (out[to] ?? 0) + n;
  }
  return out;
}

export class SaveError extends Error {}

export function migrate(raw: unknown, target = SAVE_VERSION, steps = migrations): GameState {
  if (!raw || typeof raw !== "object") throw new SaveError("Save data is not an object.");
  let save = raw as AnySave;
  if (typeof save.version !== "number") throw new SaveError("Save data has no version number.");
  if (save.version > target) {
    throw new SaveError(`This save is from a newer version of the game (v${save.version}). Update the app first.`);
  }
  while (save.version < target) {
    const step = steps[save.version];
    if (!step) throw new SaveError(`No migration from save version ${save.version}.`);
    save = step(save);
  }
  validate(save);
  const state = save as unknown as GameState;
  storeStrayDecorations(state);
  return state;
}

/**
 * Decorations whose tile is no longer open ground (the island grids were pulled in from the rim, or a
 * building moved) go back into storage, so nothing stands off the edge or inside a building.
 */
export function storeStrayDecorations(state: GameState): void {
  const open = new Set<string>();
  for (const i of ISLANDS) if (state.islands.includes(i.id)) for (const [x, y] of i.tiles) open.add(`${x},${y}`);
  for (const t of Object.values(state.buildingSpots)) for (const [x, y] of footprint(t[0], t[1])) open.delete(`${x},${y}`);
  for (const d of state.decorations) {
    if (!d.tile) continue;
    const k = `${d.tile[0]},${d.tile[1]}`;
    if (open.has(k)) open.delete(k);
    else d.tile = null;
  }
}

function validate(s: AnySave): void {
  const need: [string, string][] = [
    ["gold", "number"],
    ["mapSeed", "number"],
    ["nextDragonId", "number"],
    ["clockOffsetMs", "number"],
  ];
  for (const [k, t] of need) if (typeof s[k] !== t) throw new SaveError(`Save is missing "${k}".`);
  if (!s.buildingSpots || typeof s.buildingSpots !== "object") throw new SaveError('Save is missing "buildingSpots".');
  for (const k of ["dragons", "storage", "discovered", "islands", "expeditions", "eggs", "builds", "decorations", "refining"]) {
    if (!Array.isArray(s[k])) throw new SaveError(`Save is missing "${k}".`);
  }
}

const PREFIX = "DRACOHATCHERY:";

export function exportText(state: GameState): string {
  const json = JSON.stringify(state);
  const bytes = new TextEncoder().encode(json);
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return PREFIX + btoa(bin);
}

export function importText(text: string): GameState {
  const t = text.trim();
  let json: string;
  if (t.startsWith(PREFIX)) {
    try {
      const bin = atob(t.slice(PREFIX.length).replace(/\s+/g, ""));
      json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    } catch {
      throw new SaveError("That save text is damaged. Copy the whole thing and try again.");
    }
  } else if (t.startsWith("{")) json = t;
  else throw new SaveError("That doesn't look like a DracoHatchery save.");
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new SaveError("That save text is damaged. Copy the whole thing and try again.");
  }
  return migrate(raw);
}
