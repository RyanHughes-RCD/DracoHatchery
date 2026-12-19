// The floating islands: where each one sits, which tiles it has, and which are open to dragons.
// All islands share one tile grid (scripts/islands/layout.py lines them up), so a tile is just
// (x, y) wherever it is. Only unlocked islands have tiles in the map.
import geometryJson from "../data/generated/islands.json";
import islandsJson from "../data/islands.json";
import type { Cost } from "./buildings";

export type TileObject = { kind: "decor"; variant: string; blocks: boolean } | null;

export interface Tile {
  x: number;
  y: number;
  island: string;
  object: TileObject;
}

export interface IslandDef {
  id: string;
  name: string;
  biome: string;
  cost: Cost;
  minutes: number;
  /** Art file (generated/islands/<art>.png), drawn at 2x and mirrored when flip is set. */
  art: string;
  flip: boolean;
  /** Top-left of the island art in world pixels, and its drawn size. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** The island's middle tile; building lots are measured from here. */
  anchor: [number, number];
  /** Middle of the flat top in world pixels, for the unlock sign. */
  centre: [number, number];
  tiles: [number, number][];
}

export interface BridgeDef {
  a: string;
  b: string;
  file: string;
  x: number;
  y: number;
}

/** An animated waterfall on an island art: a strip of `frames` frames, each w x h, at (x, y) in the art's 1x pixels. */
export interface FallDef {
  x: number;
  y: number;
  w: number;
  h: number;
  frames: number;
  frameMs: number;
  artWidth: number;
}

type Geometry = {
  islands: Record<string, Omit<IslandDef, "id" | "name" | "biome" | "cost" | "minutes">>;
  bridges: BridgeDef[];
  arts: string[];
  falls: Record<string, FallDef>;
};
const geometry = geometryJson as unknown as Geometry;
const defs = islandsJson.islands as Record<string, { name: string; biome: string; cost: Cost; minutes: number }>;

export const ISLANDS: IslandDef[] = Object.entries(geometry.islands).map(([id, g]) => ({ id, ...defs[id], ...g }));
/** Which islands neighbour which (an island unlocks once a neighbour is open). Not drawn. */
export const BRIDGES: BridgeDef[] = geometry.bridges;
export const FALLS: Record<string, FallDef> = geometry.falls ?? {};
export const ISLAND_ARTS: string[] = geometry.arts;
export const START_ISLANDS: string[] = islandsJson.startUnlocked;

export function islandDef(id: string): IslandDef {
  const i = ISLANDS.find((x) => x.id === id);
  if (!i) throw new Error(`Unknown island "${id}"`);
  return i;
}

/** Islands joined to this one by a bridge. */
export function neighbours(id: string): string[] {
  return BRIDGES.flatMap((b) => (b.a === id ? [b.b] : b.b === id ? [b.a] : []));
}

const key = (x: number, y: number) => `${x},${y}`;

export class IslandMap {
  readonly tiles: Tile[] = [];
  private byKey = new Map<string, Tile>();
  /** Tiles taken by buildings and decorations, where dragons don't walk. */
  private reserved = new Set<string>();

  constructor(readonly unlocked: string[]) {
    for (const id of unlocked) {
      const isl = ISLANDS.find((i) => i.id === id);
      if (!isl) continue;
      for (const [x, y] of isl.tiles) {
        const t: Tile = { x, y, island: id, object: null };
        this.tiles.push(t);
        this.byKey.set(key(x, y), t);
      }
    }
  }

  tile(x: number, y: number): Tile | undefined {
    return this.byKey.get(key(x, y));
  }

  /** Tiles dragons may stand on. */
  walkable(x: number, y: number): boolean {
    const t = this.tile(x, y);
    return !!t && !this.reserved.has(key(x, y)) && !(t.object && t.object.blocks);
  }

  /** Tiles taken by buildings and decorations ("x,y"). Replaces the previous set. */
  setReserved(tiles: Set<string>): void {
    this.reserved = new Set(tiles);
  }

  /** Tiles idle dragons roam: any walkable tile (the grids already keep clear of the islands' rims). */
  roamable(x: number, y: number): boolean {
    return this.walkable(x, y);
  }

  roamableTiles(): Tile[] {
    return this.tiles.filter((t) => this.roamable(t.x, t.y));
  }

  /** The free roamable tile closest to (x, y). */
  nearestFree(x: number, y: number): Tile {
    let best: Tile | null = null, bestD = Infinity;
    for (const t of this.tiles) {
      if (t.object || !this.roamable(t.x, t.y)) continue;
      const d = (t.x - x) ** 2 + (t.y - y) ** 2;
      if (d < bestD) (best = t), (bestD = d);
    }
    if (!best) throw new Error("No free tile on the islands");
    return best;
  }
}

// Isometric projection: tile (x, y) -> world pixel at the tile's top corner. Tiles are 64x32.
export const TILE_W = 64;
export const TILE_H = 32;

export function tileToWorld(x: number, y: number): { x: number; y: number } {
  return { x: (x - y) * (TILE_W / 2), y: (x + y) * (TILE_H / 2) };
}

export function worldToTile(wx: number, wy: number): { x: number; y: number } {
  return { x: wy / TILE_H + wx / TILE_W, y: wy / TILE_H - wx / TILE_W };
}
