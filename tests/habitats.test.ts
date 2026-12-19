import { describe, expect, it } from "vitest";
import { breed } from "../src/core/breeding";
import { DECORATIONS, effects, occupiedTiles } from "../src/core/buildings";
import { DATA } from "../src/core/data";
import { Elements } from "../src/core/elements";
import { favouriteBiome, habitats, HABITATS, lovesDecoration } from "../src/core/habitats";
import { islandDef, ISLANDS } from "../src/core/map";
import { newGame } from "../src/core/state";

const E = new Elements(DATA);
const B = DATA.balance;
const byElement = (s: ReturnType<typeof newGame>, el: string) => s.dragons.find((d) => d.element === el)!;
/** A free tile on an island, away from its buildings. */
const tileOn = (id: string, n = 0): [number, number] => {
  const t = islandDef(id).tiles;
  return t[(Math.floor(t.length / 2) + n * 7) % t.length];
};

describe("habitats", () => {
  it("gives every element exactly one favourite biome, and every biome an island", () => {
    const seen = new Map<string, number>();
    for (const b of Object.values(HABITATS.biomes)) for (const e of b.elements) seen.set(e, (seen.get(e) ?? 0) + 1);
    for (const e of E.list) expect(seen.get(e.id), e.id).toBe(1);
    expect([...seen.keys()].every((e) => E.has(e))).toBe(true);
    for (const biome of Object.keys(HABITATS.biomes)) expect(ISLANDS.some((i) => i.biome === biome), biome).toBe(true);
    for (const i of ISLANDS) expect(HABITATS.biomes[i.biome], i.id).toBeTruthy();
  });

  it("tags every decoration with real biomes, and gives every biome something to love", () => {
    for (const d of DECORATIONS) for (const b of d.biomes) expect(HABITATS.biomes[b], `${d.id}: ${b}`).toBeTruthy();
    for (const biome of Object.keys(HABITATS.biomes))
      expect(DECORATIONS.filter((d) => d.biomes.includes(biome) && d.biomes.length < 3).length, biome).toBeGreaterThanOrEqual(3);
  });

  it("makes dragons happy on their favourite biome and delighted with decor they love", () => {
    const s = newGame(DATA, 0, 1);
    expect(favouriteBiome("earth")).toBe("meadow");
    const h = habitats(s);
    expect(h.get(byElement(s, "earth").id)!.mood.id).toBe("happy");
    expect(h.get(byElement(s, "fire").id)!.mood.id).toBe("content");
    expect(h.get(byElement(s, "fire").id)!.island).toBe("home");

    s.decorations.push({ id: 1, type: "apple_tree", tile: tileOn("home", 0) }, { id: 2, type: "berry_tree", tile: tileOn("home", 1) });
    expect(lovesDecoration("earth", "apple_tree")).toBe(true);
    expect(habitats(s).get(byElement(s, "earth").id)!.mood.id).toBe("delighted");
  });

  it("moves dragons to the island they like best, and spreads the rest out", () => {
    const s = newGame(DATA, 0, 1);
    s.islands.push("ember_crag", "mossy_islet");
    const h = habitats(s);
    expect(h.get(byElement(s, "fire").id)!.island).toBe("ember_crag");
    expect(h.get(byElement(s, "fire").id)!.mood.id).toBe("happy");
    // Decor on the home island can win a dragon back.
    for (let i = 0; i < 3; i++) s.decorations.push({ id: 10 + i, type: "campfire", tile: tileOn("home", i) });
    expect(habitats(s).get(byElement(s, "fire").id)!.island).toBe("home");
    // Dragons with nothing they like are shared between islands.
    const islands = new Set([...habitats(s).values()].map((x) => x.island));
    expect(islands.size).toBeGreaterThan(1);
  });

  it("shortens a happy dragon's rest after breeding", () => {
    const s = newGame(DATA, 0, 1);
    const earth = byElement(s, "earth"), fire = byElement(s, "fire");
    breed(s, earth.id, fire.id, 0, 5, E, B);
    const rest = effects(s).restMinutes * 60_000;
    expect(fire.restUntil).toBe(rest);
    expect(earth.restUntil).toBeCloseTo(rest * 0.85);
  });
});

describe("tidying saves", () => {
  it("puts away decorations that stand off the grid or inside a lot", async () => {
    const { storeStrayDecorations } = await import("../src/core/save");
    const s = newGame(DATA, 0, 1);
    const taken = occupiedTiles(s, DATA);
    const ok = islandDef("home").tiles.find(([x, y]) => !taken.has(`${x},${y}`))!;
    s.decorations.push({ id: 1, type: "bench", tile: [999, 999] }, { id: 2, type: "bench", tile: ok }, { id: 3, type: "bench", tile: ok });
    storeStrayDecorations(s);
    expect(s.decorations.map((d) => d.tile)).toEqual([null, ok, null]);
  });
});
