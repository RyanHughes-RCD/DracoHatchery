import { describe, expect, it } from "vitest";
import { DATA } from "../src/core/data";
import { startExpedition } from "../src/core/expeditions";
import { sellBlocker, sellDragon, sellPrice, SellError, statTotal } from "../src/core/selling";
import { newGame } from "../src/core/state";

const B = DATA.balance;
const fresh = () => newGame(DATA, 0, 1);

describe("selling dragons", () => {
  it("prices dragons by tier, stats and generation", () => {
    const s = fresh();
    const d = s.dragons[0];
    const base = sellPrice(d, B);
    expect(base).toBe(Math.round(B.selling.base + B.selling.perStatPoint * statTotal(d) + B.selling.perGeneration * d.generation));
    expect(sellPrice({ ...d, element: "infinity" }, B)).toBeGreaterThan(base);
    expect(sellPrice({ ...d, generation: d.generation + 2 }, B)).toBeGreaterThan(base);
  });

  it("removes the dragon and banks its price", () => {
    const s = fresh();
    s.gold = 0;
    const d = s.dragons[0];
    const price = sellPrice(d, B);
    expect(sellDragon(s, d.id, 0, B)).toBe(price);
    expect(s.gold).toBe(price);
    expect(s.dragons.find((x) => x.id === d.id)).toBeUndefined();
  });

  it("won't sell dragons on expeditions, the last few, or past the gold cap", () => {
    const s = fresh();
    s.gold = 0;
    const [a] = s.dragons;
    startExpedition(s, "gathering", "short", [a.id], 0, 1, B);
    expect(sellBlocker(s, a.id, 1, B)).toMatch(/expedition/);
    expect(() => sellDragon(s, a.id, 1, B)).toThrow(SellError);
    s.gold = 1e9;
    expect(sellBlocker(s, s.dragons[1].id, 1, B)).toMatch(/Storehouse/);
    s.gold = 0;
    s.dragons = s.dragons.slice(0, B.selling.keepAtLeast);
    expect(sellBlocker(s, s.dragons[1].id, 1, B)).toMatch(/at least/);
  });
});
