// Selling dragons for gold.
import { effects } from "./buildings";
import { DATA, type Balance } from "./data";
import type { Dragon } from "./dragons";
import { settleGold } from "./economy";
import { dragonsAway } from "./expeditions";
import type { GameState } from "./state";

export class SellError extends Error {}

export function statTotal(d: Dragon): number {
  return Object.values(d.stats).reduce((a, b) => a + b, 0);
}

/** What a dragon sells for: more for rarer elements, better stats and later generations. */
export function sellPrice(d: Dragon, balance: Balance): number {
  const cfg = balance.selling;
  const tier = DATA.elements.find((e) => e.id === d.element)?.tier ?? 0;
  return Math.round(cfg.base + cfg.perTier * tier + cfg.perStatPoint * statTotal(d) + cfg.perGeneration * d.generation);
}

/** Why a dragon can't be sold right now, or null if it can. */
export function sellBlocker(state: GameState, dragonId: number, now: number, balance: Balance): string | null {
  const stored = state.storage.find((x) => x.id === dragonId);
  const d = stored ?? state.dragons.find((x) => x.id === dragonId);
  if (!d) return "That dragon isn't in your hatchery.";
  if (!stored && state.dragons.length <= balance.selling.keepAtLeast) return `Keep at least ${balance.selling.keepAtLeast} dragons so you can still breed.`;
  if (dragonsAway(state, now).has(dragonId)) return `${d.name} is out on an expedition.`;
  if (state.gold + sellPrice(d, balance) > effects(state).goldCap) return "Your Storehouse doesn't have room for that much gold. Spend some or upgrade it.";
  return null;
}

/** Sell a dragon (out or in storage): it leaves the hatchery and its price is banked. Returns the gold earned. */
export function sellDragon(state: GameState, dragonId: number, now: number, balance: Balance): number {
  const why = sellBlocker(state, dragonId, now, balance);
  if (why) throw new SellError(why);
  settleGold(state, now, balance); // gold earned so far counts this dragon
  const from = state.storage.some((x) => x.id === dragonId) ? state.storage : state.dragons;
  const idx = from.findIndex((x) => x.id === dragonId);
  const price = sellPrice(from[idx], balance);
  from.splice(idx, 1);
  state.gold += price;
  return price;
}
