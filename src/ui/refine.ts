// Refining: an overview of every station, and each station's jobs and recipes.
import { BUILDINGS, building, buildingArt, buildFor, levelOf, buildingUnlocked, maxLevel } from "../core/buildings";
import { islandDef } from "../core/map";
import { item, itemIcon, RARITY_COLORS } from "../core/items";
import {
  craftMs,
  hasWorkFor,
  isStation,
  jobOutputs,
  jobsAt,
  maxCraftable,
  recipe,
  recipeLevel,
  recipesFor,
  refineBlocker,
  startRefine,
  stationLevel,
  stationStats,
  TIER_LEVEL,
  type Recipe,
  type RefineJob,
} from "../core/refining";
import { BuildError } from "../core/buildings";
import type { Store } from "../game/store";
import type { WorldScene } from "../world/WorldScene";
import { openBuilding } from "./build";
import { h, navigate, toast } from "./dom";
import { clockTime, liveSheet, until } from "./live";

const BASE = import.meta.env.BASE_URL;
export const STATIONS = BUILDINGS.filter((b) => isStation(b.id));

function art(id: string, level: number): string {
  return BASE + buildingArt(id, Math.max(level, 1));
}

function shortTime(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim();
}

function icon(id: string, size = 32): HTMLElement {
  return h("img", { class: "pixel", src: BASE + itemIcon(id), alt: "", width: size, height: size });
}

function jobRow(job: RefineJob): HTMLElement {
  const [outId, n] = Object.entries(jobOutputs(job))[0];
  return h(
    "div",
    { class: "refine-job" },
    icon(outId),
    h(
      "div",
      { class: "build-progress" },
      h("span", { class: "bar", "aria-hidden": "true" }, h("span", { class: "fill", "data-from": job.startAt, "data-to": job.doneAt })),
      h("span", {}, `${item(outId).name} ×${n} · `, until(job.doneAt)),
    ),
  );
}

// ---------------------------------------------------------------- overview

export function openRefining(store: Store, world: WorldScene): void {
  const sig = () => {
    const s = store.state;
    return JSON.stringify([STATIONS.map((b) => [levelOf(s, b.id), !!buildFor(s, b.id), buildingUnlocked(s, b), hasWorkFor(s, b.id)]), s.refining.map((j) => j.id)]);
  };
  liveSheet(store, "Refine", sig, (content, close) => {
    const s = store.state;
    const rows = STATIONS.map((def) => {
      const level = levelOf(s, def.id);
      const jobs = jobsAt(s, def.id);
      const slots = stationStats(s, def.id).slots;
      const status =
        level === 0
          ? buildFor(s, def.id)
            ? h("span", {}, "Being built · ", until(buildFor(s, def.id)!.doneAt))
            : buildingUnlocked(s, def)
              ? "Not built yet. Tap to build it."
              : `Unlock ${islandDef(def.island).name} to build it.`
          : jobs.length
            ? `${jobs.length} of ${slots} jobs running`
            : hasWorkFor(s, def.id)
              ? "Idle, and you have things to refine"
              : "Idle";
      return h(
        "button",
        {
          class: `type-row ${level > 0 && jobs.length < slots && hasWorkFor(s, def.id) ? "ready" : ""}`,
          onclick: () => navigate(close, () => openRefining(store, world), () => (level > 0 ? openStation(store, world, def.id) : openBuilding(store, world, def.id))),
        },
        h("img", { class: "pixel building-thumb", src: art(def.id, level), alt: "", width: 64, height: 64 }),
        h(
          "div",
          { class: "trip-info" },
          h("div", { class: "trip-title" }, def.name, h("span", { class: "level-tag" }, level === 0 ? "Not built" : `Lv ${level}`)),
          h("div", { class: "trip-status" }, status),
          ...jobs.map(jobRow),
        ),
      );
    });
    content.replaceChildren(
      h("p", { class: "hint" }, "Expeditions bring back raw loot. Refine it here into planks, ingots, cut gems, leather, trinkets and food."),
      h("div", { class: "stack tight" }, ...rows),
    );
  });
}

// ---------------------------------------------------------------- one station

function recipeRow(store: Store, r: Recipe): HTMLElement {
  const s = store.state;
  const level = levelOf(s, r.station);
  const locked = level < recipeLevel(r);
  const can = maxCraftable(s, r);
  const blocker = refineBlocker(s, r, 1);
  const [outId, outN] = Object.entries(r.outputs)[0];
  const make = (n: number) => {
    let job: RefineJob | undefined;
    try {
      store.update((st) => (job = startRefine(st, r.id, n, store.now())));
    } catch (e) {
      if (e instanceof BuildError) return toast(e.message, "error");
      throw e;
    }
    toast(`Making ${item(outId).name} ×${outN * n}. Ready at ${clockTime(job!.doneAt)}.`);
  };
  return h(
    "div",
    { class: `recipe-row ${locked ? "locked" : ""}`, style: `--rarity:${RARITY_COLORS[r.tier]}` },
    h(
      "div",
      { class: "recipe-line" },
      ...Object.entries(r.inputs).flatMap(([id, n], i) => [
        i ? h("span", { class: "recipe-plus" }, "+") : null,
        h("span", { class: `recipe-item ${(s.inventory[id] ?? 0) >= n ? "" : "short"}` }, icon(id), h("span", {}, h("strong", {}, `${n}× `), item(id).name, h("small", {}, ` (have ${s.inventory[id] ?? 0})`))),
      ]),
      h("span", { class: "recipe-arrow" }, "→"),
      h("span", { class: "recipe-item out" }, icon(outId), h("span", {}, h("strong", {}, `${outN}× `), item(outId).name)),
    ),
    locked
      ? h("div", { class: "hint" }, `Needs level ${recipeLevel(r)}.`)
      : h(
          "div",
          { class: "recipe-actions" },
          h("span", { class: "hint" }, `${shortTime(craftMs(r, 1, level))} each`),
          h("button", { class: "btn small", disabled: !!blocker, onclick: () => make(1) }, "Make 1"),
          can > 1 ? h("button", { class: "btn small secondary", disabled: !!blocker, onclick: () => make(can) }, `Make ${can}`) : null,
        ),
  );
}

export function openStation(store: Store, world: WorldScene, id: string): void {
  const def = building(id);
  const restore = world.focusBuilding(id);
  let moreOpen: boolean | null = null; // remembers the "Other recipes" fold across redraws
  const sig = () => {
    const s = store.state;
    const counts = recipesFor(id).map((r) => Object.keys(r.inputs).map((i) => s.inventory[i] ?? 0).join("."));
    return JSON.stringify([levelOf(s, id), jobsAt(s, id).map((j) => j.id), counts]);
  };
  liveSheet(
    store,
    def.name,
    sig,
    (content, close) => {
      const s = store.state;
      const level = levelOf(s, id);
      const { slots, speed } = stationStats(s, id);
      const jobs = jobsAt(s, id);
      const all = recipesFor(id);
      const have = (r: Recipe) => Object.keys(r.inputs).some((i) => (s.inventory[i] ?? 0) > 0);
      const ready = all.filter((r) => recipeLevel(r) <= level && maxCraftable(s, r) > 0);
      const rest = all.filter((r) => !ready.includes(r));
      const next = level < maxLevel(def) ? stationLevel(id, level + 1) : null;
      const unlockNext = Object.entries(TIER_LEVEL).filter(([, l]) => l === level + 1).map(([t]) => t);
      content.replaceChildren(
        h(
          "div",
          { class: "dragon-head" },
          h("img", { class: "pixel building-portrait", src: art(id, level), alt: "", width: 96, height: 96 }),
          h(
            "div",
            { class: "info" },
            h("div", { class: "sub" }, h("span", { class: "chip" }, `Level ${level} of ${maxLevel(def)}`)),
            h("p", { class: "hint" }, `${slots} job${slots === 1 ? "" : "s"} at once · works at ${Math.round(10000 / speed)}% speed`),
            next ? h("p", { class: "hint" }, `Level ${level + 1}: ${next.slots} jobs, faster${unlockNext.length ? `, unlocks ${unlockNext.join(" and ")} recipes` : ""}.`) : null,
          ),
        ),
        h("button", { class: "btn secondary", onclick: () => navigate(close, () => openStation(store, world, id), () => openBuilding(store, world, id)) }, level < maxLevel(def) ? "Upgrade" : "Building details"),
        h("h3", { class: "section-title" }, `Working (${jobs.length} of ${slots})`),
        jobs.length ? h("div", { class: "stack tight" }, ...jobs.map(jobRow)) : h("p", { class: "hint" }, "Nothing on the go. Pick a recipe below."),
        h("h3", { class: "section-title" }, "You can make"),
        ready.length
          ? h("div", { class: "stack tight" }, ...ready.map((r) => recipeRow(store, r)))
          : h("p", { class: "hint" }, "You don't have enough of anything this station refines. Send dragons out to find more."),
        ...(rest.length
          ? [
              h(
                "details",
                { class: "more-recipes", open: moreOpen ?? (ready.length === 0 && rest.some(have)), ontoggle: (e: Event) => (moreOpen = (e.target as HTMLDetailsElement).open) },
                h("summary", {}, `Other recipes (${rest.length})`),
                h("div", { class: "stack tight" }, ...rest.sort((a, b) => recipeLevel(a) - recipeLevel(b)).map((r) => recipeRow(store, r))),
              ),
            ]
          : []),
      );
    },
    restore,
  );
}

/** Toast text for a finished job. */
export function refinedText(job: RefineJob): string {
  const out = Object.entries(jobOutputs(job))
    .map(([i, n]) => `${item(i).name} ×${n}`)
    .join(", ");
  return `${building(recipe(job.recipe).station).name}: ${out} ready!`;
}
