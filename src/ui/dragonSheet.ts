// Dragon details: radar chart, stats with feeding progress, feeding, renaming, storage and selling.
import type { StatName } from "../core/data";
import type { Dragon } from "../core/dragons";
import { feed, FeedError, nutritionFor, renameDragon, xpToNext } from "../core/feeding";
import { moodNotes } from "../core/habitats";
import { FOODS, item, itemIcon } from "../core/items";
import type { Store } from "../game/store";
import { confirmSheet, h, openSheet, toast } from "./dom";
import { retrieveBlocker, retrieveDragon, storeBlocker, storeDragon, StorageError } from "../core/storage";
import { sellBlocker, sellDragon, SellError, sellPrice } from "../core/selling";
import { sfx } from "../game/sound";
import { radarChart, radarScale } from "./radar";

const BASE = import.meta.env.BASE_URL;
export const statLabel = (s: StatName) => s[0].toUpperCase() + s.slice(1);
export const statIcon = (s: StatName) => `${BASE}art/stats/${s}.png`;

export function openDragonSheet(store: Store, dragonId: number): void {
  const names = store.data.balance.stats.names as StatName[];
  let selected: StatName = names[0];
  const content = h("div", { class: "stack" });
  let unsubscribe = () => {};
  const close = openSheet("Dragon", [content], () => unsubscribe());

  const findDragon = () => store.state.dragons.find((x) => x.id === dragonId) ?? store.state.storage.find((x) => x.id === dragonId);

  const render = () => {
    const d = findDragon();
    if (!d) return close.back(); // sold: back to the flock if that's where we came from
    const stored = store.state.storage.includes(d);
    const b = store.data.balance;
    const el = store.elements.get(d.element);
    const scroller = content.closest(".body");
    const keepScroll = scroller?.scrollTop ?? 0;

    const header = h(
      "div",
      { class: "dragon-head" },
      h("img", { class: "portrait", src: BASE + store.data.sprites[d.element].file, alt: "", width: 96, height: 96 }),
      h(
        "div",
        { class: "info" },
        h("h2", { class: "dragon-name" }, d.name),
        h("div", { class: "sub" }, h("span", { class: "chip" }, el.name), h("span", { class: "nowrap" }, `Generation ${d.generation}`)),
        h("button", { class: "link-btn", onclick: () => rename() }, "Rename"),
      ),
    );

    const chart = radarChart(d.stats, names, radarScale(d.stats, b.radar.minScale, b.radar.step), statIcon);

    const rows = names.map((s) => {
      const value = d.stats[s];
      const maxed = value >= b.stats.maxPerStat;
      const need = xpToNext(value, b);
      const pct = maxed ? 100 : Math.min(100, (d.statXp[s] / need) * 100);
      return h(
        "button",
        { class: `stat-row ${s === selected ? "selected" : ""}`, "aria-pressed": s === selected ? "true" : "false", onclick: () => ((selected = s), render()) },
        h("img", { class: "pixel stat-icon", src: statIcon(s), alt: "", width: 24, height: 24 }),
        h("span", { class: "stat-name" }, statLabel(s)),
        h("span", { class: "bar", "aria-hidden": "true" }, h("span", { class: "fill", style: `width:${pct.toFixed(0)}%` })),
        h("span", { class: "stat-value" }, maxed ? "MAX" : String(value)),
      );
    });

    const foods = FOODS.filter((f) => (store.state.inventory[f.id] ?? 0) > 0);
    const selMaxed = d.stats[selected] >= b.stats.maxPerStat;
    const feedList = selMaxed
      ? h("p", {}, `${statLabel(selected)} is at its maximum.`)
      : foods.length === 0
        ? h("p", {}, "You have no food. Cook fish, meat and forage at the Cookery (tap Refine) to make some.")
        : h(
            "div",
            { class: "food-list" },
            ...foods.map((f) => {
              const xp = nutritionFor(f.id, selected, b);
              const bonus = f.bonusStat === selected;
              const count = store.state.inventory[f.id];
              const doFeed = (n: number) => () => feedOne(f.id, n);
              return h(
                "div",
                { class: "food-row" },
                h("img", { class: "pixel item-icon", src: BASE + itemIcon(f.id), alt: "", width: 32, height: 32 }),
                h("div", { class: "food-info" }, h("div", { class: "food-name" }, f.name, h("span", { class: "count" }, ` ×${count}`)), h("div", { class: `food-xp ${bonus ? "bonus" : ""}` }, `+${xp} XP${bonus ? " · favourite" : ""}`)),
                h("button", { class: "btn small", onclick: doFeed(1) }, "Feed"),
                count >= 5 ? h("button", { class: "btn small secondary", onclick: doFeed(5) }, "×5") : null,
              );
            }),
          );

    const storeBlock = stored ? retrieveBlocker(store.state, dragonId) : storeBlocker(store.state, dragonId, store.now(), b);
    content.replaceChildren(
      header,
      stored ? h("div", { class: "mood-box" }, h("strong", {}, "In storage."), " Resting out of sight: no gold, breeding or expeditions until you take it out.") : (moodBox(store, d) ?? ""),
      h("div", { class: "radar-wrap" }, chart),
      h("div", { class: "stat-list" }, ...rows),
      ...(stored
        ? []
        : [
            h("h3", { class: "feed-title" }, `Feed ${statLabel(selected)}`),
            h("p", { class: "hint" }, `${d.statXp[selected]} / ${xpToNext(d.stats[selected], b)} XP to the next point. Tap a stat above to choose what to train.`),
            feedList,
          ]),
      h("h3", {}, "Storage"),
      h(
        "p",
        { class: "hint" },
        stored
          ? (storeBlock ?? `Bring ${d.name} back to the islands. It needs room in the Dragon Nest.`)
          : (storeBlock ?? `Put ${d.name} away to free room in the nest without losing it. Storage holds ${b.storage.capacity} (${store.state.storage.length} used).`),
      ),
      h("div", { class: "row" }, h("button", { class: `btn ${storeBlock ? "secondary" : ""}`, onclick: () => toggleStorage(stored) }, stored ? "Take out of storage" : "Put in storage")),
      h("h3", {}, "Sell"),
      h("p", { class: "hint" }, `${d.name} would fetch ${sellPrice(d, b)} gold. Selling can't be undone.`),
      h("div", { class: "row sell-row" }, h("button", { class: "btn danger", onclick: () => sell() }, `Sell for ${sellPrice(d, b)} gold`)),
    );
    if (scroller) scroller.scrollTop = keepScroll;
  };

  const feedOne = (itemId: string, count: number) => {
    let result;
    try {
      store.update((s) => {
        result = feed(s, dragonId, selected, itemId, count, store.data.balance, store.now());
      });
    } catch (e) {
      if (e instanceof FeedError) return toast(e.message, "error");
      throw e;
    }
    const r = result!;
    store.emitEvent({ type: "fed", dragonId });
    if (r.gained > 0) toast(`${statLabel(r.stat)} +${r.gained}, now ${r.value}!${r.maxed ? " That's the maximum." : ""}`);
    else toast(`${item(itemId).name}: yum!`, "info", 1200);
  };

  const toggleStorage = (stored: boolean) => {
    const b = store.data.balance;
    const name = findDragon()?.name ?? "";
    try {
      store.update((s) => (stored ? retrieveDragon(s, dragonId, store.now(), b) : storeDragon(s, dragonId, store.now(), b)));
    } catch (e) {
      if (e instanceof StorageError) return toast(e.message, "error");
      throw e;
    }
    toast(stored ? `${name} is back on the islands.` : `${name} is resting in storage.`);
  };

  const sell = async () => {
    const d = findDragon();
    if (!d) return;
    const b = store.data.balance;
    const why = sellBlocker(store.state, dragonId, store.now(), b);
    if (why) return toast(why, "error");
    const price = sellPrice(d, b);
    if (!(await confirmSheet(`Sell ${d.name}?`, `${d.name} will leave your hatchery for good, and you'll get ${price} gold.`, `Sell for ${price} gold`, true))) return;
    try {
      store.update((s) => sellDragon(s, dragonId, store.now(), b));
    } catch (e) {
      if (e instanceof SellError) return toast(e.message, "error");
      throw e;
    }
    sfx("coins");
    toast(`${d.name} found a new home. +${price} gold`);
  };

  const rename = () => {
    const d = findDragon();
    if (!d) return;
    const input = h("input", { type: "text", value: d.name, maxlength: store.data.balance.stats.nameMaxLength, "aria-label": "Dragon name", autocomplete: "off", enterkeyhint: "done" }) as HTMLInputElement;
    const save = () => {
      try {
        store.update((s) => renameDragon(s, dragonId, input.value, store.data.balance));
        closeRename();
      } catch (e) {
        toast((e as Error).message, "error");
      }
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && save());
    const closeRename = openSheet("Rename", [input, h("div", { class: "row" }, h("button", { class: "btn", onclick: save }, "Save"))]);
    input.focus();
    input.select();
  };

  unsubscribe = store.subscribe(render);
  render();
}

/** How the dragon feels where it lives, what that gives, and how to cheer it up. */
function moodBox(store: Store, d: Dragon): HTMLElement | null {
  const n = moodNotes(store.state, d);
  if (!n) return null;
  return h(
    "div",
    { class: `mood-box mood-${n.mood.id}` },
    h("div", {}, h("strong", {}, n.mood.name), ` ${n.where}`),
    h("div", { class: "mood-perk" }, n.perk),
    h("div", { class: "hint" }, n.tip),
  );
}
