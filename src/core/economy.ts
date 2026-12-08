// Passive gold: earned continuously, capped by the Storehouse, and only partly while the app is closed.
import { decoration, effects } from "./buildings";
import type { Balance } from "./data";
import type { GameState } from "./state";

const HOUR = 3_600_000;

export function goldPerHour(state: GameState, balance: Balance): number {
  const e = effects(state);
  const decor = state.decorations.reduce((sum, d) => sum + (d.tile ? decoration(d.type).goldPerHour : 0), 0);
  return e.goldPerHour + balance.gold.perDragonPerHour * state.dragons.length + decor;
}

export function goldCap(state: GameState): number {
  return effects(state).goldCap;
}

/** Gold as it stands at `now`, without changing the state. */
export function goldAt(state: GameState, now: number, balance: Balance, maxElapsedMs = Infinity): number {
  const elapsed = Math.min(Math.max(0, now - state.goldAccruedAt), maxElapsedMs);
  const cap = goldCap(state);
  if (state.gold >= cap) return state.gold;
  return Math.min(cap, state.gold + (goldPerHour(state, balance) * elapsed) / HOUR);
}

/** Bank the gold earned up to `now`. `maxElapsedMs` limits it (time the app was closed). */
export function settleGold(state: GameState, now: number, balance: Balance, maxElapsedMs = Infinity): number {
  const before = state.gold;
  state.gold = goldAt(state, now, balance, maxElapsedMs);
  state.goldAccruedAt = Math.max(state.goldAccruedAt, now);
  return state.gold - before;
}

/** Settle after the app was closed or in the background: only offlineHours count. */
export function settleOffline(state: GameState, now: number, balance: Balance): number {
  return settleGold(state, now, balance, effects(state).offlineHours * HOUR);
}
