// The collection book: every element, discovered ones with art, the rest as silhouettes.
import type { StatName } from "../core/data";
import type { Store } from "../game/store";
import { h, openSheet } from "./dom";
import { statLabel } from "./dragonSheet";

const BASE = import.meta.env.BASE_URL;

export function openBook(store: Store): void {
  const discovered = new Set(store.state.discovered);
  const total = store.elements.list.length;
  const grid = h(
    "div",
    { class: "book-grid" },
    ...store.elements.list.map((e) => {
      const known = discovered.has(e.id);
      return h(
        "button",
        { class: `book-cell ${known ? "" : "unknown"}`, "aria-label": known ? e.name : "Undiscovered element", onclick: () => openEntry(store, e.id) },
        h("img", { class: "pixel", src: BASE + store.data.sprites[e.id].file, alt: "", width: 64, height: 64, loading: "lazy" }),
        h("span", {}, known ? e.name : "???"),
      );
    }),
  );
  openSheet("Collection book", [h("p", {}, `${discovered.size} of ${total} elements discovered.`), grid]);
}

function openEntry(store: Store, id: string): void {
  const e = store.elements.get(id);
  const known = store.state.discovered.includes(id);
  const owned = store.state.dragons.filter((d) => d.element === id).length;
  const img = h("img", { class: `pixel book-big ${known ? "" : "unknown"}`, src: BASE + store.data.sprites[id].file, alt: "", width: 128, height: 128 });
  const body: HTMLElement[] = [h("div", { class: "book-entry" }, img)];
  if (known) {
    const aff = store.elements.affinity(id);
    const top = (Object.keys(aff) as StatName[]).sort((a, b) => aff[b] - aff[a]).slice(0, 2);
    const recipe = e.parents ? `${store.elements.get(e.parents[0]).name} + ${store.elements.get(e.parents[1]).name}` : "Base element";
    body.push(
      h("dl", { class: "facts" }, h("dt", {}, "Recipe"), h("dd", {}, recipe), h("dt", {}, "Good at"), h("dd", {}, top.map(statLabel).join(" and ")), h("dt", {}, "In your flock"), h("dd", {}, String(owned))),
    );
  } else {
    body.push(h("p", {}, `Not discovered yet. This is a tier ${e.tier} element: it takes ${e.tier} combination step${e.tier === 1 ? "" : "s"} from the base elements.`));
    if (e.parents) {
      const [a, b] = e.parents;
      const knownParents = e.parents.every((p) => store.state.discovered.includes(p));
      body.push(
        h(
          "p",
          { class: "hint" },
          knownParents
            ? `Hint: try pairing ${withArticle(store.elements.get(a).name)} dragon with ${withArticle(store.elements.get(b).name)} dragon in the Gene Pool.`
            : "Hint: discover more elements first. Its parents are still a mystery.",
        ),
      );
    }
  }
  openSheet(known ? e.name : "???", body);
}

function withArticle(word: string): string {
  return `${/^[aeiou]/i.test(word) ? "an" : "a"} ${word}`;
}
