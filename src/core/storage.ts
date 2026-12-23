// Dragon storage: put dragons away instead of selling them, and bring them back when there's room.
import { roomLeft } from "./breeding";
import type { Balance } from "./data";
import { settleGold } from "./economy";
import { dragonsAway } from "./expeditions";
import type { GameState } from "./state";

export class StorageError extends Error {}

/** Why a dragon can't go into storage right now, or null if it can. */
export function storeBlocker(state: GameState, dragonId: number, now: number, balance: Balance): string | null {
  const d = state.dragons.find((x) => x.id === dragonId);
  if (!d) return "That dragon isn't out in your hatchery.";
  if (state.dragons.length <= balance.selling.keepAtLeast) return `Keep at least ${balance.selling.keepAtLeast} dragons out so you can still breed.`;
  if (dragonsAway(state, now).has(dragonId)) return `${d.name} is out on an expedition.`;
  if (state.storage.length >= balance.storage.capacity) return `Storage is full (${balance.storage.capacity} dragons).`;
  return null;
}

export function storeDragon(state: GameState, dragonId: number, now: number, balance: Balance): void {
  const why = storeBlocker(state, dragonId, now, balance);
  if (why) throw new StorageError(why);
  settleGold(state, now, balance); // gold earned so far counts this dragon
  const idx = state.dragons.findIndex((x) => x.id === dragonId);
  state.storage.push(...state.dragons.splice(idx, 1));
}

/** Why a stored dragon can't come back out, or null if it can. */
export function retrieveBlocker(state: GameState, dragonId: number): string | null {
  if (!state.storage.some((x) => x.id === dragonId)) return "That dragon isn't in storage.";
  if (roomLeft(state) <= 0) return "Your Dragon Nest is full (eggs count). Store, sell or hatch first, or upgrade the nest.";
  return null;
}

export function retrieveDragon(state: GameState, dragonId: number, now: number, balance: Balance): void {
  const why = retrieveBlocker(state, dragonId);
  if (why) throw new StorageError(why);
  settleGold(state, now, balance);
  const idx = state.storage.findIndex((x) => x.id === dragonId);
  state.dragons.push(...state.storage.splice(idx, 1));
}
