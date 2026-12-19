import { describe, expect, it } from "vitest";
import { breed, breedingOutcomes, BreedingError, hatchEgg, hatchMs, roomLeft } from "../src/core/breeding";
import { effects } from "../src/core/buildings";
import { DATA } from "../src/core/data";
import { Elements } from "../src/core/elements";
import { startExpedition } from "../src/core/expeditions";
import { newGame } from "../src/core/state";

const B = DATA.balance;
const E = new Elements(DATA);
const MIN = 60_000;
const byElement = (s: ReturnType<typeof newGame>, el: string) => s.dragons.find((d) => d.element === el)!.id;

describe("breeding odds", () => {
  it("uses 25/25/50 with a recipe, 50/50 without, 100% for the same element", () => {
    expect(breedingOutcomes(E, "fire", "water", B)).toEqual([
      { element: "fire", chance: 0.25 },
      { element: "water", chance: 0.25 },
      { element: "steam", chance: 0.5 },
    ]);
    const noRecipe = E.list.find((x) => x.tier > 0 && !E.combine("fire", x.id))!;
    expect(breedingOutcomes(E, "fire", noRecipe.id, B).map((o) => o.chance)).toEqual([0.5, 0.5]);
    expect(breedingOutcomes(E, "fire", "fire", B)).toEqual([{ element: "fire", chance: 1 }]);
  });

  it("every recipe in the spreadsheet can actually be bred", () => {
    for (const e of E.list) if (e.parents) expect(breedingOutcomes(E, e.parents[0], e.parents[1], B).map((o) => o.element)).toContain(e.id);
  });

  it("a kind's first egg takes 6 hours, later ones 3, sped up by the Hatchery", () => {
    expect(hatchMs(true, B)).toBe(6 * 60 * MIN);
    expect(hatchMs(false, B)).toBe(3 * 60 * MIN);
    expect(hatchMs(true, B, 70)).toBe(Math.round(6 * 60 * MIN * 0.7));
    const s = newGame(DATA, 0, 1);
    let i = 0, egg;
    do egg = breed(newGame(DATA, 0, 1), byElement(s, "fire"), byElement(s, "water"), 0, i++, E, B);
    while (egg.element !== "steam");
    expect(egg.hatchAt).toBe(6 * 60 * MIN); // steam is new
    do egg = breed(newGame(DATA, 0, 1), byElement(s, "fire"), byElement(s, "water"), 0, i++, E, B);
    while (egg.element !== "fire");
    expect(egg.hatchAt).toBe(3 * 60 * MIN); // fire you already have
  });

  it("later generations roll higher stats, up to the cap", () => {
    const avg = (gen: number) => {
      let sum = 0;
      for (let i = 0; i < 200; i++) {
        const s = newGame(DATA, 0, 1);
        for (const d of s.dragons) d.generation = gen;
        const egg = breed(s, byElement(s, "fire"), byElement(s, "water"), 0, i, E, B);
        expect(egg.generation).toBe(gen + 1);
        expect(Math.max(...Object.values(egg.stats))).toBeLessThanOrEqual(B.stats.maxPerStat);
        sum += Object.values(egg.stats).reduce((a, b) => a + b, 0);
      }
      return sum / 200;
    };
    const first = avg(0), tenth = avg(9);
    // A baby's fresh roll has creationPoints + pointsPerGeneration x its generation; half its stats come from it.
    expect(tenth - first).toBeGreaterThan(0.4 * 9 * B.stats.pointsPerGeneration);
  });

  it("produces roughly the right share of combined babies", () => {
    let combined = 0;
    const n = 2000;
    for (let i = 0; i < n; i++) {
      const s = newGame(DATA, 0, 1);
      if (breed(s, byElement(s, "fire"), byElement(s, "water"), 0, i, E, B).element === "steam") combined++;
    }
    expect(combined / n).toBeGreaterThan(0.46);
    expect(combined / n).toBeLessThan(0.54);
  });
});

describe("eggs and hatching", () => {
  it("lays a deterministic egg, rests the parents and hatches into a new dragon", () => {
    const s = newGame(DATA, 0, 2);
    const a = byElement(s, "fire"), b = byElement(s, "water");
    const egg = breed(s, a, b, 1000, 99, E, B);
    const again = breed(newGame(DATA, 0, 2), a, b, 1000, 99, E, B);
    expect(again).toEqual(egg);
    expect(egg.generation).toBe(1);
    expect(s.dragons.find((d) => d.id === a)!.restUntil).toBe(1000 + effects(s).restMinutes * MIN);
    expect(() => breed(s, a, b, 2000, 1, E, B)).toThrow(/resting/);

    expect(() => hatchEgg(s, egg.id, "", egg.hatchAt - 1, B)).toThrow(BreedingError);
    const before = s.dragons.length;
    const { dragon } = hatchEgg(s, egg.id, "  Sizzle ", egg.hatchAt, B);
    expect(s.dragons).toHaveLength(before + 1);
    expect(s.eggs).toHaveLength(0);
    expect(dragon).toMatchObject({ name: "Sizzle", element: egg.element, stats: egg.stats, parentIds: [a, b], generation: 1 });
    expect(() => hatchEgg(s, egg.id, "", egg.hatchAt, B)).toThrow(/already/);
  });

  it("discovers a new element the first time it hatches", () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = newGame(DATA, 0, 3);
      const egg = breed(s, byElement(s, "fire"), byElement(s, "water"), 0, seed, E, B);
      if (egg.element !== "steam") continue;
      expect(s.discovered).not.toContain("steam");
      const r = hatchEgg(s, egg.id, "", egg.hatchAt, B);
      expect(r.discovered).toBe(true);
      expect(s.discovered).toContain("steam");
      return;
    }
    throw new Error("no steam egg in 200 seeds");
  });

  it("babies inherit from their parents' stats", () => {
    const s = newGame(DATA, 0, 5);
    const a = s.dragons.find((d) => d.element === "water")!, b = s.dragons.find((d) => d.element === "earth")!;
    a.stats.mining = b.stats.mining = B.stats.maxPerStat;
    const egg = breed(s, a.id, b.id, 0, 7, E, B);
    expect(egg.stats.mining).toBeGreaterThanOrEqual(Math.round(B.breeding.inheritShare * B.stats.maxPerStat));
    for (const v of Object.values(egg.stats)) expect(v).toBeLessThanOrEqual(B.stats.maxPerStat);
  });

  it("refuses dragons that are away, the same dragon twice, and a full nest", () => {
    const s = newGame(DATA, 0, 6);
    const [d1, d2, d3, d4, d5, d6] = s.dragons.map((d) => d.id);
    expect(() => breed(s, d1, d1, 0, 1, E, B)).toThrow(/two different/);
    startExpedition(s, "fishing", "short", [d6], 0, 1, B);
    expect(() => breed(s, d1, d6, 0, 1, E, B)).toThrow(/expedition/);
    breed(s, d1, d2, 0, 1, E, B);
    breed(s, d3, d4, 0, 2, E, B);
    expect(s.eggs).toHaveLength(effects(s).maxEggs);
    expect(() => breed(s, d5, d6, 60 * MIN, 3, E, B)).toThrow(/Hatchery holds/);
    expect(roomLeft(s)).toBe(effects(s).maxDragons - 6 - 2);
  });
});
