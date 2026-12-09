// The base map: which tiles are cleared, what grows on each tile. Pure and deterministic
// from the map seed, so it never needs saving beyond the seed and the cleared plots.
import treesJson from "../data/generated/trees.json";
import groundJson from "../data/generated/ground.json";
import type { GameData } from "./data";
import { hashSeed, Rng } from "./rng";

export type TileObject =
  | { kind: "tree"; variant: string }
  | { kind: "decor"; variant: string; blocks: boolean }
  | null;

export interface Tile {
  x: number;
  y: number;
  cleared: boolean;
  ground: string;
  object: TileObject;
}

/** Ground tiles for the clearing and the forest floor, from assets-source/ground/manifest.json. */
export const GROUND_TILES = [...groundJson.clearing, ...groundJson.forest].map((g) => g.id);
const CLEARING_GROUND = groundJson.clearing.map((g) => g.id), CLEARING_GROUND_W = groundJson.clearing.map((g) => g.weight);
const FOREST_GROUND = groundJson.forest.map((g) => g.id), FOREST_GROUND_W = groundJson.forest.map((g) => g.weight);

/** Forest trees and how common each is, from assets-source/trees/manifest.json. */
export const TREE_VARIANTS = treesJson.forest.map((t) => t.id);
const TREE_WEIGHTS = treesJson.forest.map((t) => t.weight);
const CLEARING_DECOR = ["flowers", "mushroom"];
const FOREST_DECOR = ["bush", "rock", "flowers", "mushroom"];

export class BaseMap {
  readonly size: number;
  readonly plotSize: number;
  readonly tiles: Tile[];
  private cleared: Set<string>;
  /** Tiles taken by buildings, where dragons don't walk. */
  private reserved = new Set<string>();

  constructor(data: GameData, seed: number, clearedPlots: string[]) {
    const m = data.balance.map;
    this.size = m.sizeTiles;
    this.plotSize = m.plotSizeTiles;
    this.cleared = new Set(clearedPlots);
    this.tiles = [];
    for (let y = 0; y < this.size; y++)
      for (let x = 0; x < this.size; x++) {
        const rng = new Rng(hashSeed(`${seed}:${x},${y}`));
        const cleared = this.isClearedTile(x, y);
        const ground = cleared ? rng.weighted(CLEARING_GROUND, CLEARING_GROUND_W) : rng.weighted(FOREST_GROUND, FOREST_GROUND_W);
        let object: TileObject = null;
        const r = rng.next();
        if (cleared) {
          if (r < m.decorDensityClearing) object = { kind: "decor", variant: rng.pick(CLEARING_DECOR), blocks: false };
        } else if (r < m.treeDensity) {
          object = { kind: "tree", variant: rng.weighted(TREE_VARIANTS, TREE_WEIGHTS) };
        } else if (r < m.treeDensity + m.decorDensityForest) {
          const v = rng.pick(FOREST_DECOR);
          object = { kind: "decor", variant: v, blocks: v === "bush" || v === "rock" };
        }
        this.tiles.push({ x, y, cleared, ground, object });
      }
  }

  isClearedTile(x: number, y: number): boolean {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return false;
    return this.cleared.has(`${Math.floor(x / this.plotSize)},${Math.floor(y / this.plotSize)}`);
  }

  tile(x: number, y: number): Tile | undefined {
    if (x < 0 || y < 0 || x >= this.size || y >= this.size) return undefined;
    return this.tiles[y * this.size + x];
  }

  /** Tiles dragons may stand on. */
  walkable(x: number, y: number): boolean {
    const t = this.tile(x, y);
    return !!t && t.cleared && !this.reserved.has(`${x},${y}`) && !(t.object && (t.object.kind === "tree" || t.object.blocks));
  }

  /** Tiles taken by buildings and decorations ("x,y"). Replaces the previous set. */
  setReserved(tiles: Set<string>): void {
    this.reserved = new Set(tiles);
  }

  /** The free cleared tile (no decor, not reserved, away from the forest edge) closest to (x, y). */
  nearestFree(x: number, y: number): Tile {
    let best: Tile | null = null, bestD = Infinity;
    for (const t of this.tiles) {
      if (t.object || !this.roamable(t.x, t.y)) continue; // roamable also skips reserved tiles
      const d = (t.x - x) ** 2 + (t.y - y) ** 2;
      if (d < bestD) (best = t), (bestD = d);
    }
    if (!best) throw new Error("No free tile in the clearing");
    return best;
  }

  /** Walkable tiles not touching the forest edge, where idle dragons like to roam. */
  roamable(x: number, y: number): boolean {
    return this.walkable(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dy]) => this.isClearedTile(x + dx, y + dy));
  }

  roamableTiles(): Tile[] {
    return this.tiles.filter((t) => this.roamable(t.x, t.y));
  }

  /** Centre of the cleared area, in tile coordinates. */
  centre(): { x: number; y: number } {
    const c = this.tiles.filter((t) => t.cleared);
    return {
      x: c.reduce((a, t) => a + t.x, 0) / c.length + 0.5,
      y: c.reduce((a, t) => a + t.y, 0) / c.length + 0.5,
    };
  }
}

// Isometric projection: tile (x, y) -> world pixel at the tile's centre. Tiles are 64x32.
export const TILE_W = 64;
export const TILE_H = 32;

export function tileToWorld(x: number, y: number): { x: number; y: number } {
  return { x: (x - y) * (TILE_W / 2), y: (x + y) * (TILE_H / 2) };
}

export function worldToTile(wx: number, wy: number): { x: number; y: number } {
  return { x: wy / TILE_H + wx / TILE_W, y: wy / TILE_H - wx / TILE_W };
}
