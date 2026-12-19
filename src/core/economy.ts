// Passive gold: each unlocked island earns into its own bubble, which you tap to bank the gold (up to the
// Storehouse's cap). Only part of the time the app was closed counts.
import { decoration, effects } from "./buildings";
import type { Balance } from "./data";
import { habitats, islandAt } from "./habitats";
import type { GameState } from "./state";

const HOUR = 3_600_000;

export class GoldError extends Error {}

/** Gold per hour each unlocked island earns into its bubble. */
export function islandRates(state: GameState, balance: Balance): Map<string, number> {
  const rates = new Map(state.islands.map((id) => [id, 0]));
  const add = (id: string | undefined, n: number) => {
    if (id !== undefined && rates.has(id)) rates.set(id, rates.get(id)! + n);
  };
  add("home", effects(state).goldPerHour);
  for (const d of state.decorations) if (d.tile) add(islandAt(d.tile[0], d.tile[1]), decoration(d.type).goldPerHour);
  for (const h of habitats(state).values()) add(h.island, balance.gold.perDragonPerHour * h.mood.goldMultiplier);
  return rates;
}

export function goldPerHour(state: GameState, balance: Balance): number {
  let sum = 0;
  for (const r of islandRates(state, balance).values()) sum += r;
  return sum;
}

/** Most gold an island's bubble holds before it stops filling. */
export function bubbleCap(rate: number, balance: Balance): number {
  return Math.max(balance.gold.bubbleMinCap, Math.round(rate * balance.gold.bubbleCapHours));
}

export function goldCap(state: GameState): number {
  return effects(state).goldCap;
}

/** Banked gold (what you can spend). Bubbles don't count until they're tapped. */
export function goldAt(state: GameState, _now?: number, _balance?: Balance): number {
  return state.gold;
}

/** Gold in each island's bubble at `now`, without changing the state. */
export function pendingAt(state: GameState, now: number, balance: Balance, maxElapsedMs = Infinity): Map<string, number> {
  const elapsed = Math.min(Math.max(0, now - state.goldAccruedAt), maxElapsedMs);
  const out = new Map<string, number>();
  for (const [id, rate] of islandRates(state, balance)) {
    const have = state.pendingGold[id] ?? 0;
    const cap = bubbleCap(rate, balance);
    // A bubble already over its cap (its island earns less now) keeps what it has but doesn't grow.
    out.set(id, have >= cap ? have : Math.min(cap, have + (rate * elapsed) / HOUR));
  }
  return out;
}

/** Fill the bubbles up to `now`. `maxElapsedMs` limits it (time the app was closed). Returns gold added. */
export function settleGold(state: GameState, now: number, balance: Balance, maxElapsedMs = Infinity): number {
  const next = pendingAt(state, now, balance, maxElapsedMs);
  let added = 0;
  for (const [id, n] of next) {
    added += n - (state.pendingGold[id] ?? 0);
    state.pendingGold[id] = n;
  }
  state.goldAccruedAt = Math.max(state.goldAccruedAt, now);
  return added;
}

/** Settle after the app was closed or in the background: only offlineHours count. */
export function settleOffline(state: GameState, now: number, balance: Balance): number {
  return settleGold(state, now, balance, effects(state).offlineHours * HOUR);
}

/** Tap an island's bubble: bank as much of its gold as the Storehouse has room for. Returns the amount. */
export function collectGold(state: GameState, island: string, now: number, balance: Balance): number {
  settleGold(state, now, balance);
  const have = Math.floor(state.pendingGold[island] ?? 0);
  if (have < 1) return 0;
  const room = Math.floor(goldCap(state) - state.gold);
  if (room <= 0) throw new GoldError("Your Storehouse is full. Spend some gold or upgrade it.");
  const take = Math.min(have, room);
  state.gold += take;
  state.pendingGold[island] = (state.pendingGold[island] ?? 0) - take;
  return take;
}
