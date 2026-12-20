// Expeditions: deterministic encounters and loot, worked out from a seed saved at departure.
// Nothing about the result is stored: it is recomputed from the seed, the party snapshot and
// the data files, so the log and loot are identical whenever and however often they're viewed.
import expeditionsJson from "../data/expeditions.json";
import { effects } from "./buildings";
import type { Balance, StatName } from "./data";
import { item, type Rarity } from "./items";
import { hashSeed, Rng } from "./rng";
import type { GameState } from "./state";

export type Outcome = "great" | "good" | "poor";

export interface EncounterTemplate {
  text: string;
  great: string;
  good: string;
  poor: string;
}

export interface LootEntry {
  item: string;
  weight: number;
  min: number;
  max: number;
}

export interface ExpeditionType {
  id: string;
  name: string;
  stat: StatName;
  place: string;
  description: string;
  encounters: EncounterTemplate[];
  loot: LootEntry[];
  /** Bags of stray coins: a chance per encounter (by outcome), each worth min..max gold. */
  coinBags?: { chance: Record<Outcome, number>; min: number; max: number };
}

export const EXPEDITION_TYPES: ExpeditionType[] = Object.entries(expeditionsJson.types).map(([id, t]) => ({
  id,
  ...(t as Omit<ExpeditionType, "id">),
}));

export function expeditionType(id: string): ExpeditionType {
  const t = EXPEDITION_TYPES.find((x) => x.id === id);
  if (!t) throw new Error(`Unknown expedition type "${id}"`);
  return t;
}

export interface PartyMember {
  dragonId: number;
  name: string;
  element: string;
  stat: number; // the relevant stat, frozen at departure
}

export interface Expedition {
  id: number;
  type: string;
  lengthId: string;
  encounterCount: number;
  encounterMs: number;
  startAt: number;
  seed: number;
  party: PartyMember[];
}

export interface Encounter {
  index: number;
  at: number;
  dragonName: string;
  text: string;
  outcomeText: string;
  outcome: Outcome;
  loot: Record<string, number>;
  /** Gold from a bag of stray coins (0 if none). */
  gold: number;
}

export class ExpeditionError extends Error {}

export function endAt(e: Expedition): number {
  return e.startAt + e.encounterCount * e.encounterMs;
}

export function isComplete(e: Expedition, now: number): boolean {
  return now >= endAt(e);
}

/** How much a trip's length scales a rarity's weight: short trips find few rare things. */
export function lengthRarity(lengthId: string, rarity: Rarity, balance: Balance): number {
  const length = balance.expeditions.lengths.find((l) => l.id === lengthId);
  return (length?.rarity as Partial<Record<Rarity, number>> | undefined)?.[rarity] ?? 1;
}

/** How much more often a rarity turns up for a party this strong. Levels off for very strong parties. */
export function rarityMultiplier(power: number, rarity: Rarity, balance: Balance): number {
  const cfg = balance.expeditions;
  return 1 + cfg.rarityBoost[rarity] * cfg.rarityMaxBonus * (power / (power + cfg.rarityPowerScale));
}

/** Party power: the best dragon's stat plus a share of everyone else's. */
export function partyPower(stats: number[], balance: Balance): number {
  if (!stats.length) return 0;
  const best = Math.max(...stats);
  const rest = stats.reduce((a, b) => a + b, 0) - best;
  return best + rest * balance.expeditions.partyHelpShare;
}

/** Chance that a party gets a good-or-better result on the first encounter (for the planner). */
export function firstEncounterChance(power: number, balance: Balance): number {
  return power / (power + balance.expeditions.baseDifficulty);
}

export function dragonsAway(state: GameState, now: number): Set<number> {
  const away = new Set<number>();
  for (const e of state.expeditions) if (!isComplete(e, now)) for (const m of e.party) away.add(m.dragonId);
  return away;
}

export function startExpedition(
  state: GameState,
  typeId: string,
  lengthId: string,
  dragonIds: number[],
  now: number,
  seed: number,
  balance: Balance,
): Expedition {
  const cfg = balance.expeditions;
  const type = expeditionType(typeId);
  const gate = effects(state);
  const length = cfg.lengths.find((l) => l.id === lengthId);
  if (!length) throw new ExpeditionError("Pick how long the expedition should be.");
  if (!gate.lengths.includes(lengthId)) throw new ExpeditionError(`${length.name} trips need a bigger Expedition Gate.`);
  const ids = [...new Set(dragonIds)];
  if (ids.length === 0) throw new ExpeditionError("Pick at least one dragon.");
  if (ids.length > gate.maxParty) throw new ExpeditionError(`At most ${gate.maxParty} dragons can go together.`);
  if (state.expeditions.length >= gate.maxActive) throw new ExpeditionError(`You can only have ${gate.maxActive} expeditions at once. Unpack one first.`);
  const away = dragonsAway(state, now);
  const party = ids.map((id) => {
    const d = state.dragons.find((x) => x.id === id);
    if (!d) throw new ExpeditionError("That dragon isn't here.");
    if (away.has(id)) throw new ExpeditionError(`${d.name} is already out on an expedition.`);
    return { dragonId: d.id, name: d.name, element: d.element, stat: d.stats[type.stat] };
  });
  const exp: Expedition = {
    id: state.nextExpeditionId++,
    type: typeId,
    lengthId,
    encounterCount: length.encounters,
    encounterMs: cfg.encounterMinutes * 60_000,
    startAt: now,
    seed,
    party,
  };
  state.expeditions.push(exp);
  return exp;
}

const cache = new Map<string, Encounter[]>();

/** Every encounter of the expedition, including ones still in the future. */
export function resolveEncounters(e: Expedition, balance: Balance): Encounter[] {
  const key = JSON.stringify(e);
  const hit = cache.get(key);
  if (hit) return hit;
  const cfg = balance.expeditions;
  const type = expeditionType(e.type);
  const power = partyPower(
    e.party.map((m) => m.stat),
    balance,
  );
  const out: Encounter[] = [];
  for (let i = 0; i < e.encounterCount; i++) {
    const rng = new Rng(hashSeed(`${e.seed}:${i}`));
    const tpl = rng.pick(type.encounters);
    const member = rng.weighted(
      e.party,
      e.party.map((m) => Math.max(1, m.stat)),
    );
    const difficulty = cfg.baseDifficulty * (1 + i * cfg.difficultyGrowthPerEncounter) * rng.range(1 - cfg.difficultyVariance, 1 + cfg.difficultyVariance);
    const chance = power / (power + difficulty);
    const r = rng.next();
    const outcome: Outcome = r < chance * cfg.greatShare ? "great" : r < chance ? "good" : "poor";
    const loot: Record<string, number> = {};
    const rolls = cfg.lootRolls[outcome];
    const weights = type.loot.map((l) => {
      const rarity = item(l.item).rarity as Rarity;
      return l.weight * rarityMultiplier(power, rarity, balance) * lengthRarity(e.lengthId, rarity, balance);
    });
    for (let k = 0; k < rolls; k++) {
      const entry = rng.weighted(type.loot, weights);
      const qty = entry.min + rng.int(entry.max - entry.min + 1);
      loot[entry.item] = (loot[entry.item] ?? 0) + qty;
    }
    // Rolled after the loot, so adding coin bags didn't change anyone's item finds.
    let gold = 0;
    const bags = type.coinBags;
    if (bags && rng.next() < bags.chance[outcome]) gold = bags.min + rng.int(bags.max - bags.min + 1);
    out.push({
      gold,
      index: i,
      at: e.startAt + (i + 1) * e.encounterMs,
      dragonName: member.name,
      text: tpl.text.replaceAll("{dragon}", member.name),
      outcomeText: tpl[outcome],
      outcome,
      loot,
    });
  }
  cache.set(key, out);
  return out;
}

/** Encounters that have happened by `now`. */
export function encountersSoFar(e: Expedition, now: number, balance: Balance): Encounter[] {
  return resolveEncounters(e, balance).filter((x) => x.at <= now);
}

export function totalLoot(encounters: Encounter[]): Record<string, number> {
  const total: Record<string, number> = {};
  for (const enc of encounters) for (const [id, n] of Object.entries(enc.loot)) total[id] = (total[id] ?? 0) + n;
  return total;
}

export function totalGold(encounters: Encounter[]): number {
  return encounters.reduce((sum, enc) => sum + enc.gold, 0);
}

/**
 * Unpack a finished expedition: add its loot to the inventory and its coins to the Storehouse (what
 * doesn't fit under the gold cap is lost), and remove it. Returns the loot and the gold banked.
 */
export function claimExpedition(state: GameState, expId: number, now: number, balance: Balance): { loot: Record<string, number>; gold: number } {
  const idx = state.expeditions.findIndex((e) => e.id === expId);
  if (idx < 0) throw new ExpeditionError("That expedition has already been unpacked.");
  const e = state.expeditions[idx];
  if (!isComplete(e, now)) throw new ExpeditionError("The dragons aren't back yet.");
  const encounters = resolveEncounters(e, balance);
  const loot = totalLoot(encounters);
  const gold = Math.max(0, Math.min(totalGold(encounters), Math.floor(effects(state).goldCap - state.gold)));
  state.gold += gold;
  for (const [id, n] of Object.entries(loot)) {
    state.inventory[id] = (state.inventory[id] ?? 0) + n;
    if (!state.foundItems.includes(id)) state.foundItems.push(id);
  }
  state.expeditions.splice(idx, 1);
  return { loot, gold };
}
