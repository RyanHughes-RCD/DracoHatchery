import { describe, expect, it } from "vitest";
import { DATA } from "../src/core/data";
import { feed, FeedError, nutritionFor, renameDragon, xpToNext } from "../src/core/feeding";
import { ITEMS } from "../src/core/items";
import { migrate } from "../src/core/save";
import { newGame } from "../src/core/state";

const B = DATA.balance;

describe("items", () => {
  it("every food has nutrition, every item has a known category", () => {
    for (const it of ITEMS) {
      expect(["food", "material", "ore", "gem", "wood", "resin"]).toContain(it.category);
      if (it.category === "food") expect(it.nutrition).toBeGreaterThan(0);
    }
  });
});

describe("feeding", () => {
  it("costs more XP for higher stats", () => {
    expect(xpToNext(1, B)).toBe(B.feeding.xpBase);
    expect(xpToNext(20, B)).toBeGreaterThan(xpToNext(10, B));
  });

  it("gives bonus nutrition for the matching stat", () => {
    expect(nutritionFor("river_fish", "fishing", B)).toBeGreaterThan(nutritionFor("river_fish", "mining", B));
    expect(nutritionFor("copper_ore", "mining", B)).toBe(0);
  });

  it("raises a stat, consumes food and carries leftover XP", () => {
    const s = newGame(DATA, 0, 1);
    const d = s.dragons[0];
    d.stats.mining = 1;
    d.statXp.mining = 0;
    s.inventory.river_fish = 5;
    const r = feed(s, d.id, "mining", "river_fish", 3, B); // 3 x 3 xp = 9; costs 4 then 4
    expect(r.eaten).toBe(3);
    expect(r.gained).toBe(2);
    expect(d.stats.mining).toBe(3);
    expect(d.statXp.mining).toBe(9 - xpToNext(1, B) - xpToNext(2, B));
    expect(s.inventory.river_fish).toBe(2);
  });

  it("removes used-up items and stops at the stat cap", () => {
    const s = newGame(DATA, 0, 1);
    const d = s.dragons[0];
    d.stats.fishing = B.stats.maxPerStat - 1;
    d.statXp.fishing = 0;
    s.inventory.golden_trout = 50;
    const r = feed(s, d.id, "fishing", "golden_trout", 50, B);
    expect(r.maxed).toBe(true);
    expect(d.stats.fishing).toBe(B.stats.maxPerStat);
    expect(r.eaten).toBeLessThan(50);
    expect(() => feed(s, d.id, "fishing", "golden_trout", 1, B)).toThrow(FeedError);
    s.inventory = { river_fish: 1 };
    feed(s, d.id, "mining", "river_fish", 5, B);
    expect(s.inventory.river_fish).toBeUndefined();
    expect(() => feed(s, d.id, "mining", "river_fish", 1, B)).toThrow(/no River Fish/);
  });

  it("refuses non-food", () => {
    const s = newGame(DATA, 0, 1);
    s.inventory.copper_ore = 3;
    expect(() => feed(s, 1, "mining", "copper_ore", 1, B)).toThrow(FeedError);
  });

  it("renames with limits", () => {
    const s = newGame(DATA, 0, 1);
    expect(renameDragon(s, 1, "  Sir   Puff ", B)).toBe("Sir Puff");
    expect(() => renameDragon(s, 1, " ", B)).toThrow(FeedError);
    expect(() => renameDragon(s, 1, "x".repeat(B.stats.nameMaxLength + 1), B)).toThrow(FeedError);
  });
});

describe("save migration from v1", () => {
  it("adds feeding progress and starter food to M1 saves", () => {
    const v2 = newGame(DATA, 0, 4);
    const v1 = JSON.parse(JSON.stringify({ ...v2, version: 1, inventory: {} }));
    for (const d of v1.dragons) (delete d.statXp, delete d.restUntil);
    delete v1.eggs;
    delete v1.expeditions;
    const out = migrate(v1);
    expect(out.version).toBe(4);
    expect(out.expeditions).toEqual([]);
    expect(out.eggs).toEqual([]);
    expect(out.nextEggId).toBe(1);
    expect(out.dragons.every((d) => d.restUntil === 0)).toBe(true);
    expect(out.dragons[0].statXp).toEqual({ gathering: 0, hunting: 0, mining: 0, logging: 0, fishing: 0 });
    expect(out.inventory).toEqual(B.start.inventory);
    expect(out.dragons[0].stats).toEqual(v2.dragons[0].stats);
  });
});
