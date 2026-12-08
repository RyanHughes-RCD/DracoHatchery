import { describe, expect, it } from "vitest";
import { breed } from "../src/core/breeding";
import {
  BUILDINGS,
  BuildError,
  DECORATIONS,
  lotCleared,
  buyDecoration,
  canPlaceAt,
  clearablePlots,
  completeBuilds,
  effects,
  levelOf,
  lotTiles,
  maxLevel,
  placeDecoration,
  plotJob,
  startClearPlot,
  startUpgrade,
} from "../src/core/buildings";
import { DATA } from "../src/core/data";
import { goldAt, goldCap, goldPerHour, settleGold, settleOffline } from "../src/core/economy";
import { Elements } from "../src/core/elements";
import { startExpedition } from "../src/core/expeditions";
import { isItem, item } from "../src/core/items";
import { BaseMap } from "../src/core/map";
import { migrate } from "../src/core/save";
import { newGame } from "../src/core/state";

const B = DATA.balance;
const E = new Elements(DATA);
const HOUR = 3_600_000;
const rich = (seed = 1) => {
  const s = newGame(DATA, 0, seed);
  s.gold = 100_000;
  for (const b of BUILDINGS) for (const l of b.levels) for (const id of Object.keys(l?.cost?.items ?? {})) s.inventory[id] = 999;
  for (const d of DECORATIONS) for (const id of Object.keys(d.cost.items ?? {})) s.inventory[id] = 999;
  return s;
};

describe("building data", () => {
  it("has the five base buildings plus six stations, with real items and lots that don't overlap", () => {
    expect(BUILDINGS.map((b) => b.id).sort()).toEqual(
      ["bonecarver", "cookery", "expedition_gate", "gem_refinery", "gene_pool", "hatchery", "leatherworks", "nest", "smelter", "storehouse", "woodcutting"].sort(),
    );
    const s = newGame(DATA, 0, 1);
    const seen = new Set<string>();
    for (const b of BUILDINGS) {
      expect(maxLevel(b)).toBeGreaterThanOrEqual(3);
      for (let l = b.startLevel + 1; l <= maxLevel(b); l++) {
        expect(b.levels[l]?.minutes, `${b.id} ${l}`).toBeGreaterThan(0);
        for (const id of Object.keys(b.levels[l]?.cost?.items ?? {})) expect(isItem(id), id).toBe(true);
      }
      for (const [x, y] of lotTiles(b, DATA)) {
        expect(seen.has(`${x},${y}`), `${b.id} overlaps`).toBe(false);
        seen.add(`${x},${y}`);
      }
    }
    // The base buildings, the Woodcutting Station and the Cookery are in the starting clearing; the
    // other stations wait in the forest.
    const inClearing = BUILDINGS.filter((b) => lotCleared(s, b, DATA)).map((b) => b.id).sort();
    expect(inClearing).toEqual(["cookery", "expedition_gate", "gene_pool", "hatchery", "nest", "storehouse", "woodcutting"]);
    // Every station is built by the player.
    for (const id of ["woodcutting", "cookery", "smelter", "gem_refinery", "leatherworks", "bonecarver"]) expect(levelOf(s, id)).toBe(0);
  });

  it("upgrades use refined goods, each level a rarer tier", () => {
    const rank = { common: 0, uncommon: 1, rare: 2, epic: 3 };
    const raw = ["wood", "ore", "gem", "fish", "meat", "hide", "bone", "forage"];
    for (const b of BUILDINGS)
      for (let l = b.startLevel + 1; l <= maxLevel(b); l++) {
        const ids = Object.keys(b.levels[l]?.cost?.items ?? {});
        if (b.id === "woodcutting" && l === 1) continue; // logs: you can't make planks before it exists
        for (const id of ids) expect(raw, `${b.id} ${l} uses raw ${id}`).not.toContain(item(id).category);
        const top = Math.max(...ids.map((id) => rank[item(id).rarity]));
        expect(top, `${b.id} level ${l}`).toBe(Math.min(l - 1, 2));
      }
  });

  it("starts with the M4 limits", () => {
    const e = effects(newGame(DATA, 0, 1));
    expect(e).toMatchObject({ maxEggs: 2, restMinutes: 30, maxActive: 2, maxParty: 3, hatchSpeed: 100 });
    expect(e.lengths).not.toContain("epic");
  });
});

describe("upgrades", () => {
  it("costs gold and items, uses the one builder, and applies when the timer ends", () => {
    const s = rich();
    const gold = s.gold, planks = s.inventory.wyrmwood_plank;
    const job = startUpgrade(s, "hatchery", 1000);
    expect(s.gold).toBe(gold - 250);
    expect(s.inventory.wyrmwood_plank).toBe(planks - 4);
    expect(() => startUpgrade(s, "nest", 1000)).toThrow(/builder is busy/);
    expect(completeBuilds(s, job.doneAt - 1)).toEqual([]);
    expect(levelOf(s, "hatchery")).toBe(1);
    expect(completeBuilds(s, job.doneAt)).toHaveLength(1);
    expect(levelOf(s, "hatchery")).toBe(2);
    expect(effects(s).maxEggs).toBe(3);
    expect(s.builds).toEqual([]);
  });

  it("refuses when you can't afford it or it's maxed", () => {
    const s = newGame(DATA, 0, 1);
    s.gold = 0;
    expect(() => startUpgrade(s, "storehouse", 0)).toThrow(/100 gold, 4 Green Wood Plank/);
    expect(s.builds).toEqual([]);
    const r = rich();
    r.buildings.gene_pool = 3;
    expect(() => startUpgrade(r, "gene_pool", 0)).toThrow(BuildError);
    // Stations out in the forest need their plot cleared first.
    expect(() => startUpgrade(r, "smelter", 0)).toThrow(/Clear the forest/);
  });

  it("the gate unlocks epic trips and bigger parties", () => {
    const s = rich();
    expect(() => startExpedition(s, "mining", "epic", [1], 0, 1, B)).toThrow(/Expedition Gate/);
    expect(() => startExpedition(s, "mining", "short", [1, 2, 3, 4], 0, 1, B)).toThrow(/At most 3/);
    s.buildings.expedition_gate = 3;
    expect(startExpedition(s, "mining", "epic", [1, 2, 3, 4], 0, 1, B).party).toHaveLength(4);
  });

  it("the hatchery speeds up hatching and breeding costs gold", () => {
    const a = rich(4), b = rich(4);
    b.buildings.hatchery = 3;
    const ea = breed(a, 1, 2, 0, 5, E, B), eb = breed(b, 1, 2, 0, 5, E, B);
    expect(eb.hatchAt).toBe(Math.round(ea.hatchAt * 0.7));
    expect(a.gold).toBe(100_000 - (B.breeding.goldCostBase + B.breeding.goldCostPerTier * 1));
    const poor = newGame(DATA, 0, 4);
    poor.gold = 0;
    expect(() => breed(poor, 1, 2, 0, 5, E, B)).toThrow(/costs/);
  });
});

describe("forest plots", () => {
  it("only plots next to the clearing can be cleared; clearing grows the map and gives wood", () => {
    const s = rich();
    const options = clearablePlots(s, DATA);
    expect(options).toHaveLength(12);
    expect(() => startClearPlot(s, "0,0", 0, DATA)).toThrow(/can't be cleared/);
    const first = plotJob(s, DATA);
    const job = startClearPlot(s, options[0], 0, DATA);
    expect(clearablePlots(s, DATA)).not.toContain(options[0]);
    const logs = s.inventory.greenwood_log;
    completeBuilds(s, job.doneAt);
    expect(s.clearedPlots).toContain(options[0]);
    expect(s.inventory.greenwood_log).toBe(logs + 6);
    expect(plotJob(s, DATA).cost.gold).toBeGreaterThan(first.cost.gold!);
  });
});

describe("decorations", () => {
  it("are bought, placed on free grass only, and add gold per hour", () => {
    const s = rich();
    const map = new BaseMap(DATA, s.mapSeed, s.clearedPlots);
    const before = goldPerHour(s, B);
    const d = buyDecoration(s, "lantern");
    expect(goldPerHour(s, B)).toBe(before); // not placed yet
    const [lx, ly] = lotTiles(BUILDINGS[0], DATA)[0];
    expect(canPlaceAt(s, map, DATA, lx, ly)).toBe(false);
    expect(canPlaceAt(s, map, DATA, 0, 0)).toBe(false); // forest
    const free = map.tiles.find((t) => canPlaceAt(s, map, DATA, t.x, t.y))!;
    placeDecoration(s, d.id, free.x, free.y, map, DATA);
    expect(goldPerHour(s, B)).toBe(before + 2);
    const d2 = buyDecoration(s, "bench");
    expect(() => placeDecoration(s, d2.id, free.x, free.y, map, DATA)).toThrow(/doesn't fit/);
  });
});

describe("passive gold", () => {
  it("earns per hour from the nest and dragons, up to the storehouse cap", () => {
    const s = newGame(DATA, 0, 1);
    s.gold = 0;
    const rate = goldPerHour(s, B);
    expect(rate).toBe(20 + 4 * 6);
    expect(goldAt(s, HOUR, B)).toBeCloseTo(rate);
    settleGold(s, 100 * HOUR, B);
    expect(s.gold).toBe(goldCap(s));
    expect(s.goldAccruedAt).toBe(100 * HOUR);
  });

  it("only counts the storehouse's offline hours while the app is closed", () => {
    const s = newGame(DATA, 0, 1);
    s.gold = 0;
    s.buildings.storehouse = 3; // big cap, 12 h offline
    settleOffline(s, 48 * HOUR, B);
    expect(s.gold).toBeCloseTo(goldPerHour(s, B) * 12);
  });

  it("migrates a v4 save, counting gold from its last save", () => {
    const v = newGame(DATA, 0, 2) as unknown as Record<string, unknown>;
    for (const k of ["buildings", "builds", "nextBuildId", "decorations", "nextDecorationId", "goldAccruedAt"]) delete v[k];
    v.version = 4;
    v.savedAt = 1234;
    const out = migrate(v);
    expect(out.version).toBe(6);
    expect(out.goldAccruedAt).toBe(1234);
    expect(levelOf(out, "storehouse")).toBe(0);
    expect(out.builds).toEqual([]);
  });
});
