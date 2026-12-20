import { describe, expect, it } from "vitest";
import { DATA } from "../src/core/data";
import {
  claimExpedition,
  totalGold,
  dragonsAway,
  encountersSoFar,
  endAt,
  EXPEDITION_TYPES,
  ExpeditionError,
  resolveEncounters,
  startExpedition,
  totalLoot,
  type Expedition,
  lengthRarity,
  rarityMultiplier,
} from "../src/core/expeditions";
import { feed, FeedError } from "../src/core/feeding";
import { isItem, item } from "../src/core/items";
import { newGame } from "../src/core/state";

const B = DATA.balance;
const MIN = 60_000;

function fresh(seed = 1) {
  return newGame(DATA, 0, seed);
}

describe("expedition data", () => {
  it("has 5 types with at least 5 encounter templates each", () => {
    expect(EXPEDITION_TYPES.map((t) => t.id).sort()).toEqual(["fishing", "gathering", "hunting", "logging", "mining"]);
    for (const t of EXPEDITION_TYPES) {
      expect(t.encounters.length).toBeGreaterThanOrEqual(5);
      for (const e of t.encounters) {
        expect(e.text).toContain("{dragon}");
        expect(e.great && e.good && e.poor).toBeTruthy();
      }
    }
  });

  it("only drops real items, with food from fishing and hunting", () => {
    for (const t of EXPEDITION_TYPES) for (const l of t.loot) expect(isItem(l.item), l.item).toBe(true);
    const cats = (id: string) => new Set(EXPEDITION_TYPES.find((t) => t.id === id)!.loot.map((l) => item(l.item).category));
    // Expeditions bring raw loot only; food and building goods come from refining.
    expect([...cats("fishing")]).toEqual(["fish"]);
    expect(cats("hunting")).toEqual(new Set(["meat", "hide", "bone"]));
    expect([...cats("mining")].every((c) => c === "ore" || c === "gem")).toBe(true);
    expect([...cats("logging")]).toEqual(["wood"]);
  });
});

describe("expeditions", () => {
  it("timing: one encounter every encounterMinutes", () => {
    const s = fresh();
    const e = startExpedition(s, "fishing", "medium", [2], 1000, 42, B);
    expect(e.encounterCount).toBe(12);
    expect(endAt(e)).toBe(1000 + 12 * B.expeditions.encounterMinutes * MIN);
    expect(encountersSoFar(e, 1000, B)).toHaveLength(0);
    expect(encountersSoFar(e, 1000 + 5 * MIN, B)).toHaveLength(1);
    expect(encountersSoFar(e, 1000 + 29 * MIN, B)).toHaveLength(5);
    expect(encountersSoFar(e, endAt(e) + 10 * 3600_000, B)).toHaveLength(12);
  });

  it("stronger parties find rarer loot, with a bonus that levels off", () => {
    const m = (p: number) => rarityMultiplier(p, "epic", B);
    expect(rarityMultiplier(50, "common", B)).toBe(1);
    expect(m(20)).toBeCloseTo(1 + B.expeditions.rarityBoost.epic); // the old formula's value at power 20
    expect(m(40)).toBeGreaterThan(m(20));
    expect(m(250)).toBeGreaterThan(m(100));
    expect(m(250)).toBeLessThan(1 + B.expeditions.rarityBoost.epic * B.expeditions.rarityMaxBonus);
  });

  it("short trips rarely find rare things; longer trips find them more", () => {
    expect(lengthRarity("short", "common", B)).toBe(1);
    const order = B.expeditions.lengths.map((l) => l.id);
    for (const r of ["uncommon", "rare", "epic"] as const) {
      const scale = order.map((id) => lengthRarity(id, r, B));
      for (let i = 1; i < scale.length; i++) expect(scale[i]).toBeGreaterThan(scale[i - 1]);
    }
    expect(lengthRarity("short", "rare", B)).toBeLessThan(lengthRarity("short", "uncommon", B));
  });

  it("is deterministic: the same seed and party give the same log and loot", () => {
    const a = startExpedition(fresh(), "mining", "long", [3], 0, 777, B);
    const b: Expedition = JSON.parse(JSON.stringify(a));
    b.id = 999; // different cache key, same inputs
    const ra = resolveEncounters(a, B), rb = resolveEncounters(b, B);
    expect(rb.map((x) => [x.text, x.outcome, x.loot])).toEqual(ra.map((x) => [x.text, x.outcome, x.loot]));
    const c = { ...b, id: 1000, seed: 778 };
    expect(resolveEncounters(c, B).map((x) => x.text)).not.toEqual(ra.map((x) => x.text));
  });

  it("never names loot in the log text", () => {
    const s = fresh();
    for (const t of EXPEDITION_TYPES) {
      s.expeditions = [];
      s.buildings.expedition_gate = 3;
      const e = startExpedition(s, t.id, "epic", [1, 2, 3], 0, 5, B);
      for (const enc of resolveEncounters(e, B)) {
        const words = `${enc.text} ${enc.outcomeText}`.toLowerCase();
        for (const id of Object.keys(enc.loot)) expect(words).not.toContain(item(id).name.toLowerCase());
      }
    }
  });

  it("stronger parties do better on average", () => {
    const score = (stat: number) => {
      let great = 0, rare = 0;
      for (let seed = 0; seed < 300; seed++) {
        const s = fresh();
        s.dragons[1].stats.fishing = stat;
        const e = startExpedition(s, "fishing", "medium", [2], 0, seed, B);
        const enc = resolveEncounters(e, B);
        great += enc.filter((x) => x.outcome === "great").length;
        const loot = totalLoot(enc);
        for (const [id, n] of Object.entries(loot)) if (item(id).rarity === "rare" || item(id).rarity === "epic") rare += n;
      }
      return { great, rare };
    };
    const weak = score(3), strong = score(30);
    expect(strong.great).toBeGreaterThan(weak.great * 1.5);
    expect(strong.rare).toBeGreaterThan(weak.rare);
  });

  it("gathering trips find bags of stray coins, banked up to the Storehouse's cap", () => {
    let found = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const e = startExpedition(fresh(), "gathering", "long", [1, 2], 0, seed, B);
      const encs = resolveEncounters(e, B);
      for (const enc of encs) if (enc.gold) expect(enc.gold).toBeGreaterThanOrEqual(8), expect(enc.gold).toBeLessThanOrEqual(20);
      found += totalGold(encs);
    }
    expect(found).toBeGreaterThan(0);
    const s = fresh();
    const e = startExpedition(s, "gathering", "long", [1, 2], 0, 3, B);
    const coins = totalGold(resolveEncounters(e, B));
    s.gold = 0;
    expect(claimExpedition(s, e.id, endAt(e), B).gold).toBe(coins);
    expect(s.gold).toBe(coins);
    const full = fresh();
    const e2 = startExpedition(full, "gathering", "long", [1, 2], 0, 3, B);
    full.gold = 1e9;
    expect(claimExpedition(full, e2.id, endAt(e2), B).gold).toBe(0);
  });

  it("keeps dragons away until the end, then unpacks loot into the bag", () => {
    const s = fresh();
    const e = startExpedition(s, "logging", "short", [1, 4], 0, 9, B);
    expect(dragonsAway(s, 1).has(1)).toBe(true);
    expect(() => feed(s, 1, "mining", "grilled_fish", 1, B, 1)).toThrow(FeedError);
    expect(() => claimExpedition(s, e.id, endAt(e) - 1, B)).toThrow(ExpeditionError);
    expect(dragonsAway(s, endAt(e)).size).toBe(0);
    const expected = totalLoot(resolveEncounters(e, B));
    const before = { ...s.inventory };
    const { loot: got, gold } = claimExpedition(s, e.id, endAt(e), B);
    expect(got).toEqual(expected);
    expect(gold).toBe(0); // only gathering trips find coin bags
    for (const [id, n] of Object.entries(got)) expect(s.inventory[id]).toBe((before[id] ?? 0) + n);
    expect(s.expeditions).toHaveLength(0);
    expect(new Set(s.foundItems)).toEqual(new Set(Object.keys(got)));
    expect(() => claimExpedition(s, e.id, endAt(e), B)).toThrow(ExpeditionError);
  });

  it("enforces party size, busy dragons and the active limit", () => {
    const s = fresh();
    expect(() => startExpedition(s, "fishing", "short", [], 0, 1, B)).toThrow(ExpeditionError);
    expect(() => startExpedition(s, "fishing", "short", [1, 2, 3, 4], 0, 1, B)).toThrow(/At most/);
    startExpedition(s, "fishing", "short", [1], 0, 1, B);
    expect(() => startExpedition(s, "mining", "short", [1], 0, 1, B)).toThrow(/already out/);
    startExpedition(s, "mining", "short", [2], 0, 1, B);
    expect(() => startExpedition(s, "hunting", "short", [3], 0, 1, B)).toThrow(/only have/);
  });

  it("freezes the party's stats at departure", () => {
    const s = fresh();
    const e = startExpedition(s, "hunting", "medium", [6], 0, 3, B);
    const before = resolveEncounters(e, B).map((x) => x.outcome);
    s.dragons[5].stats.hunting = 50;
    const again = resolveEncounters({ ...e, id: 555 }, B).map((x) => x.outcome);
    expect(again).toEqual(before);
  });
});
