// Expedition screens: overview, planner, live log and the loot reveal.
import type { StatName } from "../core/data";
import {
  claimExpedition,
  dragonsAway,
  encountersSoFar,
  endAt,
  EXPEDITION_TYPES,
  ExpeditionError,
  expeditionType,
  firstEncounterChance,
  isComplete,
  partyPower,
  resolveEncounters,
  startExpedition,
  type Expedition,
} from "../core/expeditions";
import { item, itemIcon, RARITY_COLORS, type Rarity } from "../core/items";
import { randomSeed } from "../core/rng";
import type { Store } from "../game/store";
import { h, openSheet, toast } from "./dom";
import { statIcon } from "./dragonSheet";

const BASE = import.meta.env.BASE_URL;

export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
  const p = (n: number) => String(n).padStart(2, "0");
  return hh ? `${hh}:${p(mm)}:${p(ss)}` : `${mm}:${p(ss)}`;
}

export function clockTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function lengthName(store: Store, e: Expedition): string {
  return store.data.balance.expeditions.lengths.find((l) => l.id === e.lengthId)?.name ?? e.lengthId;
}

function minutes(store: Store, encounters: number): string {
  const m = encounters * store.data.balance.expeditions.encounterMinutes;
  return m >= 60 ? `${m / 60} h` : `${m} min`;
}

function portrait(store: Store, element: string, size = 40): HTMLImageElement {
  return h("img", { class: "pixel mini-portrait", src: BASE + store.data.sprites[element].file, alt: "", width: size, height: size });
}

type Draw = (content: HTMLElement, close: () => void, redraw: () => void) => void;

/**
 * A sheet that rebuilds only when `signature()` changes (or on redraw()), and otherwise just
 * refreshes countdowns and progress bars in place, so buttons never vanish under a finger.
 */
function liveSheet(store: Store, title: string, signature: () => string, render: Draw): () => void {
  const content = h("div", { class: "stack" });
  let stop = () => {};
  let last = "";
  const close = openSheet(title, [content], () => stop());
  const draw = () => {
    const scroller = content.closest(".body");
    const keep = scroller?.scrollTop ?? 0;
    last = signature();
    render(content, close, draw);
    if (scroller) scroller.scrollTop = keep;
    refreshTimers(content, store.now());
  };
  const unTick = store.onTick(() => (signature() !== last ? draw() : refreshTimers(content, store.now())));
  const unSub = store.subscribe(draw);
  stop = () => (unTick(), unSub());
  draw();
  return close;
}

/** <span data-until=ts> shows a countdown; <span class=fill data-from data-to> shows progress. */
function refreshTimers(root: HTMLElement, now: number): void {
  root.querySelectorAll<HTMLElement>("[data-until]").forEach((el) => (el.textContent = formatCountdown(Number(el.dataset.until) - now)));
  root.querySelectorAll<HTMLElement>("[data-from]").forEach((el) => {
    const from = Number(el.dataset.from), to = Number(el.dataset.to);
    el.style.width = `${Math.min(100, Math.max(0, ((now - from) / (to - from)) * 100)).toFixed(1)}%`;
  });
}

const until = (ts: number) => h("span", { "data-until": ts }, "");

// ---------------------------------------------------------------- overview

export function openExpeditions(store: Store): void {
  const sig = () => {
    const now = store.now();
    return store.state.expeditions.map((e) => `${e.id}:${encountersSoFar(e, now, store.data.balance).length}:${isComplete(e, now)}`).join(",");
  };
  liveSheet(store, "Expeditions", sig, (content, close) => {
    const now = store.now();
    const cfg = store.data.balance.expeditions;
    const active = store.state.expeditions.map((e) => {
      const t = expeditionType(e.type);
      const done = isComplete(e, now);
      const seen = encountersSoFar(e, now, store.data.balance).length;
      return h(
        "button",
        { class: `trip-row ${done ? "done" : ""}`, onclick: () => (close(), done ? openReveal(store, e.id) : openLog(store, e.id)) },
        h("img", { class: "pixel stat-icon", src: statIcon(t.stat), alt: "", width: 28, height: 28 }),
        h(
          "div",
          { class: "trip-info" },
          h("div", { class: "trip-title" }, `${t.name} · ${lengthName(store, e)}`),
          h("div", { class: "party" }, ...e.party.map((m) => portrait(store, m.element, 32))),
          h("span", { class: "bar" }, h("span", { class: "fill", "data-from": e.startAt, "data-to": endAt(e) })),
          h("div", { class: "trip-status" }, ...(done ? ["Back home! Tap to unpack"] : [`Encounter ${seen}/${e.encounterCount} · back in `, until(endAt(e))])),
        ),
      );
    });
    const full = store.state.expeditions.length >= cfg.maxActive;
    const types = EXPEDITION_TYPES.map((t) =>
      h(
        "button",
        { class: "type-row", disabled: full, onclick: () => (close(), openPlanner(store, t.id)) },
        h("img", { class: "pixel stat-icon", src: statIcon(t.stat), alt: "", width: 28, height: 28 }),
        h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, `${t.name} · ${t.place}`), h("div", { class: "trip-status" }, t.description)),
      ),
    );
    content.replaceChildren(
      ...(active.length ? [h("h3", {}, "Out exploring"), ...active] : []),
      h("h3", {}, "Send a new expedition"),
      full ? h("p", {}, `You can have ${cfg.maxActive} expeditions out at once. Unpack one to send another.`) : h("p", {}, "Pick where to go. Dragons with a high matching stat do best."),
      ...types,
    );
  });
}

// ---------------------------------------------------------------- planner

function openPlanner(store: Store, typeId: string): void {
  const t = expeditionType(typeId);
  const cfg = store.data.balance.expeditions;
  let lengthId = cfg.lengths[0].id;
  const chosen = new Set<number>();

  const sig = () => [...dragonsAway(store.state, store.now())].join(",");
  liveSheet(store, `${t.name} expedition`, sig, (content, close, redraw) => {
    const now = store.now();
    const away = dragonsAway(store.state, now);
    const stat = t.stat as StatName;
    const dragons = [...store.state.dragons].sort((a, b) => b.stats[stat] - a.stats[stat]);
    for (const id of [...chosen]) if (away.has(id) || !store.state.dragons.some((d) => d.id === id)) chosen.delete(id);

    const lengths = h(
      "div",
      { class: "segmented", role: "radiogroup", "aria-label": "Length" },
      ...cfg.lengths.map((l) =>
        h(
          "button",
          { class: l.id === lengthId ? "on" : "", role: "radio", "aria-checked": l.id === lengthId ? "true" : "false", onclick: () => ((lengthId = l.id), redraw()) },
          h("span", {}, l.name),
          h("small", {}, minutes(store, l.encounters)),
        ),
      ),
    );

    const rows = dragons.map((d) => {
      const isAway = away.has(d.id);
      const on = chosen.has(d.id);
      return h(
        "button",
        {
          class: `pick-row ${on ? "on" : ""}`,
          disabled: isAway,
          "aria-pressed": on ? "true" : "false",
          onclick: () => {
            if (on) chosen.delete(d.id);
            else if (chosen.size >= cfg.maxParty) return toast(`At most ${cfg.maxParty} dragons per expedition.`);
            else chosen.add(d.id);
            redraw();
          },
        },
        portrait(store, d.element, 44),
        h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, d.name), h("div", { class: "trip-status" }, isAway ? "Out on an expedition" : store.elements.get(d.element).name)),
        h("span", { class: "pick-stat" }, h("img", { class: "pixel", src: statIcon(stat), alt: "", width: 20, height: 20 }), String(d.stats[stat])),
        h("span", { class: "check", "aria-hidden": "true" }, on ? "✓" : ""),
      );
    });

    const party = store.state.dragons.filter((d) => chosen.has(d.id));
    const power = partyPower(
      party.map((d) => d.stats[stat]),
      store.data.balance,
    );
    const chance = firstEncounterChance(power, store.data.balance);
    const odds = !party.length ? "" : chance >= 0.7 ? "Great odds" : chance >= 0.5 ? "Good odds" : "Risky";
    const length = cfg.lengths.find((l) => l.id === lengthId)!;
    const back = now + length.encounters * cfg.encounterMinutes * 60_000;

    content.replaceChildren(
      h("p", {}, `${t.description} Uses each dragon's ${t.stat} stat.`),
      h("h3", {}, "How long?"),
      lengths,
      h("p", { class: "hint" }, `${length.encounters} encounters, one every ${cfg.encounterMinutes} minutes.`),
      h("h3", {}, `Who's going? (up to ${cfg.maxParty})`),
      h("div", { class: "stack tight" }, ...rows),
      h(
        "div",
        { class: "planner-foot" },
        party.length ? h("div", { class: "odds" }, h("strong", {}, odds), ` · party power ${Math.round(power)}`) : h("div", { class: "odds" }, "Pick at least one dragon."),
        h(
          "button",
          {
            class: "btn",
            disabled: !party.length,
            onclick: () => {
              let exp: Expedition | undefined;
              try {
                store.update((s) => (exp = startExpedition(s, typeId, lengthId, [...chosen], store.now(), randomSeed(), store.data.balance)));
              } catch (e) {
                if (e instanceof ExpeditionError) return toast(e.message, "error");
                throw e;
              }
              close();
              toast("Off they go!");
              openLog(store, exp!.id);
            },
          },
          party.length ? `Send · back at ${clockTime(back)}` : "Send",
        ),
      ),
    );
  });
}

// ---------------------------------------------------------------- live log

const OUTCOME_LABEL = { great: "Great!", good: "Good", poor: "Oops" } as const;

export function openLog(store: Store, expId: number): void {
  const sig = () => {
    const e = store.state.expeditions.find((x) => x.id === expId);
    return e ? `${encountersSoFar(e, store.now(), store.data.balance).length}:${isComplete(e, store.now())}` : "gone";
  };
  liveSheet(store, "Expedition log", sig, (content, close) => {
    const e = store.state.expeditions.find((x) => x.id === expId);
    if (!e) return close();
    const now = store.now();
    const t = expeditionType(e.type);
    const seen = encountersSoFar(e, now, store.data.balance);
    const done = isComplete(e, now);
    const next = resolveEncounters(e, store.data.balance)[seen.length];

    const head = h(
      "div",
      { class: "log-head" },
      h("img", { class: "pixel stat-icon", src: statIcon(t.stat), alt: "", width: 28, height: 28 }),
      h("div", { class: "trip-info" }, h("div", { class: "trip-title" }, `${t.name} in ${t.place}`), h("div", { class: "party" }, ...e.party.map((m) => portrait(store, m.element, 32)), h("span", { class: "trip-status" }, e.party.map((m) => m.name).join(", ")))),
    );
    const status = done
      ? h("button", { class: "btn big", onclick: () => (close(), openReveal(store, e.id)) }, "They're back! Unpack the haul")
      : h("div", { class: "next-up" }, "Next encounter in ", until(next.at), ` · back at ${clockTime(endAt(e))}`);

    const entries = [...seen].reverse().map((enc) =>
      h(
        "div",
        { class: `log-entry ${enc.outcome}` },
        h("div", { class: "log-meta" }, h("span", {}, clockTime(enc.at)), h("span", { class: `badge ${enc.outcome}` }, OUTCOME_LABEL[enc.outcome])),
        h("p", { class: "log-text" }, enc.text),
        h("p", { class: "log-outcome" }, enc.outcomeText),
      ),
    );

    content.replaceChildren(
      head,
      status,
      h("p", { class: "hint" }, `Encounter ${seen.length} of ${e.encounterCount}. What they found stays a surprise until they're home.`),
      ...(entries.length ? entries : [h("p", { class: "log-empty" }, "The party has just set off down the trail...")]),
    );
  });
}

// ---------------------------------------------------------------- reveal

export function openReveal(store: Store, expId: number): void {
  const e = store.state.expeditions.find((x) => x.id === expId);
  if (!e || !isComplete(e, store.now())) return;
  const t = expeditionType(e.type);
  const encounters = resolveEncounters(e, store.data.balance);
  const counts = { great: 0, good: 0, poor: 0 };
  for (const enc of encounters) counts[enc.outcome]++;
  const loot = Object.entries(encounters.reduce<Record<string, number>>((acc, enc) => {
    for (const [id, n] of Object.entries(enc.loot)) acc[id] = (acc[id] ?? 0) + n;
    return acc;
  }, {}));
  const order: Rarity[] = ["epic", "rare", "uncommon", "common"];
  loot.sort((a, b) => order.indexOf(item(a[0]).rarity) - order.indexOf(item(b[0]).rarity) || b[1] - a[1]);

  const cells = loot.map(([id, n], i) => {
    const it = item(id);
    return h(
      "div",
      { class: `loot-cell ${it.rarity}`, style: `--rarity:${RARITY_COLORS[it.rarity]}; animation-delay:${300 + i * 140}ms` },
      h("img", { class: "pixel", src: BASE + itemIcon(id), alt: "", width: 48, height: 48 }),
      h("div", { class: "loot-name" }, it.name),
      h("div", { class: "loot-qty" }, `×${n}`),
      it.rarity === "rare" || it.rarity === "epic" ? h("div", { class: "loot-rarity" }, it.rarity) : null,
    );
  });

  const overlay = h(
    "div",
    { class: "reveal", role: "dialog", "aria-label": `${t.name} haul` },
    h(
      "div",
      { class: "reveal-inner" },
      h("h2", {}, `${t.name} haul!`),
      h("div", { class: "party center" }, ...e.party.map((m) => portrait(store, m.element, 56))),
      h("p", { class: "reveal-sum" }, `${counts.great} great · ${counts.good} good · ${counts.poor} oops`),
      h("div", { class: "loot-grid" }, ...cells),
      h(
        "button",
        {
          class: "btn big",
          onclick: () => {
            try {
              store.update((s) => claimExpedition(s, expId, store.now(), store.data.balance));
            } catch (err) {
              if (err instanceof ExpeditionError) toast(err.message, "error");
              else throw err;
            }
            overlay.remove();
            toast("Added to your bag");
          },
        },
        "Collect all",
      ),
    ),
  );
  document.getElementById("ui")!.append(overlay);
}
