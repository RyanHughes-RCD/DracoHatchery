// Element lookups, recipes and stat affinities.
import type { ElementDef, GameData, StatName, Stats } from "./data";

export class Elements {
  readonly list: ElementDef[];
  private byId = new Map<string, ElementDef>();
  private recipes = new Map<string, string>();
  private affinityCache = new Map<string, Stats>();

  constructor(private data: GameData) {
    this.list = [...data.elements].sort((a, b) => a.order - b.order);
    for (const e of this.list) {
      this.byId.set(e.id, e);
      if (e.parents) this.recipes.set(pairKey(e.parents[0], e.parents[1]), e.id);
    }
  }

  get(id: string): ElementDef {
    const e = this.byId.get(id);
    if (!e) throw new Error(`Unknown element "${id}"`);
    return e;
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  /** The element two different elements combine into, or null. Order doesn't matter. */
  combine(a: string, b: string): string | null {
    return this.recipes.get(pairKey(a, b)) ?? null;
  }

  /** Relative stat weights: base elements from data, combined elements average their parents. */
  affinity(id: string): Stats {
    const cached = this.affinityCache.get(id);
    if (cached) return cached;
    const e = this.get(id);
    const statNames = this.data.balance.stats.names as StatName[];
    let result: Stats;
    const base = this.data.affinities.base[id];
    if (base) result = { ...base };
    else if (e.parents) {
      const [a, b] = e.parents.map((p) => this.affinity(p));
      result = Object.fromEntries(statNames.map((s) => [s, (a[s] + b[s]) / 2])) as Stats;
    } else result = Object.fromEntries(statNames.map((s) => [s, 1])) as Stats;
    Object.assign(result, this.data.affinities.overrides[id] ?? {});
    this.affinityCache.set(id, result);
    return result;
  }
}

function pairKey(a: string, b: string): string {
  return a < b ? `${a}+${b}` : `${b}+${a}`;
}
