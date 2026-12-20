import { describe, expect, it } from "vitest";
import { GameClock } from "../src/core/clock";
import { occupiedTiles } from "../src/core/buildings";
import { DATA, STAT_NAMES } from "../src/core/data";
import { rollStats } from "../src/core/dragons";
import { Elements } from "../src/core/elements";
import { IslandMap, tileToWorld, worldToTile } from "../src/core/map";
import { hashSeed, Rng } from "../src/core/rng";
import { exportText, importText, migrate, SaveError } from "../src/core/save";
import { newGame, SAVE_VERSION } from "../src/core/state";

const elements = new Elements(DATA);

describe("data files", () => {
  it("loads all 79 elements from the spreadsheet, 6 of them base", () => {
    expect(DATA.elements).toHaveLength(79);
    expect(DATA.elements.filter((e) => e.base).map((e) => e.id)).toEqual(["fire", "water", "earth", "air", "light", "shadow"]);
  });

  it("has a sprite for every element", () => {
    for (const e of DATA.elements) expect(DATA.sprites[e.id], e.id).toBeDefined();
  });

  it("knows recipes in either order", () => {
    expect(elements.combine("fire", "water")).toBe("steam");
    expect(elements.combine("water", "fire")).toBe("steam");
    expect(elements.combine("spirit", "wood")).toBe("spiritwood");
    expect(elements.combine("fire", "fire")).toBeNull();
  });
});

describe("rng", () => {
  it("is deterministic per seed", () => {
    const a = new Rng(42), b = new Rng(42);
    const xs = Array.from({ length: 20 }, () => a.next());
    expect(Array.from({ length: 20 }, () => b.next())).toEqual(xs);
    expect(new Rng(43).next()).not.toBe(xs[0]);
  });
  it("hashes strings stably", () => {
    expect(hashSeed("expedition-1:3")).toBe(hashSeed("expedition-1:3"));
    expect(hashSeed("a")).not.toBe(hashSeed("b"));
  });
});

describe("stats", () => {
  it("spends exactly the creation points, within limits", () => {
    const rng = new Rng(1);
    for (const e of DATA.elements) {
      const s = rollStats(rng, elements.affinity(e.id), DATA.balance);
      const total = STAT_NAMES.reduce((a, k) => a + s[k], 0);
      expect(total).toBe(DATA.balance.stats.creationPoints);
      for (const k of STAT_NAMES) expect(s[k]).toBeGreaterThanOrEqual(DATA.balance.stats.minPerStat);
    }
  });

  it("biases towards the element's affinity (water leans fishing)", () => {
    const rng = new Rng(7);
    let fishing = 0, mining = 0;
    for (let i = 0; i < 2000; i++) {
      const s = rollStats(rng, elements.affinity("water"), DATA.balance);
      fishing += s.fishing;
      mining += s.mining;
    }
    expect(fishing).toBeGreaterThan(mining * 3);
  });

  it("gives combined elements the average of their parents' affinities", () => {
    const steam = elements.affinity("steam"), fire = elements.affinity("fire"), water = elements.affinity("water");
    for (const k of STAT_NAMES) expect(steam[k]).toBeCloseTo((fire[k] + water[k]) / 2);
    for (const e of DATA.elements) for (const k of STAT_NAMES) expect(elements.affinity(e.id)[k]).toBeGreaterThan(0);
  });
});

describe("new game", () => {
  it("starts with one adult of each base element and discovers them", () => {
    const s = newGame(DATA, 1000, 99);
    expect(s.dragons.map((d) => d.element)).toEqual(["fire", "water", "earth", "air", "light", "shadow"]);
    expect(s.discovered).toHaveLength(6);
    expect(s.version).toBe(SAVE_VERSION);
  });
  it("is reproducible from a seed", () => {
    expect(newGame(DATA, 1000, 5)).toEqual(newGame(DATA, 1000, 5));
  });
});

describe("saves", () => {
  it("round-trips through backup text", () => {
    const s = newGame(DATA, 1000, 3);
    expect(importText(exportText(s))).toEqual(s);
    expect(importText(JSON.stringify(s))).toEqual(s);
  });

  it("rejects damaged or foreign text", () => {
    expect(() => importText("hello")).toThrow(SaveError);
    expect(() => importText("DRACOHATCHERY:@@@")).toThrow(SaveError);
    expect(() => importText('{"version":1}')).toThrow(SaveError);
  });

  it("refuses saves from a newer version", () => {
    const s = { ...newGame(DATA, 1000, 3), version: SAVE_VERSION + 1 };
    expect(() => migrate(s)).toThrow(/newer version/);
  });

  it("runs migrations in order up to the target version", () => {
    const s = { ...newGame(DATA, 1000, 3), version: 1 } as Record<string, unknown> & { version: number };
    const steps = {
      1: (x: typeof s) => ({ ...x, version: 2, a: 1 }),
      2: (x: typeof s) => ({ ...x, version: 3, b: (x.a as number) + 1 }),
    };
    const out = migrate(s, 3, steps) as unknown as Record<string, unknown>;
    expect(out.version).toBe(3);
    expect(out.b).toBe(2);
  });
});

describe("map", () => {
  it("starts with the home island, with room to roam around the buildings", () => {
    const s = newGame(DATA, 1000, 11);
    const a = new IslandMap(s.islands);
    expect(a.tiles.every((t) => t.island === "home")).toBe(true);
    expect(a.tiles.length).toBeGreaterThan(70);
    a.setReserved(occupiedTiles(s, DATA));
    expect(a.roamableTiles().length).toBeGreaterThan(40);
    expect(a.roamableTiles().length).toBeLessThan(a.tiles.length);
  });

  it("converts between tiles and world pixels", () => {
    const w = tileToWorld(5.5, 3.25);
    const t = worldToTile(w.x, w.y);
    expect(t.x).toBeCloseTo(5.5);
    expect(t.y).toBeCloseTo(3.25);
  });
});

describe("clock", () => {
  it("adds debug skips to real time", () => {
    let real = 1000;
    const c = new GameClock(0, () => real);
    c.skip(500);
    real = 2000;
    expect(c.now()).toBe(2500);
    expect(c.offset).toBe(500);
  });
});
