import { describe, expect, it } from "vitest";
import { BUILDINGS, canPlaceBuilding, completeBuilds, startUpgrade } from "../src/core/buildings";
import { IslandMap } from "../src/core/map";
import { DATA } from "../src/core/data";
import { EXPEDITION_TYPES } from "../src/core/expeditions";
import { isItem, item, ITEMS } from "../src/core/items";
import {
  completeRefining,
  craftMs,
  maxCraftable,
  RECIPES,
  recipesFor,
  refineBlocker,
  startRefine,
  STATION_IDS,
} from "../src/core/refining";
import { migrate } from "../src/core/save";
import { newGame, SAVE_VERSION } from "../src/core/state";

const RAW = ["wood", "ore", "gem", "fish", "meat", "hide", "bone", "forage"];
const find = (input: string) => RECIPES.find((r) => input in r.inputs)!;

describe("refining data", () => {
  it("every recipe uses real items at a real station", () => {
    for (const r of RECIPES) {
      expect(STATION_IDS).toContain(r.station);
      for (const id of [...Object.keys(r.inputs), ...Object.keys(r.outputs)]) expect(isItem(id), id).toBe(true);
    }
    for (const id of STATION_IDS) expect(BUILDINGS.find((b) => b.id === id)?.action).toBe("refine");
  });

  it("every piece of raw loot can be refined, at the station it names", () => {
    for (const it of ITEMS.filter((i) => RAW.includes(i.category))) {
      const uses = RECIPES.filter((r) => it.id in r.inputs);
      expect(uses.length, it.id).toBeGreaterThan(0);
      for (const r of uses) expect(r.station, it.id).toBe(it.station);
    }
  });

  it("uses the agreed ratios", () => {
    expect(find("ironwood_log").inputs).toEqual({ ironwood_log: 3 });
    expect(find("prismwood_sticks").inputs).toEqual({ prismwood_sticks: 5 });
    expect(find("prismwood_sticks").outputs).toEqual({ prismwood_plank: 1 });
    expect(find("greenwood_bark").inputs).toEqual({ greenwood_bark: 4 });
    expect(find("gold_ore").outputs).toEqual({ gold_ingot: 1 });
    expect(find("rough_ruby").inputs).toEqual({ rough_ruby: 2 });
  });

  it("lumber trips feed one station, mining feeds two", () => {
    const stations = (type: string) => new Set(EXPEDITION_TYPES.find((t) => t.id === type)!.loot.map((l) => item(l.item).station));
    expect([...stations("logging")]).toEqual(["woodcutting"]);
    expect([...stations("fishing")]).toEqual(["cookery"]);
    expect(stations("mining")).toEqual(new Set(["smelter", "gem_refinery"]));
    expect(stations("hunting")).toEqual(new Set(["cookery", "leatherworks", "bonecarver"]));
  });
});

describe("refining jobs", () => {
  const withStation = (id: string, level = 1) => {
    const s = newGame(DATA, 0, 1);
    s.buildings[id] = level;
    return s;
  };

  it("needs the station built, and a high enough level for rarer recipes", () => {
    const s = newGame(DATA, 0, 1);
    expect(refineBlocker(s, find("greenwood_log"))).toMatch(/Build the Woodcutting Station/);
    s.buildings.woodcutting = 1;
    expect(refineBlocker(s, find("greenwood_log"))).toBeNull();
    s.inventory.runewood_log = 9;
    expect(refineBlocker(s, find("runewood_log"))).toMatch(/level 2/);
    s.inventory.prismwood_log = 9;
    s.buildings.woodcutting = 2;
    expect(refineBlocker(s, find("prismwood_log"))).toMatch(/level 3/);
  });

  it("pays inputs up front, delivers outputs when the timer ends", () => {
    const s = withStation("woodcutting");
    s.inventory.greenwood_log = 10;
    const plank = s.inventory.greenwood_plank ?? 0;
    expect(maxCraftable(s, find("greenwood_log"))).toBe(3);
    const job = startRefine(s, find("greenwood_log").id, 3, 1000);
    expect(s.inventory.greenwood_log).toBe(1);
    expect(job.doneAt).toBe(1000 + craftMs(find("greenwood_log"), 3, 1));
    expect(completeRefining(s, job.doneAt - 1)).toEqual([]);
    expect(completeRefining(s, job.doneAt)).toHaveLength(1);
    expect(s.inventory.greenwood_plank).toBe(plank + 3);
    expect(s.refining).toEqual([]);
  });

  it("limits jobs to the station's slots; upgrades add slots and speed", () => {
    const s = withStation("smelter");
    s.inventory.copper_ore = 30;
    startRefine(s, find("copper_ore").id, 1, 0);
    expect(() => startRefine(s, find("copper_ore").id, 1, 0)).toThrow(/busy/);
    s.buildings.smelter = 3;
    startRefine(s, find("copper_ore").id, 1, 0);
    startRefine(s, find("copper_ore").id, 1, 0);
    expect(s.refining).toHaveLength(3);
    expect(craftMs(find("copper_ore"), 1, 3)).toBeLessThan(craftMs(find("copper_ore"), 1, 1));
  });

  it("steel takes iron and coal", () => {
    const s = withStation("smelter");
    s.inventory = { iron_ore: 4, coal: 1 };
    const steel = recipesFor("smelter").find((r) => "steel_ingot" in r.outputs)!;
    expect(maxCraftable(s, steel)).toBe(1);
    const job = startRefine(s, steel.id, 1, 0);
    completeRefining(s, job.doneAt);
    expect(s.inventory).toEqual({ iron_ore: 2, steel_ingot: 1 });
  });

  it("a fresh game can build the Woodcutting Station, make planks, then build the Cookery", () => {
    const s = newGame(DATA, 0, 1);
    const map = new IslandMap(s.islands);
    const open = (id: string) => {
      const t = map.tiles.find((t) => canPlaceBuilding(s, map, id, t.x, t.y))!;
      return { x: t.x, y: t.y, map };
    };
    const b = startUpgrade(s, "woodcutting", 0, open("woodcutting"));
    completeBuilds(s, b.doneAt);
    let t = b.doneAt;
    for (const id of ["greenwood_log", "greenwood_sticks"]) {
      const r = find(id);
      const j = startRefine(s, r.id, maxCraftable(s, r), t);
      t = j.doneAt;
      completeRefining(s, t);
    }
    expect(s.inventory.greenwood_plank).toBeGreaterThanOrEqual(4);
    s.gold = 100;
    const c = startUpgrade(s, "cookery", t, open("cookery"));
    completeBuilds(s, c.doneAt);
    expect(s.buildings.cookery).toBe(1);
  });
});

describe("v6 save migration", () => {
  it("renames old loot and drops what no longer exists", () => {
    const v = newGame(DATA, 0, 2) as unknown as Record<string, unknown>;
    delete v.refining;
    delete v.nextRefineId;
    v.version = 5;
    v.inventory = { pine_log: 4, river_fish: 2, river_shell: 9, copper_ore: 3, amethyst: 1, wild_berries: 5 };
    const out = migrate(v);
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.inventory).toEqual({ greenwood_log: 4, bluegill: 2, copper_ore: 3, rough_amethyst: 1, wild_berries: 5 });
    expect(out.refining).toEqual([]);
    expect(out.nextRefineId).toBe(1);
  });
});
