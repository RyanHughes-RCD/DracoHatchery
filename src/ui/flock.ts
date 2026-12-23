// The flock: every dragon, out or in storage, with its stat chart and stat total, sortable. Tap one for its details.
import type { StatName } from "../core/data";
import { dragonsAway } from "../core/expeditions";
import { statTotal } from "../core/selling";
import type { Store } from "../game/store";
import { h, navigate } from "./dom";
import { openDragonSheet, statIcon } from "./dragonSheet";
import { liveSheet } from "./live";
import { radarChart, radarScale } from "./radar";

const BASE = import.meta.env.BASE_URL;
type Sort = "total" | "element" | "newest";
const SORTS: [Sort, string][] = [
  ["total", "Strongest"],
  ["element", "Element"],
  ["newest", "Newest"],
];
let sort: Sort = "total";
let view: "out" | "storage" = "out";

export function openFlock(store: Store): void {
  const sig = () => JSON.stringify([store.state.dragons, store.state.storage, sort, view, [...dragonsAway(store.state, store.now())]]);
  liveSheet(store, "Your flock", sig, (content, close, redraw) => {
    const b = store.data.balance;
    const names = b.stats.names as StatName[];
    const stored = view === "storage";
    const dragons = [...(stored ? store.state.storage : store.state.dragons)];
    if (sort === "total") dragons.sort((x, y) => statTotal(y) - statTotal(x));
    else if (sort === "element") dragons.sort((x, y) => store.elements.get(x.element).order - store.elements.get(y.element).order || statTotal(y) - statTotal(x));
    else dragons.sort((x, y) => y.bornAt - x.bornAt || y.id - x.id);
    // One scale for everyone, so the charts compare at a glance.
    const best = Math.max(0, ...dragons.flatMap((d) => names.map((n) => d.stats[n])));
    const scale = radarScale({ best } as never, b.radar.minScale, b.radar.step);
    const away = dragonsAway(store.state, store.now());
    const grand = dragons.reduce((sum, d) => sum + statTotal(d), 0);

    const cap = b.storage.capacity;
    const intro = stored
      ? dragons.length
        ? `${dragons.length} of ${cap} storage spaces used · total ${grand}. Stored dragons rest: no gold, breeding or expeditions, and they don't take up room in the nest. Tap one to take it out.`
        : `Storage is empty. Open a dragon and tap "Put in storage" to keep it safe without it taking up room in the nest (up to ${cap}).`
      : `${dragons.length} dragons · flock total ${grand}. Tap a dragon to feed, rename, store or sell it.`;
    content.replaceChildren(
      h(
        "div",
        { class: "segmented two", role: "tablist", "aria-label": "Which dragons" },
        ...([["out", `Out (${store.state.dragons.length})`], ["storage", `Storage (${store.state.storage.length})`]] as const).map(([id, label]) =>
          h("button", { class: view === id ? "on" : "", role: "tab", "aria-selected": view === id ? "true" : "false", onclick: () => ((view = id), redraw()) }, label),
        ),
      ),
      h("p", { class: "hint" }, intro),
      h(
        "div",
        { class: "segmented", role: "radiogroup", "aria-label": "Sort by" },
        ...SORTS.map(([id, label]) =>
          h("button", { class: sort === id ? "on" : "", role: "radio", "aria-checked": sort === id ? "true" : "false", onclick: () => ((sort = id), redraw()) }, label),
        ),
      ),
      h(
        "div",
        { class: "flock-grid" },
        ...dragons.map((d) =>
          h(
            "button",
            { class: "flock-card", "aria-label": `${d.name}, ${store.elements.get(d.element).name}, stat total ${statTotal(d)}`, onclick: () => navigate(close, () => openFlock(store), () => openDragonSheet(store, d.id)) },
            h(
              "div",
              { class: "flock-head" },
              h("img", { class: "pixel", src: BASE + store.data.sprites[d.element].file, alt: "", width: 40, height: 40 }),
              h("div", { class: "flock-name" }, h("strong", {}, d.name), h("small", {}, `${store.elements.get(d.element).name} · Gen ${d.generation}`)),
            ),
            radarChart(d.stats, names, scale, statIcon),
            h("div", { class: "flock-total" }, "Total ", h("strong", {}, String(statTotal(d)))),
            away.has(d.id) ? h("div", { class: "flock-away" }, "On an expedition") : null,
            stored ? h("div", { class: "flock-away" }, "In storage") : null,
          ),
        ),
      ),
    );
  });
}
