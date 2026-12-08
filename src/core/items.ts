// Item definitions and inventory helpers.
import itemsJson from "../data/items.json";
import type { StatName } from "./data";

export type ItemCategory =
  | "food"
  | "plank"
  | "ingot"
  | "cut_gem"
  | "leather"
  | "craft"
  | "material"
  | "wood"
  | "ore"
  | "gem"
  | "fish"
  | "meat"
  | "hide"
  | "bone"
  | "forage";
export type Rarity = "common" | "uncommon" | "rare" | "epic";

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: Rarity;
  /** Expedition type that finds it, or "refined". */
  source: string;
  /** Refining station that uses it (raw loot) or makes it (refined goods). */
  station?: string;
  description: string;
  nutrition?: number;
  bonusStat?: StatName;
}

export const ITEMS: ItemDef[] = itemsJson.items as ItemDef[];
export const RARITY_COLORS = itemsJson.rarities as Record<Rarity, string>;
const byId = new Map(ITEMS.map((i) => [i.id, i]));

export function item(id: string): ItemDef {
  const it = byId.get(id);
  if (!it) throw new Error(`Unknown item "${id}"`);
  return it;
}

export function isItem(id: string): boolean {
  return byId.has(id);
}

export function itemIcon(id: string): string {
  return `generated/items/${id}.png`;
}

export const FOODS = ITEMS.filter((i) => i.category === "food");
