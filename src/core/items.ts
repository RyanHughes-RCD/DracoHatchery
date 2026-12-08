// Item definitions and inventory helpers.
import itemsJson from "../data/items.json";
import type { StatName } from "./data";

export type ItemCategory = "food" | "material" | "ore" | "gem" | "wood" | "resin";
export type Rarity = "common" | "uncommon" | "rare" | "epic";

export interface ItemDef {
  id: string;
  name: string;
  category: ItemCategory;
  rarity: Rarity;
  source: string;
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
