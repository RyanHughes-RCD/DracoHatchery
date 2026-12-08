// The bag: everything in the player's inventory, grouped by kind.
import { ITEMS, itemIcon, RARITY_COLORS, type ItemCategory } from "../core/items";
import type { Store } from "../game/store";
import { h, openSheet, toast } from "./dom";

const BASE = import.meta.env.BASE_URL;
const GROUPS: [ItemCategory, string][] = [
  ["food", "Food"],
  ["material", "Materials"],
  ["ore", "Ores"],
  ["gem", "Gems"],
  ["wood", "Wood"],
  ["resin", "Resin"],
];

export function openBag(store: Store): void {
  const inv = store.state.inventory;
  const sections = GROUPS.map(([cat, title]) => {
    const items = ITEMS.filter((i) => i.category === cat && (inv[i.id] ?? 0) > 0);
    if (!items.length) return null;
    return h(
      "div",
      {},
      h("h3", {}, title),
      h(
        "div",
        { class: "bag-grid" },
        ...items.map((i) =>
          h(
            "button",
            { class: "bag-cell", style: `--rarity:${RARITY_COLORS[i.rarity]}`, "aria-label": `${i.name}, ${inv[i.id]}`, onclick: () => toast(`${i.name}: ${i.description}${i.nutrition ? ` (+${i.nutrition} XP food)` : ""}`, "info", 3500) },
            h("img", { class: "pixel", src: BASE + itemIcon(i.id), alt: "", width: 32, height: 32 }),
            h("span", { class: "count" }, String(inv[i.id])),
          ),
        ),
      ),
    );
  }).filter((x): x is HTMLDivElement => x !== null);
  openSheet("Bag", sections.length ? sections : [h("p", {}, "Your bag is empty. Send dragons on expeditions to find things.")]);
}
