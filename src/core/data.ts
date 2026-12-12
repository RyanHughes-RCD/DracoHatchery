// Typed access to the game's data files. Generated files come from assets-source/ at build time.
import elementsJson from "../data/generated/elements.json";
import spritesJson from "../data/generated/sprites.json";
import balanceJson from "../data/balance.json";
import affinitiesJson from "../data/element-affinities.json";

export type StatName = "gathering" | "hunting" | "mining" | "logging" | "fishing";
export type Stats = Record<StatName, number>;

export interface ElementDef {
  id: string;
  name: string;
  order: number;
  base: boolean;
  parents: [string, string] | null;
  tier: number;
}

export interface SpriteDef {
  file: string;
  size: number;
  facing: "left" | "right";
  bounds: Bounds;
  /** PixelLab animations, when this dragon has them: one strip of frame x frame cells. */
  anim?: {
    file: string;
    frame: number;
    idle: [number, number];
    lie: [number, number];
    sleep: [number, number];
    bounds: Bounds;
    sleepBounds: Bounds;
    fps: { idle: number; lie: number; sleep: number };
  };
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type Balance = typeof balanceJson;

export interface GameData {
  elements: ElementDef[];
  sprites: Record<string, SpriteDef>;
  balance: Balance;
  affinities: { base: Record<string, Stats>; overrides: Record<string, Partial<Stats>> };
}

export const DATA: GameData = {
  elements: elementsJson as ElementDef[],
  sprites: spritesJson as unknown as Record<string, SpriteDef>,
  balance: balanceJson,
  affinities: affinitiesJson as GameData["affinities"],
};

export const STAT_NAMES = DATA.balance.stats.names as StatName[];
