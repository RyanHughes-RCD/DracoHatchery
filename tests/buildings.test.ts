import { describe, expect, it } from "vitest";
import { breed } from "../src/core/breeding";
import {
  BUILDINGS,
  BuildError,
  DECORATIONS,
  buyDecoration,
  buildingUnlocked,
  canPlaceAt,
  canPlaceBuilding,
  footprint,
  placeBuilding,
  completeBuilds,
  effects,
  levelOf,
  startSpot,
  maxLevel,
  placeDecoration,
  startUnlockIsland,
  startUpgrade,
  unlockableIslands,
} from "../src/core/buildings";
import { DATA } from "../src/core/data";
import { habitats } from "../src/core/habitats";
import { bubbleCap, collectGold, goldAt, goldCap, GoldError, goldPerHour, islandRates, pendingAt, settleGold, settleOffline } from "../src/core/economy";
import { Elements } from "../src/core/elements";
import { startExpedition } from "../src/core/expeditions";
import { isItem, item } from "../src/core/items";
import { IslandMap, islandDef, ISLANDS } from "../src/core/map";
import { migrate } from "../src/core/save";
import { newGame, SAVE_VERSION } from "../src/core/state";

const B = DATA.balance;

/** An open spot for a building on the player's islands (as startUpgrade's `at`). */
function spotFor(s: ReturnType<typeof newGame>, id: string) {
  const map = new IslandMap(s.islands);
  const t = map.tiles.find((t) => canPlaceBuilding(s, map, id, t.x, t.y))!;
  return { x: t.x, y: t.y, map };
}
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
      // Buildings you start with stand on their island; the rest wait for the player to place them.
      const spot = startSpot(b);
      expect(!!spot, b.id).toBe(b.startLevel > 0);
      expect(s.buildingSpots[b.id] ?? null).toEqual(spot);
      if (!spot) continue;
      const island = new Set(islandDef(b.island).tiles.map(([x, y]) => `${x},${y}`));
      for (const [x, y] of footprint(spot[0], spot[1])) {
        expect(seen.has(`${x},${y}`), `${b.id} overlaps`).toBe(false);
        expect(island.has(`${x},${y}`), `${b.id} is off ${b.island}`).toBe(true);
        seen.add(`${x},${y}`);
      }
    }
    // The base buildings, the Woodcutting Station and the Cookery can be built from the start; the
    // other stations need islets you unlock.
    const inClearing = BUILDINGS.filter((b) => buildingUnlocked(s, b)).map((b) => b.id).sort();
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
        expect(top, `${b.id} level ${l}`).toBe(Math.min(l - 1, 3));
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
    expect(() => startUpgrade(s, "storehouse", 0)).toThrow(/Pick a spot/);
    expect(() => startUpgrade(s, "storehouse", 0, spotFor(s, "storehouse"))).toThrow(/100 gold, 4 Green Wood Plank/);
    expect(s.builds).toEqual([]);
    expect(s.buildingSpots.storehouse).toBeUndefined();
    const r = rich();
    r.buildings.gene_pool = 4;
    expect(() => startUpgrade(r, "gene_pool", 0)).toThrow(BuildError);
    // Stations on locked islands need their island first.
    expect(() => startUpgrade(r, "smelter", 0)).toThrow(/Unlock Mossy Islet/);
  });

  it("the gate unlocks epic trips and bigger parties", () => {
    const s = rich();
    expect(() => startExpedition(s, "mining", "epic", [1], 0, 1, B)).toThrow(/Expedition Gate/);
    expect(() => startExpedition(s, "mining", "short", [1, 2, 3, 4], 0, 1, B)).toThrow(/At most 3/);
    expect(() => startExpedition(s, "mining", "legendary", [1], 0, 1, B)).toThrow(/Expedition Gate/);
    s.buildings.expedition_gate = 3;
    expect(startExpedition(s, "mining", "epic", [1, 2, 3, 4], 0, 1, B).party).toHaveLength(4);
    // Legendary trips (8 hours) open at the top gate.
    const leg = startExpedition(s, "fishing", "legendary", [5], 0, 1, B);
    expect(leg.encounterCount * B.expeditions.encounterMinutes).toBe(8 * 60);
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

describe("islands", () => {
  it("start with home; islands joined by a bridge can be unlocked for gold and builder time", () => {
    const s = rich();
    expect(s.islands).toEqual(["home"]);
    const options = unlockableIslands(s);
    expect(options.sort()).toEqual(["ember_crag", "mossy_islet", "pine_islet", "starfall_reach"]);
    expect(() => startUnlockIsland(s, "shadow_hollow", 0)).toThrow(/next to Shadow Hollow/);
    const gold = s.gold;
    const job = startUnlockIsland(s, "mossy_islet", 0);
    expect(s.gold).toBe(gold - islandDef("mossy_islet").cost.gold!);
    expect(unlockableIslands(s)).not.toContain("mossy_islet");
    completeBuilds(s, job.doneAt);
    expect(s.islands).toContain("mossy_islet");
    expect(unlockableIslands(s)).toContain("crystal_ruins");
    // The smelter needs Mossy Islet unlocked, but it can then stand on any island you own.
    const home = new IslandMap(["home"]);
    const t = home.tiles.find((t) => canPlaceBuilding(s, home, "smelter", t.x, t.y))!;
    expect(() => startUpgrade(s, "smelter", job.doneAt, { x: t.x, y: t.y, map: new IslandMap(s.islands) })).not.toThrow();
    expect(s.buildingSpots.smelter).toEqual([t.x, t.y]);
  });

  it("every island's price fits under the Storehouse cap and uses real items", () => {
    for (const i of ISLANDS) {
      expect(i.cost.gold ?? 0, i.id).toBeLessThanOrEqual(5000);
      for (const id of Object.keys(i.cost.items ?? {})) expect(isItem(id), `${i.id}: ${id}`).toBe(true);
    }
  });

  it("every island has room and no two islands share a tile", () => {
    const seen = new Set<string>();
    for (const i of ISLANDS) {
      expect(i.tiles.length, i.id).toBeGreaterThan(60);
      for (const [x, y] of i.tiles) {
        expect(seen.has(`${x},${y}`), `${i.id} ${x},${y}`).toBe(false);
        seen.add(`${x},${y}`);
      }
    }
  });
});

describe("placing buildings", () => {
  it("goes on any open 2x2 of your islands, paying only once it fits", () => {
    const s = rich();
    const map = new IslandMap(s.islands);
    const [hx, hy] = s.buildingSpots.hatchery;
    // On top of the Hatchery, half off it, or out in the sky: no.
    expect(canPlaceBuilding(s, map, "storehouse", hx, hy)).toBe(false);
    expect(canPlaceBuilding(s, map, "storehouse", hx + 1, hy + 1)).toBe(false);
    expect(canPlaceBuilding(s, map, "storehouse", 0, 0)).toBe(false);
    const gold = s.gold;
    expect(() => startUpgrade(s, "storehouse", 0, { x: hx, y: hy, map })).toThrow(/doesn't fit/);
    expect(s.gold).toBe(gold);
    const at = spotFor(s, "storehouse");
    startUpgrade(s, "storehouse", 0, at);
    expect(s.gold).toBeLessThan(gold);
    expect(s.buildingSpots.storehouse).toEqual([at.x, at.y]);
    // A decoration can't go inside it.
    const d = buyDecoration(s, "lantern");
    expect(() => placeDecoration(s, d.id, at.x + 1, at.y + 1, map, DATA)).toThrow(/doesn't fit/);
  });

  it("moves a building, even a step over onto its own old tiles", () => {
    const s = rich();
    const map = new IslandMap(s.islands);
    const [x, y] = s.buildingSpots.nest;
    const step = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dy]) => canPlaceBuilding(s, map, "nest", x + dx, y + dy))!;
    placeBuilding(s, "nest", x + step[0], y + step[1], map);
    expect(s.buildingSpots.nest).toEqual([x + step[0], y + step[1]]);
    expect(() => placeBuilding(s, "nest", ...s.buildingSpots.hatchery, map)).toThrow(/doesn't fit/);
  });

  it("keeps what v10 saves had built on its old lot", () => {
    const v = newGame(DATA, 0, 2) as unknown as Record<string, unknown>;
    delete v.buildingSpots;
    v.version = 10;
    v.buildings = { ...(v.buildings as object), woodcutting: 1, smelter: 0 };
    v.builds = [{ id: 1, kind: "building", building: "cookery", toLevel: 1, startAt: 0, doneAt: 10 }];
    const out = migrate(v);
    expect(out.version).toBe(SAVE_VERSION);
    const home = islandDef("home").anchor;
    expect(out.buildingSpots.woodcutting).toEqual([home[0] - 4, home[1] + 3]);
    expect(out.buildingSpots.cookery).toEqual([home[0] + 4, home[1]]);
    expect(out.buildingSpots.hatchery).toEqual([home[0] - 1, home[1] - 4]);
    expect(out.buildingSpots.smelter).toBeUndefined();
    expect(out.buildingSpots.storehouse).toBeUndefined();
  });
});

describe("decorations", () => {
  it("are bought, placed on free island tiles only, and add gold per hour", () => {
    const s = rich();
    const map = new IslandMap(s.islands);
    const before = goldPerHour(s, B);
    const d = buyDecoration(s, "lantern");
    expect(goldPerHour(s, B)).toBe(before); // not placed yet
    const [lx, ly] = s.buildingSpots[BUILDINGS[0].id]!;
    expect(canPlaceAt(s, map, DATA, lx, ly)).toBe(false);
    expect(canPlaceAt(s, map, DATA, 0, 0)).toBe(false); // open sky
    const free = map.tiles.find((t) => canPlaceAt(s, map, DATA, t.x, t.y))!;
    placeDecoration(s, d.id, free.x, free.y, map, DATA);
    expect(goldPerHour(s, B)).toBe(before + 2);
    const d2 = buyDecoration(s, "bench");
    expect(() => placeDecoration(s, d2.id, free.x, free.y, map, DATA)).toThrow(/doesn't fit/);
  });
});

describe("passive gold", () => {
  it("fills each island's bubble from its nest, dragons and decor, up to the bubble's cap", () => {
    const s = newGame(DATA, 0, 1);
    s.gold = 0;
    s.pendingGold = {};
    const rate = goldPerHour(s, B);
    expect(rate).toBe(20 + 4 * (5 + 1.5)); // the Earth starter is happy on the home meadow
    expect(islandRates(s, B).get("home")).toBe(rate);
    expect(pendingAt(s, HOUR, B).get("home")).toBeCloseTo(rate);
    expect(goldAt(s, HOUR, B)).toBe(0); // nothing is banked until you tap
    settleGold(s, 100 * HOUR, B);
    expect(s.pendingGold.home).toBe(bubbleCap(rate, B));
    expect(s.goldAccruedAt).toBe(100 * HOUR);
  });

  it("banks a tapped bubble up to the storehouse cap, leaving the rest", () => {
    const s = newGame(DATA, 0, 1);
    s.gold = goldCap(s) - 10;
    settleGold(s, 2 * HOUR, B);
    const before = s.pendingGold.home;
    expect(collectGold(s, "home", 2 * HOUR, B)).toBe(10);
    expect(s.gold).toBe(goldCap(s));
    expect(s.pendingGold.home).toBeCloseTo(before - 10);
    expect(() => collectGold(s, "home", 2 * HOUR, B)).toThrow(GoldError);
  });

  it("gives other islands their own bubble from the dragons and decor there", () => {
    const s = newGame(DATA, 0, 1);
    s.islands.push("ember_crag");
    const r = islandRates(s, B);
    let expected = 0;
    for (const h of habitats(s).values()) if (h.island === "ember_crag") expected += 4 * h.mood.goldMultiplier;
    expect(expected).toBeGreaterThanOrEqual(6); // at least the Fire starter, happy there
    expect(r.get("ember_crag")).toBe(expected);
    expect(goldPerHour(s, B)).toBeCloseTo(r.get("home")! + expected);
  });

  it("only counts the storehouse's offline hours while the app is closed", () => {
    const s = newGame(DATA, 0, 1);
    s.buildings.storehouse = 3; // 12 h offline
    s.pendingGold = {};
    settleOffline(s, 3 * HOUR, B);
    expect(s.pendingGold.home).toBeCloseTo(goldPerHour(s, B) * 3);
    s.pendingGold.home = 0;
    s.goldAccruedAt = 0;
    const big = { ...B, gold: { ...B.gold, bubbleCapHours: 100 } };
    settleOffline(s, 48 * HOUR, big);
    expect(s.pendingGold.home).toBeCloseTo(goldPerHour(s, B) * 12);
  });

  it("migrates a v4 save, counting gold from its last save", () => {
    const v = newGame(DATA, 0, 2) as unknown as Record<string, unknown>;
    for (const k of ["buildings", "builds", "nextBuildId", "decorations", "nextDecorationId", "goldAccruedAt"]) delete v[k];
    v.version = 4;
    v.savedAt = 1234;
    const out = migrate(v);
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.goldAccruedAt).toBe(1234);
    expect(levelOf(out, "storehouse")).toBe(0);
    expect(out.builds).toEqual([]);
  });

  it("migrates a v6 forest save to islands", () => {
    const v = newGame(DATA, 0, 2) as unknown as Record<string, unknown>;
    delete v.islands;
    v.version = 6;
    v.clearedPlots = Array.from({ length: 12 }, (_, i) => `${i},0`);
    v.decorations = [{ id: 1, type: "lantern", tile: [20, 20] }];
    v.builds = [
      { id: 1, kind: "plot", plot: "3,0", startAt: 0, doneAt: 10 },
      { id: 2, kind: "building", building: "nest", toLevel: 2, startAt: 0, doneAt: 10 },
    ];
    const out = migrate(v);
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.islands).toEqual(["home", "mossy_islet"]);
    expect("clearedPlots" in out).toBe(false);
    expect(out.decorations[0].tile).toBeNull();
    expect(out.builds.map((b) => b.id)).toEqual([2]);
  });
});
