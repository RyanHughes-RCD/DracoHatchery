// Where dragons like to live: each element's favourite biome, how comfortable a dragon is on each island,
// which island it settles on, and the mood (with its perks) that comfort gives. Data: habitats.json.
import habitatsJson from "../data/habitats.json";
import { decoration, DECORATIONS } from "./buildings";
import type { Dragon } from "./dragons";
import { islandDef, ISLANDS } from "./map";
import type { GameState } from "./state";

export interface MoodDef {
  id: string;
  name: string;
  minComfort: number;
  goldMultiplier: number;
  restMultiplier: number;
}

export interface Habitat {
  /** Island the dragon lives on. */
  island: string;
  comfort: number;
  mood: MoodDef;
  /** Whether that island is the dragon's favourite biome. */
  biomeMatch: boolean;
  /** Decorations it loves on that island. */
  lovedDecor: number;
}

export const HABITATS = habitatsJson as unknown as {
  biomeComfort: number;
  decorComfortMax: number;
  seekChance: number;
  moods: MoodDef[];
  biomes: Record<string, { name: string; elements: string[] }>;
};

const favourite = new Map<string, string>();
for (const [biome, b] of Object.entries(HABITATS.biomes)) for (const e of b.elements) favourite.set(e, biome);

/** The biome an element likes best. */
export function favouriteBiome(element: string): string {
  const b = favourite.get(element);
  if (!b) throw new Error(`Element "${element}" has no favourite biome in habitats.json`);
  return b;
}

export function biomeName(biome: string): string {
  return HABITATS.biomes[biome]?.name ?? biome;
}

/** Whether dragons of this element love the decoration. */
export function lovesDecoration(element: string, type: string): boolean {
  return decoration(type).biomes.includes(favouriteBiome(element));
}

const tileIsland = new Map<string, string>();
for (const isl of ISLANDS) for (const [x, y] of isl.tiles) tileIsland.set(`${x},${y}`, isl.id);

/** Island a tile belongs to, if any. */
export function islandAt(x: number, y: number): string | undefined {
  return tileIsland.get(`${x},${y}`);
}

export function moodFor(comfort: number): MoodDef {
  let best = HABITATS.moods[0];
  for (const m of HABITATS.moods) if (comfort >= m.minComfort && m.minComfort >= best.minComfort) best = m;
  return best;
}

/** How comfortable a dragon of this element is on an island, given the placed decorations. */
export function comfortOn(state: GameState, element: string, island: string): Omit<Habitat, "mood"> {
  const fav = favouriteBiome(element);
  const biomeMatch = islandDef(island).biome === fav;
  let lovedDecor = 0;
  for (const d of state.decorations)
    if (d.tile && islandAt(d.tile[0], d.tile[1]) === island && decoration(d.type).biomes.includes(fav)) lovedDecor++;
  const comfort = (biomeMatch ? HABITATS.biomeComfort : 0) + Math.min(lovedDecor, HABITATS.decorComfortMax);
  return { island, comfort, biomeMatch, lovedDecor };
}

let cache: { key: string; value: Map<number, Habitat> } | null = null;

/** Where every dragon lives and how it feels there. Deterministic for a given state. */
export function habitats(state: GameState): Map<number, Habitat> {
  const key = JSON.stringify([state.dragons.map((d) => [d.id, d.element]), state.islands, state.decorations]);
  if (cache?.key === key) return cache.value;
  const value = computeHabitats(state);
  cache = { key, value };
  return value;
}

function computeHabitats(state: GameState): Map<number, Habitat> {
  // Home first, so it wins ties between equally empty islands.
  const islands = ISLANDS.map((i) => i.id)
    .filter((id) => state.islands.includes(id))
    .sort((a, b) => (b === "home" ? 1 : 0) - (a === "home" ? 1 : 0));
  const count = new Map(islands.map((id) => [id, 0]));
  const out = new Map<number, Habitat>();
  for (const d of [...state.dragons].sort((a, b) => a.id - b.id)) {
    let best: Omit<Habitat, "mood"> | null = null;
    for (const id of islands) {
      const c = comfortOn(state, d.element, id);
      if (
        !best ||
        c.comfort > best.comfort ||
        (c.comfort === best.comfort && count.get(id)! < count.get(best.island)!)
      )
        best = c;
    }
    if (!best) continue;
    count.set(best.island, count.get(best.island)! + 1);
    out.set(d.id, { ...best, mood: moodFor(best.comfort) });
  }
  return out;
}

export function habitatOf(state: GameState, dragon: Dragon): Habitat | undefined {
  return habitats(state).get(dragon.id);
}

/** Plain-language notes for the dragon sheet: how it feels, what that gives, and how to cheer it up. */
export function moodNotes(state: GameState, dragon: Dragon): { mood: MoodDef; where: string; perk: string; tip: string } | null {
  const h = habitatOf(state, dragon);
  if (!h) return null;
  const fav = favouriteBiome(dragon.element);
  const biome = biomeName(fav);
  const where = `on ${islandDef(h.island).name}. ${elementLabel(dragon.element)} dragons love ${biome} places.`;
  const restCut = Math.round((1 - h.mood.restMultiplier) * 100);
  const perk =
    h.mood.goldMultiplier === 1 && restCut === 0
      ? "No bonus yet."
      : `Earns ×${h.mood.goldMultiplier} gold${restCut ? ` and rests ${restCut}% less after breeding` : ""}.`;
  const tips: string[] = [];
  if (!h.biomeMatch) {
    const isl = ISLANDS.filter((i) => i.biome === fav).map((i) => i.name);
    const open = ISLANDS.some((i) => i.biome === fav && state.islands.includes(i.id));
    if (!open && isl.length) tips.push(`Unlock ${isl.join(" or ")} to give it a ${biome} home.`);
  }
  if (h.lovedDecor < HABITATS.decorComfortMax) {
    const ideas = DECORATIONS.filter((d) => d.biomes.length === 1 && d.biomes[0] === fav).slice(0, 3).map((d) => d.name);
    tips.push(`${biome} decorations${ideas.length ? ` (${ideas.join(", ")})` : ""} on its island cheer it up${h.lovedDecor ? " even more" : ""}.`);
  }
  return { mood: h.mood, where, perk, tip: tips.join(" ") || "It couldn't be happier." };
}

/** "Fire, Magma and Ash" for a biome's elements, listing only ones you've discovered. */
export function biomeFansText(state: GameState, biome: string): string {
  const names = (HABITATS.biomes[biome]?.elements ?? []).filter((e) => state.discovered.includes(e)).map(elementLabel);
  if (!names.length) return "";
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function elementLabel(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}
