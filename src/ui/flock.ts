// The flock: every dragon with its stat chart and stat total, sortable. Tap one for its details.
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

export function openFlock(store: Store): void {
  const sig = () => JSON.stringify([store.state.dragons, sort, [...dragonsAway(store.state, store.now())]]);
  liveSheet(store, "Your flock", sig, (content, close, redraw) => {
    const b = store.data.balance;
    const names = b.stats.names as StatName[];
    const dragons = [...store.state.dragons];
    if (sort === "total") dragons.sort((x, y) => statTotal(y) - statTotal(x));
    else if (sort === "element") dragons.sort((x, y) => store.elements.get(x.element).order - store.elements.get(y.element).order || statTotal(y) - statTotal(x));
    else dragons.sort((x, y) => y.bornAt - x.bornAt || y.id - x.id);
    // One scale for everyone, so the charts compare at a glance.
    const best = Math.max(0, ...dragons.flatMap((d) => names.map((n) => d.stats[n])));
    const scale = radarScale({ best } as never, b.radar.minScale, b.radar.step);
    const away = dragonsAway(store.state, store.now());
    const grand = dragons.reduce((sum, d) => sum + statTotal(d), 0);

    content.replaceChildren(
      h("p", { class: "hint" }, `${dragons.length} dragons · flock total ${grand}. Tap a dragon to feed, rename or sell it.`),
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
          ),
        ),
      ),
    );
  });
}
