import { describe, expect, it } from "vitest";
import { DATA } from "../src/core/data";
import { feed, FeedError, nutritionFor, renameDragon, xpToNext } from "../src/core/feeding";
import { ITEMS } from "../src/core/items";
import { migrate } from "../src/core/save";
import { newGame, SAVE_VERSION } from "../src/core/state";

const B = DATA.balance;

describe("items", () => {
  it("every food has nutrition, every item has a known category", () => {
    for (const it of ITEMS) {
      expect(["food", "plank", "ingot", "cut_gem", "leather", "craft", "material", "wood", "ore", "gem", "fish", "meat", "hide", "bone", "forage"]).toContain(it.category);
      if (it.category === "food") expect(it.nutrition).toBeGreaterThan(0);
      else expect(it.nutrition).toBeUndefined();
    }
  });
});

describe("feeding", () => {
  it("costs more XP for higher stats", () => {
    expect(xpToNext(1, B)).toBe(B.feeding.xpBase);
    expect(xpToNext(20, B)).toBeGreaterThan(xpToNext(10, B));
  });

  it("gives bonus nutrition for the matching stat", () => {
    expect(nutritionFor("grilled_fish", "fishing", B)).toBeGreaterThan(nutritionFor("grilled_fish", "mining", B));
    expect(nutritionFor("copper_ore", "mining", B)).toBe(0);
    // Raw catches have to be cooked first.
    expect(nutritionFor("bluegill", "fishing", B)).toBe(0);
  });

  it("raises a stat, consumes food and carries leftover XP", () => {
    const s = newGame(DATA, 0, 1);
    const d = s.dragons[0];
    d.stats.mining = 1;
    d.statXp.mining = 0;
    s.inventory.grilled_fish = 5;
    const xp = 3 * nutritionFor("grilled_fish", "mining", B);
    let left = xp, level = 1;
    while (left >= xpToNext(level, B)) left -= xpToNext(level++, B);
    const r = feed(s, d.id, "mining", "grilled_fish", 3, B);
    expect(r.eaten).toBe(3);
    expect(r.gained).toBe(level - 1);
    expect(d.stats.mining).toBe(level);
    expect(d.statXp.mining).toBe(left);
    expect(s.inventory.grilled_fish).toBe(2);
  });

  it("removes used-up items and stops at the stat cap", () => {
    const s = newGame(DATA, 0, 1);
    const d = s.dragons[0];
    d.stats.fishing = B.stats.maxPerStat - 1;
    d.statXp.fishing = 0;
    s.inventory.fish_feast = 50;
    const r = feed(s, d.id, "fishing", "fish_feast", 50, B);
    expect(r.maxed).toBe(true);
    expect(d.stats.fishing).toBe(B.stats.maxPerStat);
    expect(r.eaten).toBeLessThan(50);
    expect(() => feed(s, d.id, "fishing", "fish_feast", 1, B)).toThrow(FeedError);
    s.inventory = { grilled_fish: 1 };
    feed(s, d.id, "mining", "grilled_fish", 5, B);
    expect(s.inventory.grilled_fish).toBeUndefined();
    expect(() => feed(s, d.id, "mining", "grilled_fish", 1, B)).toThrow(/no Grilled Fish/);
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
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.refining).toEqual([]);
    expect(out.expeditions).toEqual([]);
    expect(out.eggs).toEqual([]);
    expect(out.nextEggId).toBe(1);
    expect(out.dragons.every((d) => d.restUntil === 0)).toBe(true);
    expect(out.dragons[0].statXp).toEqual({ gathering: 0, hunting: 0, mining: 0, logging: 0, fishing: 0 });
    expect(out.inventory).toEqual(B.start.inventory);
    expect(out.dragons[0].stats).toEqual(v2.dragons[0].stats);
  });
});
