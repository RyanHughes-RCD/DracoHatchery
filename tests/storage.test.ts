import { describe, expect, it } from "vitest";
import buildingsJson from "../src/data/buildings.json";
import { hatchEgg, roomLeft } from "../src/core/breeding";
import { effects } from "../src/core/buildings";
import { DATA } from "../src/core/data";
import { Elements } from "../src/core/elements";
import { startExpedition } from "../src/core/expeditions";
import { migrate } from "../src/core/save";
import { sellDragon } from "../src/core/selling";
import { buyEgg, buyEggBlocker, eggPrice, ShopError } from "../src/core/shop";
import { newGame, SAVE_VERSION } from "../src/core/state";
import { retrieveBlocker, retrieveDragon, storeBlocker, storeDragon, StorageError } from "../src/core/storage";

const B = DATA.balance;
const E = new Elements(DATA);
const fresh = () => newGame(DATA, 0, 1);

describe("dragon storage", () => {
  it("moves dragons out of the nest's count and back", () => {
    const s = fresh();
    const d = s.dragons[0];
    const room = roomLeft(s);
    storeDragon(s, d.id, 0, B);
    expect(s.dragons.find((x) => x.id === d.id)).toBeUndefined();
    expect(s.storage.map((x) => x.id)).toEqual([d.id]);
    expect(roomLeft(s)).toBe(room + 1);
    retrieveDragon(s, d.id, 0, B);
    expect(s.storage).toEqual([]);
    expect(s.dragons.some((x) => x.id === d.id)).toBe(true);
  });

  it("won't store dragons on expeditions or the last few", () => {
    const s = fresh();
    const [a] = s.dragons;
    startExpedition(s, "gathering", "short", [a.id], 0, 1, B);
    expect(storeBlocker(s, a.id, 1, B)).toMatch(/expedition/);
    expect(() => storeDragon(s, a.id, 1, B)).toThrow(StorageError);
    const t = fresh();
    t.dragons = t.dragons.slice(0, B.selling.keepAtLeast);
    expect(storeBlocker(t, t.dragons[0].id, 0, B)).toMatch(/Keep at least/);
  });

  it("needs room in the nest to take a dragon out", () => {
    const s = fresh();
    const d = s.dragons[0];
    storeDragon(s, d.id, 0, B);
    const filler = s.dragons[0];
    while (roomLeft(s) > 0) s.dragons.push({ ...filler, id: s.nextDragonId++ });
    expect(retrieveBlocker(s, d.id)).toMatch(/full/);
    expect(() => retrieveDragon(s, d.id, 0, B)).toThrow(StorageError);
  });

  it("sells stored dragons too", () => {
    const s = fresh();
    s.gold = 0;
    const d = s.dragons[0];
    storeDragon(s, d.id, 0, B);
    expect(sellDragon(s, d.id, 0, B)).toBeGreaterThan(0);
    expect(s.storage).toEqual([]);
  });

  it("migrates v11 saves with empty storage", () => {
    const s = fresh() as unknown as Record<string, unknown>;
    delete s.storage;
    s.version = 11;
    const out = migrate(s);
    expect(out.version).toBe(SAVE_VERSION);
    expect(out.storage).toEqual([]);
  });

  it("gives every nest level more room than before", () => {
    const nest = (buildingsJson as unknown as { buildings: Record<string, { levels: ({ effects: { maxDragons: number } } | null)[] }> }).buildings.nest.levels.slice(1).map((l) => l!.effects.maxDragons);
    expect(nest).toEqual([20, 35, 60]);
    expect(effects(fresh()).maxDragons).toBe(20);
  });
});

describe("egg shop", () => {
  it("sells generation-0 eggs of discovered elements", () => {
    const s = fresh();
    const el = s.discovered[0];
    s.gold = 10_000;
    const egg = buyEgg(s, el, 0, 7, E, B);
    expect(s.gold).toBe(10_000 - eggPrice(el, E, B));
    expect(egg.generation).toBe(0);
    expect(egg.element).toBe(el);
    expect(egg.hatchAt).toBeGreaterThan(0);
    const { dragon: baby } = hatchEgg(s, egg.id, "Pip", egg.hatchAt, B);
    expect(baby.generation).toBe(0);
    expect(baby.element).toBe(el);
  });

  it("won't sell undiscovered elements, past the Hatchery's size, or without gold", () => {
    const s = fresh();
    s.gold = 10_000;
    expect(buyEggBlocker(s, "infinity", E, B)).toMatch(/Discover/);
    const el = s.discovered[0];
    while (s.eggs.length < effects(s).maxEggs) buyEgg(s, el, 0, 1, E, B);
    expect(() => buyEgg(s, el, 0, 1, E, B)).toThrow(ShopError);
    const t = fresh();
    t.gold = 0;
    expect(buyEggBlocker(t, el, E, B)).toMatch(/costs/);
  });
});
