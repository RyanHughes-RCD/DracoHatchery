// The Gene Pool: pair two dragons, see what their egg could be, and look after the nest.
import { effects } from "../core/buildings";
import {
  breed,
  breedCost,
  breedBlocker,
  breedingOutcomes,
  BreedingError,
  eggArt,
  hatchEgg,
  hatcheryBlocker,
  hatchMs,
  isEggReady,
  type Egg,
} from "../core/breeding";
import { dragonsAway } from "../core/expeditions";
import { randomSeed } from "../core/rng";
import type { Store } from "../game/store";
import { h, navigate, toast } from "./dom";
import { openShop } from "./shop";
import { portrait } from "./expeditions";
import { clockTime, liveSheet, until } from "./live";
import { sfx } from "../game/sound";

const BASE = import.meta.env.BASE_URL;

function durationText(ms: number): string {
  const m = Math.round(ms / 60_000);
  if (m < 60) return `${m} min`;
  const hh = Math.floor(m / 60), mm = m % 60;
  return mm ? `${hh} h ${mm} min` : `${hh} h`;
}

/** Element name, or ??? if it hasn't been discovered yet. */
function elementLabel(store: Store, id: string): string {
  return store.state.discovered.includes(id) ? store.elements.get(id).name : "???";
}

/** "Steam egg (Fire × Water)": eggs show what they'll hatch into, like their shell does. */
function eggTitle(store: Store, egg: Egg): string {
  const [a, b] = egg.parentElements.map((e) => store.elements.get(e).name);
  const el = store.elements.get(egg.element).name;
  return a === b ? `${el} egg` : `${el} egg (${a} × ${b})`;
}

export function openGenePool(store: Store): void {
  const pair: [number | null, number | null] = [null, null];
  let picking: 0 | 1 | null = 0;

  const sig = () => {
    const now = store.now();
    const away = [...dragonsAway(store.state, now)].join(",");
    const resting = store.state.dragons.filter((d) => d.restUntil > now).map((d) => d.id).join(",");
    const eggs = store.state.eggs.map((e) => `${e.id}:${isEggReady(e, now)}`).join(",");
    return `${away}|${resting}|${eggs}|${store.state.dragons.length}`;
  };

  liveSheet(store, "Gene Pool", sig, (content, _close, redraw) => {
    const now = store.now();
    const s = store.state;
    const b = store.data.balance;
    const dragon = (id: number | null) => (id === null ? undefined : s.dragons.find((d) => d.id === id));
    // Forget parents that have left (hatched elsewhere, imported save...).
    for (const i of [0, 1] as const) if (pair[i] !== null && !dragon(pair[i])) pair[i] = null;

    const slot = (i: 0 | 1) => {
      const d = dragon(pair[i]);
      return h(
        "button",
        { class: `parent-slot ${picking === i ? "on" : ""}`, "aria-pressed": picking === i ? "true" : "false", onclick: () => ((picking = picking === i ? null : i), redraw()) },
        d ? portrait(store, d.element, 56) : h("span", { class: "slot-empty", "aria-hidden": "true" }, "?"),
        h("span", { class: "slot-name" }, d ? d.name : `Parent ${i + 1}`),
        h("span", { class: "slot-sub" }, d ? store.elements.get(d.element).name : "Tap to choose"),
      );
    };

    const picker =
      picking === null
        ? null
        : h(
            "div",
            { class: "stack tight" },
            h("p", { class: "hint" }, `Choose parent ${picking + 1}:`),
            ...s.dragons.map((d) => {
              const why = breedBlocker(s, d, now);
              const other = pair[picking === 0 ? 1 : 0] === d.id;
              const on = pair[picking!] === d.id;
              return h(
                "button",
                {
                  class: `pick-row ${on ? "on" : ""}`,
                  disabled: !!why || other,
                  onclick: () => {
                    pair[picking!] = d.id;
                    const otherSlot = picking === 0 ? 1 : 0;
                    picking = pair[otherSlot] === null ? otherSlot : null;
                    redraw();
                  },
                },
                portrait(store, d.element, 40),
                h(
                  "div",
                  { class: "trip-info" },
                  h("div", { class: "trip-title" }, d.name),
                  h(
                    "div",
                    { class: "trip-status" },
                    other ? "Already picked" : why === "Resting" ? h("span", {}, "Resting · ", until(d.restUntil)) : why ?? `${store.elements.get(d.element).name} · gen ${d.generation}`,
                  ),
                ),
                h("span", { class: "check", "aria-hidden": "true" }, on ? "✓" : ""),
              );
            }),
          );

    const a = dragon(pair[0]), c = dragon(pair[1]);
    let preview: HTMLElement | null = null;
    let foot: HTMLElement;
    const full = hatcheryBlocker(s);
    const eff = effects(s);
    if (a && c) {
      const outcomes = breedingOutcomes(store.elements, a.element, c.element, b);
      const repeatMs = hatchMs(false, b, eff.hatchSpeed), newMs = hatchMs(true, b, eff.hatchSpeed);
      const mayBeNew = outcomes.some((o) => !s.discovered.includes(o.element));
      const cost = breedCost(store.elements, outcomes, b);
      preview = h(
        "div",
        { class: "stack tight" },
        h("h3", {}, "The egg could be"),
        h(
          "div",
          { class: "outcomes" },
          ...outcomes.map((o) => {
            const known = s.discovered.includes(o.element);
            return h(
              "div",
              { class: `outcome ${known ? "" : "unknown"}` },
              h("img", { class: "pixel", src: BASE + store.data.sprites[o.element].file, alt: "", width: 64, height: 64 }),
              h("div", { class: "outcome-name" }, elementLabel(store, o.element)),
              h("div", { class: "outcome-chance" }, `${Math.round(o.chance * 100)}%`),
            );
          }),
        ),
        outcomes.length === 2 ? h("p", { class: "hint" }, "These two elements don't combine into anything new. Try other pairs!") : null,
      );
      foot = h(
        "div",
        { class: "planner-foot" },
        h("div", { class: "odds" }, full ?? `Hatches in ${durationText(repeatMs)}${mayBeNew ? ` (${durationText(newMs)} if it's a new kind)` : ""} · parents rest ${eff.restMinutes} min`),
        h(
          "button",
          {
            class: "btn big",
            disabled: !!full,
            onclick: () => {
              try {
                store.update((st) => breed(st, a.id, c.id, store.now(), randomSeed(), store.elements, b));
              } catch (e) {
                if (e instanceof BreedingError) return toast(e.message, "error");
                throw e;
              }
              sfx("pop");
              store.emitEvent({ type: "action", action: "bred" });
              pair[0] = pair[1] = null;
              picking = null;
              redraw();
              content.closest(".body")?.scrollTo({ top: 0, behavior: "smooth" });
              const laid = store.state.eggs[store.state.eggs.length - 1];
              toast(`An egg! It hatches at ${clockTime(laid.hatchAt)}.`);
            },
          },
          `Lay an egg · ${cost} gold`,
        ),
      );
    } else {
      foot = h("p", { class: "hint" }, full ?? "Pick two dragons to see what their egg could be.");
    }

    content.replaceChildren(
      nestSection(store, now, _close),
      h("h3", { class: "section-title" }, "Breed"),
      h("div", { class: "pair" }, slot(0), h("span", { class: "pair-plus", "aria-hidden": "true" }, "+"), slot(1)),
      ...(picker ? [picker] : []),
      ...(preview ? [preview] : []),
      foot,
    );
  });
}

function nestSection(store: Store, now: number, close: () => void): HTMLElement {
  const eggs = store.state.eggs;
  const rows = eggs.map((egg) => {
    const ready = isEggReady(egg, now);
    return h(
      "div",
      { class: `trip-row egg-row ${ready ? "done" : ""}` },
      h("img", { class: `pixel egg-icon ${ready ? "wobble" : ""}`, src: BASE + eggArt(egg.element), alt: "" }),
      h(
        "div",
        { class: "trip-info" },
        h("div", { class: "trip-title" }, eggTitle(store, egg)),
        ready
          ? h("div", { class: "trip-status" }, "It's wobbling! Ready to hatch.")
          : h(
              "div",
              { class: "trip-status" },
              h("span", { class: "bar", "aria-hidden": "true" }, h("span", { class: "fill", "data-from": egg.laidAt, "data-to": egg.hatchAt })),
              h("span", {}, "Hatches in ", until(egg.hatchAt)),
            ),
      ),
      ready ? h("button", { class: "btn small", onclick: () => openHatch(store, egg.id) }, "Hatch") : null,
    );
  });
  return h(
    "div",
    { class: "stack tight" },
    h("h3", { class: "section-title" }, `Hatchery · ${eggs.length} of ${effects(store.state).maxEggs} eggs`),
    ...(rows.length ? rows : [h("p", { class: "hint" }, "No eggs yet. Pair two dragons below to lay one.")]),
    h("button", { class: "btn secondary", onclick: () => navigate(close, () => openGenePool(store), () => openShop(store)) }, "Buy eggs in the shop"),
  );
}

/** Full-screen hatching: tap the egg, it cracks, meet the baby and name it. */
export function openHatch(store: Store, eggId: number): void {
  if (document.querySelector(".reveal")) return;
  const egg = store.state.eggs.find((e) => e.id === eggId);
  if (!egg || !isEggReady(egg, store.now())) return;
  const isNew = !store.state.discovered.includes(egg.element);
  const el = store.elements.get(egg.element);

  const inner = h("div", { class: "reveal-inner hatch" });
  const overlay = h("div", { class: "reveal", role: "dialog", "aria-label": "Hatching" }, inner);

  const eggBtn = h(
    "button",
    { class: "hatch-egg", "aria-label": "Tap the egg to hatch it", onclick: () => crack() },
    h("img", { class: "pixel wobble hatch-egg-img", src: BASE + eggArt(egg.element), alt: "" }),
  );
  inner.append(h("h2", {}, "Something's moving…"), eggBtn, h("p", { class: "reveal-sum" }, "Tap the egg!"));

  let cracked = false;
  const crack = () => {
    if (cracked) return;
    cracked = true;
    eggBtn.classList.add("cracking");
    window.setTimeout(showBaby, 650);
  };

  const showBaby = () => {
    const input = h("input", { type: "text", value: egg.name, maxlength: store.data.balance.stats.nameMaxLength, "aria-label": "Name your dragon", autocomplete: "off", enterkeyhint: "done" }) as HTMLInputElement;
    const welcome = () => {
      let result;
      try {
        store.update((s) => (result = hatchEgg(s, eggId, input.value, store.now(), store.data.balance)));
      } catch (e) {
        if (e instanceof BreedingError) {
          overlay.remove();
          return toast(e.message, "error");
        }
        throw e;
      }
      overlay.remove();
      const { dragon } = result!;
      store.emitEvent({ type: "hatched", dragonId: dragon.id });
      if (isNew) sfx("discover");
      toast(`Welcome to the hatchery, ${dragon.name}!`);
    };
    input.addEventListener("keydown", (e) => e.key === "Enter" && (input.blur(), welcome()));
    inner.replaceChildren(
      ...(isNew ? [h("div", { class: "new-banner" }, "New element discovered!")] : []),
      h("h2", {}, `${/^[aeiou]/i.test(el.name) ? "An" : "A"} ${el.name} dragon!`),
      h("div", { class: `baby ${isNew ? "new" : ""}` }, h("img", { class: "pixel", src: BASE + store.data.sprites[egg.element].file, alt: "", width: 128, height: 128 })),
      h("p", { class: "reveal-sum" }, `Generation ${egg.generation}${isNew ? ` · added to your book (${store.state.discovered.length + 1} of ${store.elements.list.length})` : ""}`),
      h("label", { class: "name-label" }, "Name", input),
      h("button", { class: "btn big", onclick: welcome }, "Welcome home"),
    );
  };

  document.getElementById("ui")!.append(overlay);
}
