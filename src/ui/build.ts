// Building: the Build menu, each building's upgrade sheet, unlocking islands and decorations.
import { biomeFansText, biomeName, HABITATS } from "../core/habitats";
import {
  BUILDINGS,
  BuildError,
  buildingArt,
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
  islandBuild,
  buildingUnlocked,
  maxLevel,
  nextLevel,
  placeBuilding,
  placeDecoration,
  putAwayDecoration,
  spotOf,
  startUnlockIsland,
  startUpgrade,
  unlockableIslands,
  type Build,
  type Cost,
  type EffectKey,
  type Effects,
} from "../core/buildings";
import { goldCap, goldPerHour } from "../core/economy";
import { item, itemIcon } from "../core/items";
import { islandDef, ISLANDS, neighbours } from "../core/map";
import type { GameState } from "../core/state";
import type { Store } from "../game/store";
import type { WorldScene } from "../world/WorldScene";
import { openBag } from "./bag";
import { h, navigate, toast } from "./dom";
import { openExpeditions } from "./expeditions";
import { openGenePool } from "./genePool";
import { clockTime, liveSheet, until } from "./live";
import { openStation } from "./refine";
import { isStation, stationLevel, TIER_LEVEL } from "../core/refining";
import { sfx } from "../game/sound";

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

/** A building's picture at a level; one not built yet shows what level 1 will look like. */
function buildingImg(id: string, level: number): string {
  return BASE + buildingArt(id, Math.max(level, 1));
}

function jobName(b: Build): string {
  return b.kind === "building" ? `${building(b.building).name} → level ${b.toLevel}` : `Unlocking ${islandDef(b.island).name}`;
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
  store.emitEvent({ type: "action", action: "buildMenu" });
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
            ? !buildingUnlocked(s, def) ? `Unlock ${islandDef(def.island).name} first` : canAfford(s, next.cost ?? {}) ? "Ready to build" : "Not built yet"
            : canAfford(s, next.cost ?? {}) ? "Upgrade ready" : `Next: level ${level + 1}`;
      return h(
        "button",
        { class: `type-row ${next && !job && canAfford(s, next.cost ?? {}) ? "ready" : ""}`, onclick: () => navigate(close, () => openBuildMenu(store, world), () => openBuilding(store, world, def.id)) },
        h("img", { class: "pixel building-thumb", src: buildingImg(def.id, level), alt: "", width: 64, height: 64 }),
        h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, def.name, h("span", { class: "level-tag" }, level === 0 ? "Not built" : `Lv ${level}`)), h("div", { class: "trip-status" }, status)),
      );
    });

    const decoRow = (d: (typeof DECORATIONS)[number]) => {
      const stored = s.decorations.filter((x) => x.type === d.id && !x.tile);
      return h(
        "div",
        { class: "trip-row deco-row" },
        h("img", { class: "pixel deco-thumb", src: BASE + decorationArt(d.id), alt: "", width: 48, height: 48 }),
        h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, d.name), h("div", { class: "trip-status" }, `+${d.goldPerHour} gold/h when placed`), lovedBy(s, d.biomes), costList(store, d.cost)),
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
      h("h3", { class: "section-title" }, "Islands"),
      h("p", { class: "hint" }, `You have ${s.islands.length} of ${ISLANDS.length} islands. Tap a faded island to unlock it.`),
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
    return JSON.stringify([levelOf(s, id), s.builds.map((b) => b.id), n ? canAfford(s, n.cost ?? {}) : null, spotOf(s, id)]);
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
    else if (!buildingUnlocked(s, def)) upgrade = h("p", { class: "hint" }, `Unlock ${islandDef(def.island).name} to build this. Tap that island to see what it takes.`);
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
                // A new building needs a spot first: the sheet closes and the player picks one.
                if (!spotOf(s, id)) return (close(), beginBuildingPlacement(store, world, id, "build"));
                try {
                  store.update((st) => startUpgrade(st, id, store.now()));
                } catch (e) {
                  if (e instanceof BuildError) return toast(e.message, "error");
                  throw e;
                }
                sfx("build");
                toast(`Building started! Back at ${clockTime(store.now() + (next.minutes ?? 0) * 60_000)}.`);
              },
            },
            level === 0 && !spotOf(s, id) ? "Choose a spot" : level === 0 ? `Build · ${durationText(next.minutes ?? 0)}` : `Upgrade · ${durationText(next.minutes ?? 0)}`,
          ),
        ),
      );
    }

    content.replaceChildren(
      h(
        "div",
        { class: "dragon-head" },
        h("img", { class: "pixel building-portrait", src: buildingImg(id, level), alt: "", width: 96, height: 96 }),
        h("div", { class: "info" }, h("div", { class: "sub" }, h("span", { class: "chip" }, level === 0 ? "Not built" : `Level ${level} of ${maxLevel(def)}`)), h("p", { class: "hint" }, def.description)),
      ),
      ...(action ? [h("button", { class: "btn secondary", onclick: () => navigate(close, () => openBuilding(store, world, id), action[1]) }, action[0])] : []),
      ...(level > 0 || job
        ? [h("button", { class: "btn secondary", onclick: () => (close(), beginBuildingPlacement(store, world, id, "move")) }, spotOf(s, id) ? "Move it" : "Place it")]
        : []),
      h("h3", { class: "section-title" }, next ? "What it does (now → next level)" : "What it does"),
      effectTable(store, id, level),
      upgrade,
    );
  }, restore);
}

// ---------------------------------------------------------------- islands

export function openIsland(store: Store, id: string): void {
  const isl = islandDef(id);
  const sig = () => {
    const s = live(store);
    return JSON.stringify([s.builds.map((b) => b.id), canAfford(s, isl.cost), s.islands]);
  };
  liveSheet(store, isl.name, sig, (content, close) => {
    const s = live(store);
    const job = islandBuild(s, id);
    const here = BUILDINGS.filter((b) => b.island === id).map((b) => b.name);
    const fans = biomeFansText(s, isl.biome);
    const intro = h(
      "p",
      {},
      `A ${biomeName(isl.biome)} island with room for ${isl.tiles.length} tiles of buildings, decorations and roaming dragons.${here.length ? ` Unlocking it lets you build: ${here.join(", ")}.` : ""}${fans ? ` ${fans} dragons love it here.` : ""}`,
    );
    if (s.islands.includes(id)) return content.replaceChildren(intro, h("p", { class: "hint" }, "This island is yours."));
    if (job) return content.replaceChildren(intro, h("h3", {}, "Unlocking"), progress(job), h("p", { class: "hint" }, `Done at ${clockTime(job.doneAt)}.`));
    if (!unlockableIslands(s).includes(id)) {
      const near = neighbours(id).map((n) => islandDef(n).name).join(" or ");
      return content.replaceChildren(intro, h("p", { class: "hint" }, `It's too far out for now. Unlock ${near} first.`));
    }
    const free = builderFree(s);
    const afford = canAfford(s, isl.cost);
    content.replaceChildren(
      intro,
      costList(store, isl.cost),
      h(
        "div",
        { class: "action-foot" },
        h("div", { class: "odds" }, !free ? `Your builder is busy: ${jobName(s.builds[0])}.` : !afford ? "Not enough gold yet." : `Takes ${durationText(isl.minutes)}.`),
        h(
          "button",
          {
            class: "btn big",
            disabled: !free || !afford,
            onclick: () => {
              try {
                store.update((st) => startUnlockIsland(st, id, store.now()));
              } catch (e) {
                if (e instanceof BuildError) return toast(e.message, "error");
                throw e;
              }
              sfx("build");
              close();
              toast(`Your builder is off to settle it. Done at ${clockTime(store.now() + isl.minutes * 60_000)}.`);
            },
          },
          `Unlock · ${durationText(isl.minutes)}`,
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
  world.placingBuilding = null;
  world.clearGhost();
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

/**
 * Pick where a building goes: a preview follows your taps (green fits, red doesn't), and the
 * banner's button builds it there (paying then) or moves it.
 */
export function beginBuildingPlacement(store: Store, world: WorldScene, id: string, mode: "build" | "move"): void {
  document.querySelector(".place-banner")?.remove();
  world.placing = null;
  world.placingBuilding = null;
  world.clearGhost();
  const def = building(id);
  const level = levelOf(store.state, id);
  let spot: [number, number] | null = mode === "move" ? spotOf(store.state, id) : null;
  if (!spot) spot = world.suggestSpot(id);
  const end = () => {
    banner.remove();
    world.placingBuilding = null;
    world.clearGhost();
  };
  const minutes = nextLevel(store.state, id)?.minutes ?? 0;
  const confirm = h(
    "button",
    {
      class: "btn small",
      onclick: () => {
        if (!spot) return;
        const [x, y] = spot;
        try {
          if (mode === "build") store.update((st) => startUpgrade(st, id, store.now(), { x, y, map: world.baseMap }));
          else store.update((st) => placeBuilding(st, id, x, y, world.baseMap));
        } catch (e) {
          if (e instanceof BuildError) return toast(e.message, "error", 2200);
          throw e;
        }
        end();
        if (mode === "build") {
          sfx("build");
          toast(`Building started! Back at ${clockTime(store.now() + minutes * 60_000)}.`);
        } else toast(`${def.name} moved.`);
      },
    },
    mode === "build" ? "Build here" : "Move here",
  ) as HTMLButtonElement;
  const banner = h(
    "div",
    { class: "place-banner", role: "status" },
    h("img", { class: "pixel", src: buildingImg(id, Math.max(level, 1)), alt: "", width: 40, height: 40, style: "object-fit: contain" }),
    h("span", {}, `Tap or drag to where the ${def.name} should go.`),
    h("div", { class: "place-buttons" }, h("button", { class: "btn small secondary", onclick: () => (end(), toast(mode === "build" ? `${def.name} is waiting in Build.` : "Left where it was.")) }, "Cancel"), confirm),
  );
  document.getElementById("ui")!.append(banner);
  const show = () => {
    confirm.disabled = !spot || !world.showGhost(id, spot[0], spot[1]);
  };
  world.placingBuilding = (x, y) => {
    spot = [x, y];
    show();
  };
  if (spot) show();
  else confirm.disabled = true;
}

/** Which dragons love a decoration: a chip per biome (or "Every dragon"). */
function lovedBy(s: GameState, biomes: string[]): HTMLElement | null {
  if (!biomes.length) return null;
  if (biomes.length === Object.keys(HABITATS.biomes).length) return h("div", { class: "loved-by" }, h("span", { class: "chip" }, "Every dragon"));
  return h(
    "div",
    { class: "loved-by" },
    ...biomes.map((b) => {
      const fans = biomeFansText(s, b);
      return h("span", { class: `chip biome-${b}`, title: fans ? `${fans} dragons love it` : "" }, biomeName(b));
    }),
  );
}
