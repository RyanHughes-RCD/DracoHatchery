// Building: the Build menu, each building's upgrade sheet, clearing forest plots and decorations.
import {
  BUILDINGS,
  BuildError,
  builderFree,
  buildFor,
  building,
  buildingEffects,
  buyDecoration,
  canAfford,
  DECORATIONS,
  decoration,
  decorationArt,
  EFFECT_LABELS,
  effects,
  levelOf,
  lotCleared,
  maxLevel,
  nextLevel,
  placeDecoration,
  plotJob,
  PLOT_RULES,
  putAwayDecoration,
  startClearPlot,
  startUpgrade,
  type Build,
  type Cost,
  type EffectKey,
  type Effects,
} from "../core/buildings";
import { goldCap, goldPerHour } from "../core/economy";
import { item, itemIcon } from "../core/items";
import type { GameState } from "../core/state";
import type { Store } from "../game/store";
import type { WorldScene } from "../world/WorldScene";
import { openBag } from "./bag";
import { h, toast } from "./dom";
import { openExpeditions } from "./expeditions";
import { openGenePool } from "./genePool";
import { clockTime, liveSheet, until } from "./live";
import { openStation } from "./refine";
import { isStation, stationLevel, TIER_LEVEL } from "../core/refining";

const BASE = import.meta.env.BASE_URL;
const COIN = `${BASE}art/ui/coin.png`;

function durationText(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const hh = Math.floor(minutes / 60), mm = minutes % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

/** The state with gold as it is right now (gold is only banked on changes). */
function live(store: Store): GameState {
  return { ...store.state, gold: store.goldNow() };
}

function buildingArt(id: string, level: number): string {
  return `${BASE}art/buildings/${level === 0 ? "lot" : `${id}_${level}`}.png`;
}

function jobName(b: Build): string {
  return b.kind === "building" ? `${building(b.building).name} → level ${b.toLevel}` : "Clearing a forest plot";
}

/** Cost chips: gold and items, each marked when you don't have enough. */
function costList(store: Store, cost: Cost): HTMLElement {
  const s = live(store);
  const chips: HTMLElement[] = [];
  if (cost.gold) chips.push(chip(COIN, `${cost.gold}`, `gold (you have ${Math.floor(s.gold)})`, s.gold >= cost.gold));
  for (const [id, n] of Object.entries(cost.items ?? {})) {
    const have = s.inventory[id] ?? 0;
    chips.push(chip(BASE + itemIcon(id), `${n}`, `${item(id).name} (you have ${have})`, have >= n));
  }
  return h("div", { class: "cost-list" }, ...(chips.length ? chips : [h("span", { class: "hint" }, "Free")]));
}

function chip(icon: string, amount: string, label: string, ok: boolean): HTMLElement {
  return h(
    "span",
    { class: `cost-chip ${ok ? "" : "short"}`, title: label },
    h("img", { class: "pixel", src: icon, alt: "", width: 32, height: 32 }),
    h("span", { class: "cost-amount" }, amount),
    h("span", { class: "cost-label" }, label.replace(/ \(you have .*\)$/, "")),
  );
}

function formatEffect(key: EffectKey, value: Effects[EffectKey] | undefined, store: Store): string {
  if (value === undefined) return "-";
  if (key === "lengths") {
    const names = store.data.balance.expeditions.lengths;
    return (value as string[]).map((id) => names.find((l) => l.id === id)?.name ?? id).join(", ");
  }
  const unit = EFFECT_LABELS[key].unit;
  if (unit === "min") return `${value} min`;
  if (unit === "h") return `${value} h`;
  if (unit === "%") return `${value}%`;
  if (unit === "/h") return `${value}/h`;
  return String(value);
}

/** Station rows: jobs at once, speed and which rarities it can refine. */
function stationTable(id: string, level: number, max: number): HTMLElement {
  const row = (label: string, f: (l: number) => string) => {
    const a = f(level), c = level < max ? f(level + 1) : null;
    return h("div", { class: "effect-row" }, h("span", { class: "effect-label" }, label), h("span", { class: "effect-value" }, a, c && c !== a ? h("span", { class: "effect-next" }, ` → ${c}`) : ""));
  };
  const tiers = (l: number) => {
    const open = Object.entries(TIER_LEVEL).filter(([, n]) => n <= l).map(([t]) => t);
    return open.length ? `up to ${open[open.length - 1]}` : "-";
  };
  return h(
    "div",
    { class: "effects" },
    row("Jobs at once", (l) => String(stationLevel(id, l).slots)),
    row("Time per item", (l) => (l ? `${stationLevel(id, l).speed}%` : "-")),
    row("Rarity it can refine", tiers),
  );
}

/** A row per effect: now → after the upgrade. */
function effectTable(store: Store, id: string, level: number): HTMLElement {
  const b = building(id);
  if (isStation(id)) return stationTable(id, level, maxLevel(b));
  const now = buildingEffects(b, level);
  const next = level < maxLevel(b) ? buildingEffects(b, level + 1) : null;
  const keys = [...new Set([...Object.keys(now), ...Object.keys(next ?? {})])] as EffectKey[];
  return h(
    "div",
    { class: "effects" },
    ...keys.map((k) => {
      const a = formatEffect(k, now[k], store), c = next ? formatEffect(k, next[k], store) : null;
      return h(
        "div",
        { class: "effect-row" },
        h("span", { class: "effect-label" }, EFFECT_LABELS[k].label),
        h("span", { class: "effect-value" }, a, c && c !== a ? h("span", { class: "effect-next" }, ` → ${c}`) : ""),
      );
    }),
  );
}

function progress(b: Build): HTMLElement {
  return h(
    "div",
    { class: "build-progress" },
    h("span", { class: "bar", "aria-hidden": "true" }, h("span", { class: "fill", "data-from": b.startAt, "data-to": b.doneAt })),
    h("span", {}, `${jobName(b)} · `, until(b.doneAt)),
  );
}

// ---------------------------------------------------------------- Build menu

export function openBuildMenu(store: Store, world: WorldScene): void {
  const sig = () => {
    const s = live(store);
    const afford = BUILDINGS.map((b) => {
      const n = nextLevel(s, b.id);
      return n ? canAfford(s, n.cost ?? {}) : "max";
    });
    return JSON.stringify([s.buildings, s.builds.map((b) => b.id), afford, DECORATIONS.map((d) => canAfford(s, d.cost)), s.decorations]);
  };
  const openGroups = new Set<string>(); // which decoration folds are open, kept across redraws
  liveSheet(store, "Build", sig, (content, close) => {
    const s = live(store);
    const b = store.data.balance;
    const busy = s.builds[0];
    const rate = goldPerHour(s, b), cap = goldCap(s);

    const rows = BUILDINGS.map((def) => {
      const level = levelOf(s, def.id);
      const job = buildFor(s, def.id);
      const next = nextLevel(s, def.id);
      const status = job
        ? h("span", {}, "Building · ", until(job.doneAt))
        : !next
          ? "Highest level"
          : level === 0
            ? !lotCleared(s, def) ? "Clear its forest plot first" : canAfford(s, next.cost ?? {}) ? "Ready to build" : "Not built yet"
            : canAfford(s, next.cost ?? {}) ? "Upgrade ready" : `Next: level ${level + 1}`;
      return h(
        "button",
        { class: `type-row ${next && !job && canAfford(s, next.cost ?? {}) ? "ready" : ""}`, onclick: () => (close(), openBuilding(store, world, def.id)) },
        h("img", { class: "pixel building-thumb", src: buildingArt(def.id, level), alt: "", width: 64, height: 64 }),
        h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, def.name, h("span", { class: "level-tag" }, level === 0 ? "Empty lot" : `Lv ${level}`)), h("div", { class: "trip-status" }, status)),
      );
    });

    const decoRow = (d: (typeof DECORATIONS)[number]) => {
      const stored = s.decorations.filter((x) => x.type === d.id && !x.tile);
      return h(
        "div",
        { class: "trip-row deco-row" },
        h("img", { class: "pixel deco-thumb", src: BASE + decorationArt(d.id), alt: "", width: 48, height: 48 }),
        h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, d.name), h("div", { class: "trip-status" }, `+${d.goldPerHour} gold/h when placed`), costList(store, d.cost)),
        h(
          "div",
          { class: "deco-actions" },
          stored.length
            ? h("button", { class: "btn small secondary", onclick: () => (close(), beginPlacement(store, world, stored[0].id)) }, `Place (${stored.length})`)
            : null,
          h(
            "button",
            {
              class: "btn small",
              disabled: !canAfford(s, d.cost),
              onclick: () => {
                let id = 0;
                try {
                  store.update((st) => (id = buyDecoration(st, d.id).id));
                } catch (e) {
                  if (e instanceof BuildError) return toast(e.message, "error");
                  throw e;
                }
                close();
                beginPlacement(store, world, id);
              },
            },
            "Buy",
          ),
        ),
      );
    };
    const group = (g: string) => DECORATIONS.filter((d) => d.group === g).map(decoRow);
    const fold = (g: "tree" | "magic", title: string) =>
      h(
        "details",
        { class: "more-recipes", open: openGroups.has(g), ontoggle: (e: Event) => ((e.target as HTMLDetailsElement).open ? openGroups.add(g) : openGroups.delete(g)) },
        h("summary", {}, `${title} (${DECORATIONS.filter((d) => d.group === g).length})`),
        h("div", { class: "stack tight" }, ...group(g)),
      );

    content.replaceChildren(
      h(
        "div",
        { class: "gold-summary" },
        h("img", { class: "pixel", src: COIN, alt: "", width: 24, height: 24 }),
        h("div", {}, h("strong", {}, `${Math.floor(s.gold)} / ${cap} gold`), h("div", { class: "hint" }, `+${rate} gold an hour · keeps earning for up to ${effects(s).offlineHours} h while the app is closed`)),
      ),
      h("h3", { class: "section-title" }, "Builder"),
      busy ? progress(busy) : h("p", { class: "hint" }, "Your builder is free. Pick something to build or upgrade."),
      h("h3", { class: "section-title" }, "Buildings"),
      h("div", { class: "stack tight" }, ...rows),
      h("h3", { class: "section-title" }, "Expand the clearing"),
      h("p", { class: "hint" }, `Tap a signpost at the edge of the forest to clear more land. Next plot: ${plotJob(s, store.data).cost.gold} gold, ${durationText(plotJob(s, store.data).minutes)}. Clearing gives you wood.`),
      h("h3", { class: "section-title" }, "Decorations"),
      h("p", { class: "hint" }, "Happy dragons earn more gold. Tap a placed decoration to move it or put it away."),
      h("div", { class: "stack tight" }, ...group("decor")),
      fold("tree", "Trees"),
      fold("magic", "Magic trees"),
    );
  });
}

// ---------------------------------------------------------------- one building

export function openBuilding(store: Store, world: WorldScene, id: string): void {
  const def = building(id);
  const restore = world.focusBuilding(id);
  const sig = () => {
    const s = live(store);
    const n = nextLevel(s, id);
    return JSON.stringify([levelOf(s, id), s.builds.map((b) => b.id), n ? canAfford(s, n.cost ?? {}) : null]);
  };
  liveSheet(store, def.name, sig, (content, close) => {
    const s = live(store);
    const level = levelOf(s, id);
    const next = nextLevel(s, id);
    const job = buildFor(s, id);
    const actions: Record<string, [string, () => void]> = {
      breed: ["Breed dragons", () => openGenePool(store)],
      nest: ["See the eggs", () => openGenePool(store)],
      explore: ["Plan an expedition", () => openExpeditions(store)],
      bag: ["Open your bag", () => openBag(store)],
      refine: ["Start refining", () => openStation(store, world, id)],
    };
    const action = def.action && level > 0 ? actions[def.action] : null;

    let upgrade: HTMLElement;
    if (job) upgrade = h("div", { class: "stack tight" }, h("h3", {}, `Building level ${job.toLevel}`), progress(job), h("p", { class: "hint" }, `Done at ${clockTime(job.doneAt)}.`));
    else if (!next) upgrade = h("p", { class: "hint" }, `${def.name} is at its highest level.`);
    else if (!lotCleared(s, def)) upgrade = h("p", { class: "hint" }, "This lot is still forest. Tap the signpost at the forest's edge nearby and clear that plot first.");
    else {
      const afford = canAfford(s, next.cost ?? {});
      const free = builderFree(s);
      upgrade = h(
        "div",
        { class: "stack tight" },
        h("h3", {}, level === 0 ? "Build it" : `Upgrade to level ${level + 1}`),
        costList(store, next.cost ?? {}),
        h(
          "div",
          { class: "action-foot" },
          h("div", { class: "odds" }, !free ? `Your builder is busy: ${jobName(s.builds[0])}.` : !afford ? "You need more of what's marked in red. Expeditions bring materials." : `Takes ${durationText(next.minutes ?? 0)}.`),
          h(
            "button",
            {
              class: "btn big",
              disabled: !afford || !free,
              onclick: () => {
                try {
                  store.update((st) => startUpgrade(st, id, store.now()));
                } catch (e) {
                  if (e instanceof BuildError) return toast(e.message, "error");
                  throw e;
                }
                toast(`Building started! Back at ${clockTime(store.now() + (next.minutes ?? 0) * 60_000)}.`);
              },
            },
            level === 0 ? `Build · ${durationText(next.minutes ?? 0)}` : `Upgrade · ${durationText(next.minutes ?? 0)}`,
          ),
        ),
      );
    }

    content.replaceChildren(
      h(
        "div",
        { class: "dragon-head" },
        h("img", { class: "pixel building-portrait", src: buildingArt(id, level), alt: "", width: 96, height: 96 }),
        h("div", { class: "info" }, h("div", { class: "sub" }, h("span", { class: "chip" }, level === 0 ? "Not built" : `Level ${level} of ${maxLevel(def)}`)), h("p", { class: "hint" }, def.description)),
      ),
      ...(action ? [h("button", { class: "btn secondary", onclick: () => (close(), action[1]()) }, action[0])] : []),
      h("h3", { class: "section-title" }, next ? "What it does (now → next level)" : "What it does"),
      effectTable(store, id, level),
      upgrade,
    );
  }, restore);
}

// ---------------------------------------------------------------- forest plots

export function openPlot(store: Store, plot: string): void {
  const sig = () => {
    const s = live(store);
    return JSON.stringify([s.builds.map((b) => b.id), canAfford(s, plotJob(s, store.data).cost), s.clearedPlots.length]);
  };
  liveSheet(store, "Clear the forest", sig, (content, close) => {
    const s = live(store);
    const job = plotJob(s, store.data);
    const free = builderFree(s);
    const afford = canAfford(s, job.cost);
    const wood = Object.entries(PLOT_RULES.reward).map(([id, n]) => `${n} ${item(id).name}`).join(" and ");
    content.replaceChildren(
      h("p", {}, `Clear this patch of forest to give your dragons more room to roam and more space for decorations. You'll get ${wood}.`),
      costList(store, job.cost),
      h(
        "div",
        { class: "action-foot" },
        h("div", { class: "odds" }, !free ? `Your builder is busy: ${jobName(s.builds[0])}.` : !afford ? "Not enough gold yet." : `Takes ${durationText(job.minutes)}.`),
        h(
          "button",
          {
            class: "btn big",
            disabled: !free || !afford,
            onclick: () => {
              try {
                store.update((st) => startClearPlot(st, plot, store.now(), store.data));
              } catch (e) {
                if (e instanceof BuildError) return toast(e.message, "error");
                throw e;
              }
              close();
              toast(`Chop chop! Done at ${clockTime(store.now() + job.minutes * 60_000)}.`);
            },
          },
          `Clear it · ${durationText(job.minutes)}`,
        ),
      ),
    );
  });
}

// ---------------------------------------------------------------- decorations

export function openDecoration(store: Store, world: WorldScene, id: number): void {
  const d = store.state.decorations.find((x) => x.id === id);
  if (!d) return;
  const def = decoration(d.type);
  const close = liveSheet(store, def.name, () => "", (content) => {
    content.replaceChildren(
      h("div", { class: "book-entry" }, h("img", { class: "pixel", src: BASE + decorationArt(d.type), alt: "", width: 128, height: 128, style: "object-fit: contain" })),
      h("p", {}, `Adds ${def.goldPerHour} gold an hour while it's out.`),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn", onclick: () => (close(), beginPlacement(store, world, id)) }, "Move"),
        h(
          "button",
          {
            class: "btn secondary",
            onclick: () => {
              store.update((s) => putAwayDecoration(s, id));
              close();
              toast(`${def.name} put away. Place it again from Build.`);
            },
          },
          "Put away",
        ),
      ),
    );
  });
}

/** Tap a tile to place the decoration. A banner at the top explains and lets you cancel. */
export function beginPlacement(store: Store, world: WorldScene, id: number): void {
  const d = store.state.decorations.find((x) => x.id === id);
  if (!d) return;
  document.querySelector(".place-banner")?.remove();
  const def = decoration(d.type);
  const end = () => {
    banner.remove();
    world.placing = null;
  };
  const banner = h(
    "div",
    { class: "place-banner", role: "status" },
    h("img", { class: "pixel", src: BASE + decorationArt(d.type), alt: "", width: 40, height: 40, style: "object-fit: contain" }),
    h("span", {}, `Tap an empty patch of grass for your ${def.name.toLowerCase()}.`),
    h(
      "button",
      {
        class: "btn small secondary",
        onclick: () => {
          end();
          toast(d.tile ? "Left where it was." : `${def.name} is waiting in Build.`);
        },
      },
      "Cancel",
    ),
  );
  document.getElementById("ui")!.append(banner);
  world.placing = (x, y) => {
    try {
      store.update((s) => placeDecoration(s, id, x, y, world.baseMap, store.data));
    } catch (e) {
      if (e instanceof BuildError) return toast(e.message, "error", 1800);
      throw e;
    }
    end();
    toast(`${def.name} placed!`);
  };
}
