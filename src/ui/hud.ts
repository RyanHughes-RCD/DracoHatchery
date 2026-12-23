// The HTML layer over the game: top bar, selected-dragon card, menu, save backup and debug panel.
import { islandDef } from "../core/map";
import { exportText, importText } from "../core/save";
import type { Store } from "../game/store";
import { openBag } from "./bag";
import { openBook } from "./book";
import { confirmSheet, h, navigate, onLongPress, openSheet, toast } from "./dom";
import { openShop } from "./shop";
import { openDragonSheet } from "./dragonSheet";
import { openFlock } from "./flock";
import { openExpeditions } from "./expeditions";
import { openGenePool } from "./genePool";
import { openBuildMenu } from "./build";
import { openRefining, refinedText } from "./refine";
import { building } from "../core/buildings";
import { goldCap, goldPerHour } from "../core/economy";
import type { WorldScene } from "../world/WorldScene";
import { isEggReady } from "../core/breeding";
import { expeditionType, isComplete } from "../core/expeditions";
import { FOODS, ITEMS } from "../core/items";
import { sfx, sound } from "../game/sound";

declare const __BUILD_INFO__: string;

export class Hud {
  private goldEl = h("span", { class: "gold-amount" }, "0");
  private goldFill = h("span", { class: "fill" });
  private card: HTMLElement | null = null;
  private exploreBadge = h("span", { class: "badge-dot", hidden: true });
  private exploreBtn = h("button", { class: "fab fab-explore", onclick: () => openExpeditions(this.store) }, uiIcon("explore"), h("span", {}, "Explore"), this.exploreBadge);
  private knownDone = new Set<number>();
  private poolBadge = h("span", { class: "badge-dot", hidden: true });
  private poolBtn = h("button", { class: "fab pool", onclick: () => openGenePool(this.store) }, uiIcon("gene_pool"), h("span", {}, "Gene Pool"), this.poolBadge);
  private buildBadge = h("span", { class: "badge-dot", hidden: true });
  private buildBtn = h("button", { class: "fab build", onclick: () => openBuildMenu(this.store, this.world()) }, uiIcon("build"), h("span", {}, "Build"), this.buildBadge);
  private refineBadge = h("span", { class: "badge-dot", hidden: true });
  private refineBtn = h("button", { class: "fab refine", onclick: () => openRefining(this.store, this.world()) }, uiIcon("refine"), h("span", {}, "Refine"), this.refineBadge);
  private bottomBar = h("nav", { class: "bottom-bar" }, this.poolBtn, this.buildBtn, this.refineBtn, this.exploreBtn);
  private goldBtn!: HTMLButtonElement;
  private knownReadyEggs = new Set<number>();
  private selectedId: number | null = null;

  constructor(
    private store: Store,
    private deselect: () => void,
    private focusDragon: (id: number) => void,
    private world: () => WorldScene,
  ) {
    const ui = document.getElementById("ui")!;
    const goldBtn = h("button", { class: "pill gold-pill", "aria-label": "Gold" }, uiIcon("coin"), h("span", { class: "gold-stack" }, this.goldEl, h("span", { class: "gold-cap" }, this.goldFill)));
    this.goldBtn = goldBtn;
    const longPressed = onLongPress(goldBtn, 900, () => this.openDebug());
    goldBtn.addEventListener("click", () => {
      if (longPressed()) return;
      const s = this.store.state;
      const gold = Math.floor(this.store.goldNow()), cap = goldCap(s);
      const rate = Math.round(goldPerHour(s, this.store.data.balance));
      toast(
        gold >= cap
          ? `${gold} gold: your Storehouse is full! Spend some or upgrade it.`
          : `${gold} of ${cap} gold. Your islands make ${rate} an hour: tap their gold bubbles to collect it.`,
        "info",
        3600,
      );
    });

    const bar = h(
      "header",
      { class: "topbar" },
      goldBtn,
      h(
        "div",
        { class: "row tight" },
        h("button", { class: "pill icon-pill", "aria-label": "Flock", onclick: () => openFlock(this.store) }, uiIcon("nest"), h("span", {}, "Flock")),
        h("button", { class: "pill icon-pill", "aria-label": "Book", onclick: () => openBook(this.store) }, uiIcon("book"), h("span", {}, "Book")),
        h("button", { class: "pill icon-pill", "aria-label": "Bag", onclick: () => openBag(this.store) }, uiIcon("bag"), h("span", {}, "Bag")),
        h("button", { class: "pill icon-pill", "aria-label": "Menu", onclick: () => this.openMenu() }, uiIcon("menu"), h("span", {}, "Menu")),
      ),
    );
    ui.append(bar, this.bottomBar);
    store.subscribe(() => this.render());
    store.onTick(() => (this.renderExpeditions(), this.renderGold()));
    store.onEvent((e) => {
      if (e.type === "refined") return toast(refinedText(e.job), "info", 3000);
      if (e.type !== "built") return;
      const b = e.build;
      if (b.kind === "building") toast(b.toLevel === 1 ? `${building(b.building).name} is built!` : `${building(b.building).name} reached level ${b.toLevel}!`, "info", 3500);
      else toast(`${islandDef(b.island).name} is unlocked!`, "info", 3500);
    });
    // Expeditions that finished while the app was closed don't get a "they're back" toast twice.
    const now = store.now();
    for (const e of store.state.expeditions) if (isComplete(e, now)) this.knownDone.add(e.id);
    for (const e of store.state.eggs) if (isEggReady(e, now)) this.knownReadyEggs.add(e.id);
    this.render();
  }

  private renderExpeditions(): void {
    const now = this.store.now();
    const exps = this.store.state.expeditions;
    const done = exps.filter((e) => isComplete(e, now));
    for (const e of done) {
      if (this.knownDone.has(e.id)) continue;
      this.knownDone.add(e.id);
      sfx("back");
      toast(`Your ${expeditionType(e.type).name.toLowerCase()} party is back! Tap Explore to unpack.`, "info", 4000);
    }
    this.exploreBadge.hidden = exps.length === 0;
    this.exploreBadge.textContent = done.length ? "!" : String(exps.length);
    this.exploreBadge.classList.toggle("ready", done.length > 0);
    this.bottomBar.hidden = this.card !== null;
    this.renderEggs();
    const builds = this.store.state.builds;
    this.buildBadge.hidden = builds.length === 0;
    this.buildBadge.textContent = "…";
    const jobs = this.store.state.refining.length;
    this.refineBadge.hidden = jobs === 0;
    this.refineBadge.textContent = String(jobs);
  }

  private renderGold(): void {
    const gold = Math.floor(this.store.goldNow());
    const full = gold >= goldCap(this.store.state);
    if (this.goldEl.textContent !== String(gold)) this.goldEl.textContent = String(gold);
    this.goldFill.style.width = `${Math.min(100, (gold / goldCap(this.store.state)) * 100).toFixed(1)}%`;
    this.goldBtn.classList.toggle("full", full);
  }

  private renderEggs(): void {
    const now = this.store.now();
    const eggs = this.store.state.eggs;
    const ready = eggs.filter((e) => isEggReady(e, now));
    for (const e of ready) {
      if (this.knownReadyEggs.has(e.id)) continue;
      this.knownReadyEggs.add(e.id);
      toast("An egg is wobbling! Open the Gene Pool to hatch it.", "info", 4000);
    }
    this.poolBadge.hidden = eggs.length === 0;
    this.poolBadge.textContent = ready.length ? "!" : String(eggs.length);
    this.poolBadge.classList.toggle("ready", ready.length > 0);

  }



  private render(): void {
    this.renderGold();
    if (this.selectedId !== null) this.showDragon(this.selectedId);
    this.renderExpeditions();
  }

  showDragon(id: number | null): void {
    this.selectedId = id;
    const d = id === null ? undefined : this.store.state.dragons.find((x) => x.id === id);
    if (d) this.store.emitEvent({ type: "action", action: "dragonSelected" });
    if (!d) {
      this.card?.remove();
      this.card = null;
      this.renderExpeditions();
      return;
    }
    const el = this.store.elements.get(d.element);
    const sprite = this.store.data.sprites[d.element];
    const next = h(
      "section",
      { class: "card", "aria-label": `${d.name}, ${el.name} dragon`, "data-key": `${d.id}|${d.name}` },
      h("img", { class: "portrait", src: import.meta.env.BASE_URL + sprite.file, alt: "", width: 96, height: 96 }),
      h(
        "div",
        { class: "info" },
        h("h2", {}, d.name),
        h("div", { class: "sub" }, h("span", { class: "chip" }, el.name), " ", h("span", { class: "nowrap" }, `Generation ${d.generation}`)),
        h("button", { class: "btn small card-action", onclick: () => this.openDragon(d.id) }, "Stats & feeding"),
      ),
      h("button", { class: "icon-btn", "aria-label": "Close", onclick: () => this.deselect() }, "×"),
    );
    if (this.card && this.card.dataset.key === next.dataset.key) return;
    if (this.card) next.style.animation = "none";
    this.card?.replaceWith(next);
    if (!this.card) document.getElementById("ui")!.append(next);
    this.card = next;
    this.renderExpeditions();
  }

  private openDragon(id: number): void {
    this.focusDragon(id);
    openDragonSheet(this.store, id);
  }

  private openMenu(): void {
    const s = this.store.state;
    const sub = (open: () => void) => () => {
      closeMenu();
      open();
    };
    const menuItems: (HTMLElement | null)[] = [
      h(
        "div",
        {},
        h("h3", {}, "Your hatchery"),
        h("p", {}, `${s.dragons.length} dragons${s.storage.length ? ` (+${s.storage.length} in storage)` : ""}${s.eggs.length ? ` and ${s.eggs.length} egg${s.eggs.length > 1 ? "s" : ""}` : ""} · ${s.discovered.length} of ${this.store.elements.list.length} elements discovered`),
      ),
      h(
        "div",
        {},
        h("h3", {}, "Shop"),
        h("p", {}, "Buy generation-0 eggs of any element you've discovered."),
        h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn", onclick: () => navigate(closeMenu, () => this.openMenu(), () => openShop(this.store)) }, "Open the shop")),
      ),
      h("div", {}, h("h3", {}, "Sound"), h("div", { class: "row", style: "margin-top:8px" }, soundToggle("Sound effects", "sfx"), sound.hasMusic ? soundToggle("Music", "music") : null)),
      h(
        "div",
        {},
        h("h3", {}, "Back up your save"),
        h("p", {}, "Your game saves automatically on this phone. Copy a backup now and then and keep it somewhere safe, like Notes."),
        h("div", { class: "row", style: "margin-top:8px" }, h("button", { class: "btn", onclick: sub(() => this.openExport()) }, "Copy backup"), h("button", { class: "btn secondary", onclick: sub(() => this.openImport()) }, "Restore backup")),
      ),
      h("button", { class: "btn secondary", onclick: sub(() => this.store.update((st) => (st.tutorial = { step: 0, done: false }))) }, "Show the tutorial again"),
      debugEnabled() ? h("button", { class: "btn danger", onclick: sub(() => this.openDebug()) }, "Debug tools") : null,
      h("p", { class: "mono" }, `Build ${__BUILD_INFO__}`),
    ];
    const closeMenu = openSheet(
      "Menu",
      menuItems.filter((x): x is HTMLElement => x !== null),
    );
  }

  private openExport(): void {
    void this.store.saveNow();
    const text = exportText(this.store.state);
    const area = h("textarea", { readonly: true, "aria-label": "Save backup text" }) as HTMLTextAreaElement;
    area.value = text;
    openSheet("Backup", [
      h("p", {}, "This text is your whole save. Paste it into Restore backup to load it again."),
      area,
      h(
        "div",
        { class: "row" },
        h(
          "button",
          {
            class: "btn",
            onclick: async () => {
              try {
                await navigator.clipboard.writeText(text);
                toast("Backup copied");
              } catch {
                area.focus();
                area.select();
                toast("Select all the text and copy it");
              }
            },
          },
          "Copy",
        ),
      ),
    ]);
  }

  private openImport(): void {
    const area = h("textarea", { placeholder: "Paste your backup here", "aria-label": "Backup text to restore" }) as HTMLTextAreaElement;
    const close = openSheet("Restore backup", [
      h("p", {}, "Paste a backup. It replaces the game on this phone."),
      area,
      h(
        "div",
        { class: "row" },
        h(
          "button",
          {
            class: "btn",
            onclick: async () => {
              let state;
              try {
                state = importText(area.value);
              } catch (e) {
                toast((e as Error).message, "error", 4000);
                return;
              }
              if (!(await confirmSheet("Replace this game?", "Your current hatchery on this phone will be replaced by the backup.", "Replace", true))) return;
              close();
              this.deselect();
              this.store.replace(state);
              toast("Backup restored");
            },
          },
          "Restore",
        ),
      ),
    ]);
  }

  private openDebug(): void {
    const info = h("p", { class: "mono" });
    const refresh = () => {
      const off = this.store.clock.offset;
      info.textContent = `Clock offset: +${formatDuration(off)} · gold ${Math.floor(this.store.state.gold)}`;
    };
    refresh();
    const skip = (ms: number) => () => {
      this.store.skipTime(ms);
      refresh();
      toast(`Skipped ${formatDuration(ms)}`);
    };
    openSheet("Debug", [
      info,
      h("div", {}, h("h3", {}, "Skip time"), h("div", { class: "row" }, h("button", { class: "btn secondary", onclick: skip(5 * 60e3) }, "+5 min"), h("button", { class: "btn secondary", onclick: skip(60 * 60e3) }, "+1 hour"), h("button", { class: "btn secondary", onclick: skip(8 * 60 * 60e3) }, "+8 hours"))),
      h(
        "div",
        {},
        h("h3", {}, "Resources"),
        h(
          "div",
          { class: "row" },
          h(
            "button",
            {
              class: "btn secondary",
              onclick: () => {
                this.store.update((s) => (s.gold += 1000));
                refresh();
              },
            },
            "+1000 gold",
          ),
          h(
            "button",
            {
              class: "btn secondary",
              onclick: () => {
                this.store.update((s) => {
                  for (const f of FOODS) s.inventory[f.id] = (s.inventory[f.id] ?? 0) + 20;
                });
                toast("Added 20 of every food");
              },
            },
            "+20 each food",
          ),
          h(
            "button",
            {
              class: "btn secondary",
              onclick: () => {
                this.store.update((s) => {
                  for (const it of ITEMS) if (it.category !== "food") s.inventory[it.id] = (s.inventory[it.id] ?? 0) + 20;
                });
                toast("Added 20 of every material");
              },
            },
            "+20 each material",
          ),
        ),
      ),
      h(
        "div",
        {},
        h("h3", {}, "Save"),
        h(
          "div",
          { class: "row" },
          h(
            "button",
            {
              class: "btn danger",
              onclick: async () => {
                if (!(await confirmSheet("Reset save?", "This deletes your hatchery on this phone and starts a new game. Copy a backup first if you want to keep it.", "Delete and restart", true))) return;
                this.deselect();
                await this.store.reset();
                document.querySelector(".backdrop")?.remove();
                toast("New game started");
              },
            },
            "Reset save",
          ),
        ),
      ),
    ]);
  }
}

export function debugEnabled(): boolean {
  return new URLSearchParams(location.search).has("debug");
}

function formatDuration(ms: number): string {
  const m = Math.round(ms / 60000);
  if (m < 60) return `${m} min`;
  const hrs = Math.floor(m / 60), rest = m % 60;
  return rest ? `${hrs} h ${rest} min` : `${hrs} h`;
}

/** A 32 px pixel-art icon from public/art/ui/. */
function uiIcon(name: string): HTMLElement {
  return h("img", { class: "pixel ui-icon", src: `${import.meta.env.BASE_URL}art/ui/${name}.png`, alt: "", width: 32, height: 32 });
}

/** An on/off button for a sound setting (kept on this phone, not in the save). */
function soundToggle(label: string, key: "sfx" | "music"): HTMLElement {
  const btn = h("button", { class: "btn secondary toggle", "aria-pressed": String(sound.settings[key]) }, "");
  const render = () => {
    btn.textContent = `${label}: ${sound.settings[key] ? "On" : "Off"}`;
    btn.setAttribute("aria-pressed", String(sound.settings[key]));
  };
  btn.addEventListener("click", () => {
    sound.set({ [key]: !sound.settings[key] });
    render();
    if (key === "sfx" && sound.settings.sfx) sfx("chirp");
  });
  render();
  return btn;
}
