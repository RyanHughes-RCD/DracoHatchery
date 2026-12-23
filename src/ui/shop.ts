// The shop: generation-0 eggs of every element you've discovered, so no line is ever lost for good.
import { eggArt, hatchMs, roomLeft } from "../core/breeding";
import { effects } from "../core/buildings";
import { randomSeed } from "../core/rng";
import { buyEgg, buyEggBlocker, eggPrice, ShopError } from "../core/shop";
import type { Store } from "../game/store";
import { sfx } from "../game/sound";
import { h, toast } from "./dom";
import { liveSheet } from "./live";

const BASE = import.meta.env.BASE_URL;

function hours(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const hh = Math.floor(m / 60), mm = m % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

export function openShop(store: Store): void {
  const sig = () => JSON.stringify([Math.floor(store.state.gold), store.state.eggs.length, store.state.dragons.length, store.state.discovered.length]);
  liveSheet(store, "Shop", sig, (content) => {
    const s = store.state;
    const b = store.data.balance;
    const eff = effects(s);
    const kinds = [...s.discovered].sort((x, y) => store.elements.get(x).order - store.elements.get(y).order);
    const hatch = hours(hatchMs(false, b, eff.hatchSpeed));
    const rows = kinds.map((id) => {
      const el = store.elements.get(id);
      const price = eggPrice(id, store.elements, b);
      const why = buyEggBlocker(s, id, store.elements, b);
      return h(
        "div",
        { class: "trip-row shop-row" },
        h("img", { class: "pixel egg-icon", src: BASE + eggArt(id), alt: "" }),
        h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, `${el.name} egg`), h("div", { class: "trip-status" }, `Tier ${el.tier} · Gen 0`)),
        h("button", { class: `btn small ${why ? "secondary" : ""}`, "aria-label": `Buy ${el.name} egg for ${price} gold`, onclick: () => buy(id) }, `${price} g`),
      );
    });
    const full = s.eggs.length >= eff.maxEggs ? `The Hatchery is full (${eff.maxEggs} eggs).` : roomLeft(s) <= 0 ? "Your Dragon Nest is full. Store or sell a dragon to make room." : null;
    content.replaceChildren(
      h("h3", { class: "section-title" }, "Eggs"),
      h("p", { class: "hint" }, `Fresh generation-0 eggs of any element you've discovered, in case you lose a line. They go to the Hatchery and hatch in ${hatch}.`),
      full ? h("p", { class: "hint" }, h("strong", {}, full)) : "",
      ...rows,
    );
  });

  const buy = (id: string) => {
    try {
      store.update((s) => void buyEgg(s, id, store.now(), randomSeed(), store.elements, store.data.balance));
    } catch (e) {
      if (e instanceof ShopError) return toast(e.message, "error");
      throw e;
    }
    sfx("coins");
    toast(`A ${store.elements.get(id).name} egg is in the Hatchery.`);
  };
}
