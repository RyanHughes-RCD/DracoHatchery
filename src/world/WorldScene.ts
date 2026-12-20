// The floating islands: island art, waterfalls, buildings, decorations and wandering dragons.
import Phaser from "phaser";
import { EGG_ART, eggArt, isEggReady } from "../core/breeding";
import { DATA } from "../core/data";
import { GoldError } from "../core/economy";
import { habitats, islandAt, lovesDecoration } from "../core/habitats";
import { BUILDINGS, buildingArt, buildingShadowArt, buildFor, decorationShadowArt, canPlaceBuilding, DECORATIONS, decorationArt, footprint, islandBuild, levelOf, maxLevel, occupiedTiles, spotOf, unlockableIslands } from "../core/buildings";
import { dragonsAway } from "../core/expeditions";
import { FALLS, ISLAND_ARTS, ISLANDS, IslandMap, islandDef, tileToWorld, worldToTile } from "../core/map";
import type { Store } from "../game/store";
import { createDragonAnims, DragonActor, dragonAnimTextureKey, dragonTextureKey } from "./DragonActor";
import { CameraGestures } from "./gestures";
import { toast } from "../ui/dom";
import { sfx } from "../game/sound";

export interface WorldEvents {
  onSelect: (dragonId: number | null) => void;
  onBuilding: (id: string) => void;
  /** Press and hold on a building: pick it up to move it. */
  onBuildingHold: (id: string) => void;
  onDecoration: (id: number) => void;
  onIsland: (id: string) => void;
}

/** How dark buildings' cast shadows are. */
const SHADOW_ALPHA = 0.3;

/** Something tappable in the world, drawn at `depth`. */
interface Hit {
  depth: number;
  act: () => void;
}

export class WorldScene extends Phaser.Scene {
  private map!: IslandMap;
  private actors = new Map<number, DragonActor>();
  private marker!: Phaser.GameObjects.Image;
  private selectedId: number | null = null;
  private dpr = 1;
  private worldObjects: Phaser.GameObjects.GameObject[] = [];
  private builtKey = "";
  private buildingSprites = new Map<string, Phaser.GameObjects.Image>();
  private buildingShadows = new Map<string, Phaser.GameObjects.Image>();
  /** Time-of-day light: a colour filter over the whole world, off in full daylight. */
  private lightFx: Phaser.FX.ColorMatrix | null = null;
  private light: [number, number, number] = [1, 1, 1];
  private decorShadows = new Map<number, Phaser.GameObjects.Image>();
  private decorSprites = new Map<number, Phaser.GameObjects.Image>();
  private signs = new Map<string, Phaser.GameObjects.Container>();
  private islandSprites = new Map<string, Phaser.GameObjects.Image>();
  private fallSprites = new Map<string, Phaser.GameObjects.Sprite>();
  private gridSprites = new Map<string, Phaser.GameObjects.Image>();
  private eggs: Phaser.GameObjects.Image[] = [];
  private eggsKey = "";
  private bubbleSprites = new Map<string, Phaser.GameObjects.Image>();
  private bubblesKey = "";
  private objectsKey = "";
  private opaque = new Map<string, { top: number; left: number; right: number }>();
  /** While placing a decoration, taps go here instead (tile coordinates). */
  placing: ((x: number, y: number) => void) | null = null;
  /** While placing a building, taps go here instead: the top corner of the 2x2 under the finger. */
  placingBuilding: ((x: number, y: number) => void) | null = null;
  private ghost: { id: string; x: number; y: number; img: Phaser.GameObjects.Image; tiles: Phaser.GameObjects.Graphics } | null = null;
  private ghostGrab: { dx: number; dy: number } | null = null;

  constructor(private store: Store, private events_: WorldEvents) {
    super("world");
  }

  preload(): void {
    // The loading screen in index.html shows how far along the art is.
    const bar = document.querySelector<HTMLElement>("#splash .bar span");
    this.load.on("progress", (p: number) => bar && (bar.style.width = `${Math.max(4, Math.round(p * 100))}%`));
    this.load.setPath(import.meta.env.BASE_URL);
    for (const a of [...ISLAND_ARTS, "cloud"]) this.load.image(`island:${a}`, `generated/islands/${a}.png`);
    for (const i of ISLANDS) this.load.image(`grid:${i.id}`, `generated/islands/grid_${i.id}.png`);
    for (const [art, f] of Object.entries(FALLS)) this.load.spritesheet(`falls:${art}`, `generated/islands/falls_${art}.png`, { frameWidth: f.w, frameHeight: f.h });
    for (const fx of ["shadow", "select", "heart", "egg", "plot_sign", "zzz"]) this.load.image(`fx:${fx}`, `art/fx/${fx}.png`);
    for (const ui of ["nest", "coin_bubble"]) this.load.image(`ui:${ui}`, `art/ui/${ui}.png`);
    for (const el of EGG_ART) this.load.image(`egg:${el}`, eggArt(el));
    for (const b of BUILDINGS) for (let l = 1; l <= maxLevel(b); l++) this.load.image(`building:${b.id}_${l}`, buildingArt(b.id, l));
    this.load.image("building:construction", buildingArt("construction"));
    for (const b of BUILDINGS)
      for (let l = 1; l <= maxLevel(b); l++) {
        const sh = buildingShadowArt(b.id, l);
        if (sh) this.load.image(`shadow:${b.id}_${l}`, sh);
      }
    const constructionShadow = buildingShadowArt("construction");
    if (constructionShadow) this.load.image("shadow:construction", constructionShadow);
    for (const d of DECORATIONS) this.load.image(`deco:${d.id}`, decorationArt(d.id));
    for (const d of DECORATIONS) {
      const sh = decorationShadowArt(d.id);
      if (sh) this.load.image(`shadow:deco:${d.id}`, sh);
    }
    for (const [id, s] of Object.entries(this.store.data.sprites)) {
      if (s.anim) this.load.spritesheet(dragonAnimTextureKey(id), s.anim.file, { frameWidth: s.anim.frame, frameHeight: s.anim.frame });
      else this.load.image(dragonTextureKey(id), s.file);
    }
  }

  create(): void {
    this.dpr = this.game.registry.get("dpr") ?? 1;
    createDragonAnims(this, this.store.data.sprites);
    this.buildWorld();

    const cfg = this.store.data.balance.camera;
    const minZoom = Math.max(1, Math.round(this.dpr * cfg.minZoom));
    const maxZoom = Math.max(minZoom, Math.round(this.dpr * cfg.maxZoom));
    const cam = this.cameras.main;
    cam.setRoundPixels(true);
    cam.setZoom(Phaser.Math.Clamp(Math.round(this.dpr * cfg.startZoom), minZoom, maxZoom));
    const home = islandDef("home");
    cam.centerOn(home.centre[0], home.centre[1]);
    this.clouds();
    this.lightFx = cam.postFX.addColorMatrix();
    this.applyLight();

    new CameraGestures(this, {
      minZoom,
      maxZoom,
      tapMaxMove: cfg.tapMaxMovePx * this.dpr,
      tapMaxMs: cfg.tapMaxMs,
      onTap: (x, y) => this.tap(x, y),
      onHold: (x, y) => this.hold(x, y),
      onDragStart: (x, y) => this.dragGhostStart(x, y),
      onDrag: (x, y) => this.dragGhost(x, y),
    });

    const splash = document.getElementById("splash");
    if (splash) {
      splash.classList.add("gone");
      window.setTimeout(() => splash.remove(), 500);
    }
    this.marker = this.add.image(0, 0, "fx:select").setOrigin(0.5, 1).setVisible(false).setDepth(1e6);
    this.syncDragons();
    this.store.subscribe(() => this.onStateChange());
    this.store.onTick(() => {
      if (this.awayKey() !== this.lastAwayKey) this.syncDragons();
      this.syncEggs();
      this.syncBubbles();
    });
    this.store.onEvent((e) => {
      if (e.type === "fed" || e.type === "hatched") this.hearts(e.dragonId);
      if (e.type === "built" && e.build.kind === "building") this.sparkle(e.build.building);
    });
  }

  /** Draw the islands once; unlocking an island only changes how it looks. */
  private buildWorld(): void {
    for (const o of this.worldObjects) o.destroy();
    this.worldObjects = [];
    this.islandSprites.clear();
    this.fallSprites.clear();
    this.gridSprites.clear();
    // Islands sit behind everything that stands on them; lower islands overlap the ones above.
    for (const i of ISLANDS) {
      const img = this.add.image(i.x, i.y, `island:${i.art}`).setOrigin(0, 0).setScale(2).setFlipX(i.flip).setDepth(-3e6 + i.y);
      const grid = this.add.image(i.x, i.y, `grid:${i.id}`).setOrigin(0, 0).setDepth(-2e6 + i.y);
      this.islandSprites.set(i.id, img);
      this.gridSprites.set(i.id, grid);
      this.worldObjects.push(img, grid);
      // Flowing water over the painted waterfall, mirrored with the island.
      const f = FALLS[i.art];
      if (f) {
        const key = `falls:${i.art}`;
        if (!this.anims.exists(key))
          this.anims.create({ key, frames: this.anims.generateFrameNumbers(key, { start: 0, end: f.frames - 1 }), frameRate: 1000 / f.frameMs, repeat: -1 });
        const fx = i.flip ? i.x + (f.artWidth - f.x - f.w) * 2 : i.x + f.x * 2;
        const falls = this.add.sprite(fx, i.y + f.y * 2, key).setOrigin(0, 0).setScale(2).setFlipX(i.flip).setDepth(img.depth + 0.5);
        falls.play(key);
        this.fallSprites.set(i.id, falls);
        this.worldObjects.push(falls);
      }
    }

    const left = Math.min(...ISLANDS.map((i) => i.x)), top = Math.min(...ISLANDS.map((i) => i.y));
    const right = Math.max(...ISLANDS.map((i) => i.x + i.w)), bottom = Math.max(...ISLANDS.map((i) => i.y + i.h));
    const pad = 160;
    this.cameras.main.setBounds(left - pad, top - pad, right - left + pad * 2, bottom - top + pad * 2);
    this.refreshMap();
  }

  /** The walkable map and the look of locked islands follow the unlocked islands. */
  private refreshMap(): void {
    this.builtKey = this.mapKey();
    this.map = new IslandMap(this.store.state.islands);
    for (const i of ISLANDS) {
      const open = this.store.state.islands.includes(i.id);
      // Locked islands fade into the sky.
      this.islandSprites.get(i.id)?.setAlpha(open ? 1 : 0.5);
      this.fallSprites.get(i.id)?.setAlpha(open ? 1 : 0.5);
      this.gridSprites.get(i.id)?.setVisible(open);
    }
    this.objectsKey = "";
    this.syncObjects();
  }

  /** Tints the whole world: [1, 1, 1] is daylight, lower and bluer for dusk and night. */
  setLight(light: [number, number, number]): void {
    this.light = light;
    this.applyLight();
  }

  private applyLight(): void {
    const fx = this.lightFx;
    if (!fx) return;
    const [r, g, b] = this.light;
    fx.active = Math.abs(r - 1) + Math.abs(g - 1) + Math.abs(b - 1) > 0.01;
    // Multiplies colour only: alpha (and with it the see-through sky) is left alone.
    fx.set([r, 0, 0, 0, 0, 0, g, 0, 0, 0, 0, 0, b, 0, 0, 0, 0, 0, 1, 0]);
  }

  /** Slow clouds drifting behind the islands. */
  private clouds(): void {
    const view = this.cameras.main.getBounds();
    const rnd = new Phaser.Math.RandomDataGenerator(["clouds"]);
    for (let n = 0; n < 18; n++) {
      const scale = rnd.pick([2, 3]);
      const c = this.add
        .image(rnd.between(view.x, view.right), rnd.between(view.y, view.bottom), "island:cloud")
        .setScale(scale)
        .setAlpha(rnd.realInRange(0.35, 0.7))
        .setFlipX(rnd.frac() < 0.5)
        .setDepth(-4e6);
      const speed = rnd.realInRange(4, 10); // px per second
      const run = () => {
        const dist = view.right + 200 - c.x;
        this.tweens.add({ targets: c, x: view.right + 200, duration: (dist / speed) * 1000, onComplete: () => ((c.x = view.x - 200), run()) });
      };
      run();
    }
  }

  private mapKey(): string {
    return this.store.state.islands.join(";");
  }

  /** Buildings, decorations and island signs follow the state. */
  private syncObjects(): void {
    const s = this.store.state;
    const key = JSON.stringify([s.buildings, s.buildingSpots, s.builds, s.decorations, s.islands]);
    if (key === this.objectsKey) return;
    this.objectsKey = key;
    this.map.setReserved(occupiedTiles(s, this.store.data));

    // Buildings stand where the player put them; ones not built yet aren't on the map.
    for (const b of BUILDINGS) {
      const spot = spotOf(s, b.id);
      const level = levelOf(s, b.id);
      const job = buildFor(s, b.id);
      if (!spot || (level === 0 && !job)) {
        this.buildingSprites.get(b.id)?.destroy();
        this.buildingSprites.delete(b.id);
        this.buildingShadows.get(b.id)?.destroy();
        this.buildingShadows.delete(b.id);
        continue;
      }
      const tex = job ? "building:construction" : `building:${b.id}_${level}`;
      const bottom = tileToWorld(spot[0] + 2, spot[1] + 2);
      let img = this.buildingSprites.get(b.id);
      if (!img) {
        img = this.add.image(0, 0, tex).setOrigin(0.5, 1);
        this.buildingSprites.set(b.id, img);
      } else if (img.texture.key !== tex) img.setTexture(tex);
      img.setPosition(bottom.x, bottom.y + 1);
      // Sort by the footprint's middle, so dragons beside it are drawn in front.
      img.setDepth(tileToWorld(spot[0] + 1, spot[1] + 1).y + 8);
      this.syncShadow(this.buildingShadows, b.id, img);
    }

    const placed = new Set<number>();
    for (const d of s.decorations) {
      if (!d.tile) continue;
      placed.add(d.id);
      const bottom = tileToWorld(d.tile[0] + 1, d.tile[1] + 1);
      let img = this.decorSprites.get(d.id);
      if (!img) {
        img = this.add.image(0, 0, `deco:${d.type}`).setOrigin(0.5, 1);
        this.decorSprites.set(d.id, img);
      }
      img.setPosition(bottom.x, bottom.y);
      img.setDepth(tileToWorld(d.tile[0] + 0.5, d.tile[1] + 0.5).y + 2);
      this.syncShadow(this.decorShadows, d.id, img);
    }
    for (const [id, img] of this.decorSprites) if (!placed.has(id)) (img.destroy(), this.decorSprites.delete(id));
    for (const [id, sh] of this.decorShadows) if (!placed.has(id)) (sh.destroy(), this.decorShadows.delete(id));

    // A sign on every locked island: its price, or that the builder is working on it.
    const unlockable = new Set(unlockableIslands(s));
    const signKey = (id: string) => (islandBuild(s, id) ? "busy" : unlockable.has(id) ? "open" : "far");
    for (const [id, c] of this.signs) if (s.islands.includes(id) || c.getData("key") !== signKey(id)) (c.destroy(), this.signs.delete(id));
    for (const isl of ISLANDS) {
      if (s.islands.includes(isl.id) || this.signs.has(isl.id)) continue;
      const k = signKey(isl.id);
      const label = k === "busy" ? "Unlocking…" : k === "open" ? `Unlock · ${(isl.cost.gold ?? 0).toLocaleString()} g${isl.cost.items ? " + items" : ""}` : "Locked";
      const text = this.add.text(0, 0, label, { fontFamily: "Nunito", fontStyle: "800", fontSize: "22px", color: "#ffe6a0", resolution: 3 }).setOrigin(0.5);
      const bg = this.add.graphics();
      const w = Math.ceil(text.width) + 32, ht = 44;
      bg.fillStyle(0x1e283c, k === "far" ? 0.6 : 0.88).fillRoundedRect(-w / 2, -ht / 2, w, ht, 12);
      if (k === "open") bg.lineStyle(2, 0xffe6a0, 0.9).strokeRoundedRect(-w / 2, -ht / 2, w, ht, 12);
      const c = this.add.container(isl.centre[0], isl.centre[1], [bg, text]).setDepth(5e5).setSize(w, ht).setData("key", k);
      this.signs.set(isl.id, c);
    }
    this.syncEggs(true);
    this.syncBubbles(true);
  }

  /** Eggs sit at the front of the Hatchery; ready ones wobble. */
  private syncEggs(force = false): void {
    const now = this.store.now();
    const hatchery = this.buildingSprites.get("hatchery");
    if (!hatchery) return;
    const key = this.store.state.eggs.map((e) => `${e.id}:${isEggReady(e, now)}`).join(",");
    if (key === this.eggsKey && !force) return;
    this.eggsKey = key;
    for (const e of this.eggs) (this.tweens.killTweensOf(e), e.destroy());
    this.eggs = [];
    const list = this.store.state.eggs;
    // Each egg sits in its own little nest just outside the Hatchery lot's front-left edge, in a row.
    list.forEach((egg, i) => {
      const x = Math.round(hatchery.x - 24 - 28 * i);
      const y = Math.round(hatchery.y + 10 - 14 * i);
      const depth = y;
      const nest = this.add.image(x, y, "ui:nest").setOrigin(0.5, 0.78).setScale(1.25).setDepth(depth);
      const tex = this.textures.exists(`egg:${egg.element}`) ? `egg:${egg.element}` : "fx:egg";
      const img = this.add.image(x, y - 2, tex).setOrigin(0.5, 1).setScale(0.6).setDepth(depth + 0.001);
      if (isEggReady(egg, now))
        this.tweens.add({ targets: img, angle: { from: -8, to: 8 }, duration: 160, yoyo: true, repeat: -1, repeatDelay: 700, delay: i * 250, ease: "Sine.easeInOut" });
      this.eggs.push(nest, img);
    });
  }

  /** Where an island's gold bubble floats: over the Dragon Nest at home, else above the island's middle. */
  private bubbleSpot(island: string): [number, number] {
    const nest = island === "home" ? this.buildingSprites.get("nest") : undefined;
    if (nest) return [nest.x, nest.y - nest.displayHeight - 6];
    const c = islandDef(island).centre;
    return [c[0], c[1] - 70];
  }

  /** A coin bubble bobs over every island with gold waiting; tap it to bank the gold. */
  private syncBubbles(force = false): void {
    const show = DATA.balance.gold.bubbleShowAt;
    const pending = this.store.bubbles();
    const ids = this.store.state.islands.filter((id) => (pending.get(id) ?? 0) >= show);
    const key = ids.join(",");
    if (key === this.bubblesKey && !force) return;
    this.bubblesKey = key;
    for (const b of this.bubbleSprites.values()) (this.tweens.killTweensOf(b), b.destroy());
    this.bubbleSprites.clear();
    ids.forEach((id, i) => {
      const [x, y] = this.bubbleSpot(id);
      const b = this.add.image(Math.round(x), Math.round(y), "ui:coin_bubble").setOrigin(0.5, 1).setScale(2).setDepth(5e5 + 1);
      this.tweens.add({ targets: b, y: b.y - 6, duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: i * 170 });
      this.bubbleSprites.set(id, b);
    });
  }

  private collectBubble(island: string): void {
    const b = this.bubbleSprites.get(island);
    let got = 0;
    try {
      got = this.store.collect(island);
    } catch (e) {
      if (e instanceof GoldError) return toast(e.message, "error", 3200);
      throw e;
    }
    if (!got || !b) return;
    sfx("coins");
    const t = this.add
      .text(b.x, b.y - b.displayHeight, `+${got}`, { fontFamily: "monospace", fontSize: `${Math.round(22 * this.dpr) / this.dpr}px`, fontStyle: "bold", color: "#ffe17a", stroke: "#4a2a00", strokeThickness: 5 })
      .setOrigin(0.5, 1)
      .setResolution(this.dpr * 2)
      .setDepth(5e5 + 2);
    this.tweens.add({ targets: t, y: t.y - 40, alpha: 0, duration: 1100, ease: "Cubic.easeOut", onComplete: () => t.destroy() });
    this.syncBubbles(true);
  }

  private onStateChange(): void {
    if (this.mapKey() !== this.builtKey) {
      this.refreshMap();
      for (const a of this.actors.values()) a.destroy();
      this.actors.clear();
    }
    this.syncObjects();
    this.syncDragons();
    this.syncEggs();
    this.syncBubbles();
  }

  private lastAwayKey = "";
  private awayKey(): string {
    return [...dragonsAway(this.store.state, this.store.now())].sort().join(",");
  }

  /** Show every dragon that's home; dragons out on expeditions leave the islands. */
  private syncDragons(): void {
    this.lastAwayKey = this.awayKey();
    const away = dragonsAway(this.store.state, this.store.now());
    const dragons = this.store.state.dragons.filter((d) => !away.has(d.id));
    const ids = new Set(dragons.map((d) => d.id));
    for (const [id, a] of this.actors) if (!ids.has(id)) (a.destroy(), this.actors.delete(id));
    const s = this.store.state;
    const homes = habitats(s);
    const spots = this.map.roamableTiles();
    const hs = spotOf(s, "hatchery") ?? islandDef("home").anchor;
    const hatch = { x: hs[0], y: hs[1] };
    for (const d of dragons) {
      const island = homes.get(d.id)?.island ?? "home";
      // Decorations it loves on its island, which it likes to wander over to.
      const goals = s.decorations.flatMap((x) =>
        x.tile && islandAt(x.tile[0], x.tile[1]) === island && lovesDecoration(d.element, x.type) ? [{ x: x.tile[0], y: x.tile[1] }] : [],
      );
      let actor = this.actors.get(d.id);
      // A dragon that found a better island moves there.
      if (actor && actor.island !== island) {
        actor.destroy();
        this.actors.delete(d.id);
        actor = undefined;
      }
      if (actor) {
        actor.dragon = d;
        actor.goals = goals;
        continue;
      }
      // A dragon that just hatched starts in front of the Hatchery (then heads off to its island).
      const newborn = d.parentIds.length > 0 && this.store.now() - d.bornAt < 5000 && island === "home";
      const mine = spots.filter((t) => t.island === island);
      const spot = newborn ? this.map.nearestFree(hatch.x + 3, hatch.y + 2) : Phaser.Utils.Array.GetRandom(mine.length ? mine : spots);
      const sprite = this.store.data.sprites[d.element];
      actor = new DragonActor(this, d, sprite, this.map, this.store.data.balance.wander, spot, () => this.store.now(), island);
      actor.goals = goals;
      this.actors.set(d.id, actor);
    }
    if (this.selectedId !== null && !this.actors.has(this.selectedId)) this.select(null);
  }

  /** Little hearts float up from a dragon that just ate or hatched. */
  private hearts(id: number): void {
    const a = this.actors.get(id);
    if (!a) return;
    this.floatUp(a.position.x, a.headY + 4, "fx:heart", 3);
  }

  /**
   * The shadow a building or decoration casts lies flat on the ground under everything standing on
   * the island. Its image shares the art's centre line and top edge, so their top centres line up.
   */
  private syncShadow<K>(shadows: Map<K, Phaser.GameObjects.Image>, id: K, img: Phaser.GameObjects.Image): void {
    const key = img.texture.key.replace(/^building:/, "shadow:").replace(/^deco:/, "shadow:deco:");
    let sh = shadows.get(id);
    if (!this.textures.exists(key)) {
      sh?.destroy();
      shadows.delete(id);
      return;
    }
    if (!sh) {
      sh = this.add.image(0, 0, key).setOrigin(0.5, 0).setTint(0x14203a).setAlpha(SHADOW_ALPHA);
      shadows.set(id, sh);
    } else if (sh.texture.key !== key) sh.setTexture(key);
    sh.setPosition(img.x, img.y - img.height).setDepth(-1e6 + img.y);
  }

  /** Hearts over a building that just finished. */
  private sparkle(buildingId: string): void {
    const img = this.buildingSprites.get(buildingId);
    if (!img) return;
    const top = img.y - this.opaqueBounds(img.texture.key).heightFromBottom(img);
    this.floatUp(img.x, top + 10, "fx:heart", 5);
  }

  private floatUp(x: number, y: number, key: string, count: number): void {
    for (let i = 0; i < count; i++) {
      const img = this.add.image(Math.round(x + (i - (count - 1) / 2) * 9), y, key).setDepth(1e6).setAlpha(0);
      this.tweens.add({ targets: img, y: img.y - 22, alpha: { from: 1, to: 0 }, delay: i * 110, duration: 900, ease: "Quad.easeOut", onComplete: () => img.destroy() });
    }
  }

  /** Pan so the dragon sits in the top part of the screen, above an open sheet. */
  focusDragon(id: number): void {
    const a = this.actors.get(id);
    if (a) this.focusWorld(a.position.x, a.position.y);
  }

  /** Pan to a building; returns a function that pans back to where the camera was. */
  focusBuilding(id: string): () => void {
    const img = this.buildingSprites.get(id);
    const cam = this.cameras.main;
    const before = { scrollX: cam.scrollX, scrollY: cam.scrollY };
    if (!img) return () => {};
    this.focusWorld(img.x, img.y - 20);
    return () => this.tweens.add({ targets: cam, ...before, duration: 260, ease: "Quad.easeOut" });
  }

  /** Glide back to the middle of the home island (the tutorial uses it so what it points at is on screen). */
  focusHome(): void {
    const c = islandDef("home").centre;
    const cam = this.cameras.main;
    this.tweens.add({ targets: cam, scrollX: c[0] - cam.width / 2, scrollY: c[1] - cam.height / 2, duration: 400, ease: "Quad.easeOut" });
  }

  private focusWorld(x: number, y: number): void {
    const cam = this.cameras.main;
    // Put the point about 21% of the way down, between the top bar and an open sheet.
    const target = { x, y: y + (cam.height / cam.zoom) * 0.29 };
    this.tweens.add({ targets: cam, scrollX: target.x - cam.width / 2, scrollY: target.y - cam.height / 2, duration: 260, ease: "Quad.easeOut" });
  }

  /** CSS-pixel screen position of a world point. */
  private toScreen(wx: number, wy: number): { x: number; y: number } {
    const cam = this.cameras.main;
    return { x: ((wx - cam.worldView.x) * cam.zoom) / this.dpr, y: ((wy - cam.worldView.y) * cam.zoom) / this.dpr };
  }

  /** Screen positions for tests and tutorials. */
  dragonScreenPoint(id: number): { x: number; y: number } | null {
    const a = this.actors.get(id);
    if (!a) return null;
    const b = a.sprite.getBounds();
    return this.toScreen(b.centerX, b.centerY);
  }

  /** Middle of an island's gold bubble, if it's showing. */
  bubbleScreenPoint(island: string): { x: number; y: number } | null {
    const b = this.bubbleSprites.get(island);
    return b ? this.toScreen(b.x, b.y - b.displayHeight / 2) : null;
  }

  /** The dragon nearest the middle of the screen. */
  nearestDragonScreenPoint(): { x: number; y: number } | null {
    let best: { x: number; y: number } | null = null, bestD = Infinity;
    const cx = window.innerWidth / 2, cy = window.innerHeight / 2;
    for (const id of this.actors.keys()) {
      const p = this.dragonScreenPoint(id);
      if (!p) continue;
      const d = (p.x - cx) ** 2 + (p.y - cy) ** 2;
      if (d < bestD) (best = p), (bestD = d);
    }
    return best;
  }

  buildingScreenPoint(id: string): { x: number; y: number } | null {
    const img = this.buildingSprites.get(id);
    return img ? this.toScreen(img.x - 10, img.y - 70) : null;
  }

  signScreenPoint(island?: string): { x: number; y: number; island: string } | null {
    const entry = island ? ([island, this.signs.get(island)] as const) : [...this.signs.entries()][0];
    const c = entry?.[1];
    return c ? { ...this.toScreen(c.x, c.y), island: entry![0] } : null;
  }

  /** Screen position of the middle of a tile. */
  tileScreenPoint(x: number, y: number): { x: number; y: number } {
    const p = tileToWorld(x + 0.5, y + 0.5);
    return this.toScreen(p.x, p.y);
  }

  /**
   * Preview a building at a spot while the player picks one: its tiles in green (fits) or red, and
   * the building see-through on top. The building's real sprite fades while it's being moved.
   */
  showGhost(id: string, x: number, y: number): boolean {
    const s = this.store.state;
    const ok = canPlaceBuilding(s, this.map, id, x, y);
    const level = levelOf(s, id);
    const tex = level === 0 ? "building:construction" : `building:${id}_${level}`;
    if (!this.ghost || this.ghost.id !== id) {
      this.clearGhost();
      this.ghost = { id, x, y, img: this.add.image(0, 0, tex).setOrigin(0.5, 1), tiles: this.add.graphics() };
      this.buildingSprites.get(id)?.setAlpha(0.35);
      this.buildingShadows.get(id)?.setAlpha(SHADOW_ALPHA * 0.35);
    }
    const g = this.ghost;
    g.x = x;
    g.y = y;
    g.img.setTexture(tex);
    const bottom = tileToWorld(x + 2, y + 2);
    g.img.setPosition(bottom.x, bottom.y + 1).setDepth(5e5 + 1).setAlpha(ok ? 0.75 : 0.5).setTint(ok ? 0xffffff : 0xff8080);
    g.tiles.clear().setDepth(5e5 + 2);
    const colour = ok ? 0x7ee07e : 0xff5a5a;
    const taken = occupiedTiles(s, undefined, id);
    for (const [tx, ty] of footprint(x, y)) {
      const t = this.map.tile(tx, ty);
      const fine = !!t && !t.object && !taken.has(`${tx},${ty}`);
      const c = fine ? colour : 0xff5a5a;
      const p = [tileToWorld(tx, ty), tileToWorld(tx + 1, ty), tileToWorld(tx + 1, ty + 1), tileToWorld(tx, ty + 1)];
      g.tiles.fillStyle(c, 0.3).fillPoints(p, true).lineStyle(1.5, c, 1).strokePoints(p, true);
    }
    return ok;
  }

  clearGhost(): void {
    if (!this.ghost) return;
    this.buildingSprites.get(this.ghost.id)?.setAlpha(1);
    this.buildingShadows.get(this.ghost.id)?.setAlpha(SHADOW_ALPHA);
    this.ghost.img.destroy();
    this.ghost.tiles.destroy();
    this.ghost = null;
  }

  /** A good first suggestion for a new building: the open 2x2 nearest the middle of the screen. */
  suggestSpot(id: string): [number, number] | null {
    const cam = this.cameras.main;
    const c = worldToTile(cam.midPoint.x, cam.midPoint.y);
    let best: [number, number] | null = null, bestD = Infinity;
    for (const t of this.map.tiles) {
      if (!canPlaceBuilding(this.store.state, this.map, id, t.x, t.y)) continue;
      const d = (t.x + 1 - c.x) ** 2 + (t.y + 1 - c.y) ** 2;
      if (d < bestD) (best = [t.x, t.y]), (bestD = d);
    }
    return best;
  }

  get baseMap(): IslandMap {
    return this.map;
  }

  /** The opaque part of a texture, measured once, so taps on empty corners fall through. */
  private opaqueBounds(key: string) {
    let o = this.opaque.get(key);
    if (!o) {
      const src = this.textures.get(key).getSourceImage() as HTMLImageElement;
      const w = src.width, h = src.height;
      let top = h, left = w, right = 0;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++)
          if (this.textures.getPixelAlpha(x, y, key) > 0) {
            top = Math.min(top, y);
            left = Math.min(left, x);
            right = Math.max(right, x);
          }
      o = { top, left, right };
      this.opaque.set(key, o);
    }
    const ob = o;
    return {
      ...ob,
      heightFromBottom: (img: Phaser.GameObjects.Image) => img.height - ob.top,
      contains: (img: Phaser.GameObjects.Image, wx: number, wy: number, m = 0) => {
        const x0 = img.x - img.width * img.originX, y0 = img.y - img.height * img.originY;
        return wx >= x0 + ob.left - m && wx <= x0 + ob.right + 1 + m && wy >= y0 + ob.top - m && wy <= img.y + m;
      },
    };
  }

  /** Press and hold on a building (when not already placing something) picks it up. */
  private hold(wx: number, wy: number): boolean {
    if (this.placing || this.placingBuilding) return false;
    const hits = [...this.buildingSprites].filter(([, img]) => this.opaqueBounds(img.texture.key).contains(img, wx, wy));
    if (!hits.length) return false;
    const [id] = hits.sort((a, b) => b[1].depth - a[1].depth)[0];
    sfx("chirp");
    this.select(null);
    this.events_.onBuildingHold(id);
    return true;
  }

  /** While placing a building, a drag that starts on its preview carries it around. */
  private dragGhostStart(wx: number, wy: number): boolean {
    this.ghostGrab = null;
    const g = this.ghost;
    if (!this.placingBuilding || !g) return false;
    const t = worldToTile(wx, wy);
    const onTiles = t.x >= g.x - 0.5 && t.x <= g.x + 2.5 && t.y >= g.y - 0.5 && t.y <= g.y + 2.5;
    if (!onTiles && !g.img.getBounds().contains(wx, wy)) return false;
    this.ghostGrab = { dx: g.x - t.x, dy: g.y - t.y };
    return true;
  }

  private dragGhost(wx: number, wy: number): void {
    const g = this.ghost, grab = this.ghostGrab;
    if (!this.placingBuilding || !g || !grab) return;
    const t = worldToTile(wx, wy);
    const x = Math.round(t.x + grab.dx), y = Math.round(t.y + grab.dy);
    if (x !== g.x || y !== g.y) this.placingBuilding(x, y);
  }

  private tap(wx: number, wy: number): void {
    if (this.placingBuilding) {
      // The footprint's middle is the grid corner nearest the finger.
      const t = worldToTile(wx, wy);
      this.placingBuilding(Math.round(t.x) - 1, Math.round(t.y) - 1);
      return;
    }
    if (this.placing) {
      const t = worldToTile(wx, wy);
      this.placing(Math.floor(t.x), Math.floor(t.y));
      return;
    }
    // Everything under the finger; the one drawn in front wins.
    const hits: Hit[] = [];
    for (const [id, b] of this.bubbleSprites) {
      const r = b.displayWidth / 2 + 10;
      if (Math.abs(wx - b.x) <= r && wy <= b.y + 10 && wy >= b.y - b.displayHeight - 10) hits.push({ depth: b.depth, act: () => this.collectBubble(id) });
    }
    for (const a of this.actors.values()) if (a.hitDistance(wx, wy) !== null) hits.push({ depth: a.sprite.depth, act: () => this.select(a.dragon.id) });
    for (const [id, img] of this.buildingSprites) if (this.opaqueBounds(img.texture.key).contains(img, wx, wy)) hits.push({ depth: img.depth, act: () => (this.select(null), this.events_.onBuilding(id)) });
    for (const [id, img] of this.decorSprites) if (this.opaqueBounds(img.texture.key).contains(img, wx, wy, 2)) hits.push({ depth: img.depth, act: () => (this.select(null), this.events_.onDecoration(id)) });
    for (const [id, c] of this.signs) if (Math.abs(wx - c.x) <= c.width / 2 + 8 && Math.abs(wy - c.y) <= c.height / 2 + 8) hits.push({ depth: c.depth, act: () => (this.select(null), this.events_.onIsland(id)) });
    // A tap anywhere on a locked island opens it too.
    if (!hits.length) {
      const t = worldToTile(wx, wy);
      const locked = ISLANDS.find((i) => !this.store.state.islands.includes(i.id) && i.tiles.some(([x, y]) => x === Math.floor(t.x) && y === Math.floor(t.y)));
      if (locked) return (this.select(null), this.events_.onIsland(locked.id));
    }
    if (!hits.length) return this.select(null);
    hits.sort((a, b) => b.depth - a.depth)[0].act();
  }

  select(id: number | null): void {
    if (id !== null && id !== this.selectedId) sfx("chirp");
    this.selectedId = id;
    this.marker.setVisible(id !== null);
    this.events_.onSelect(id);
  }

  update(time: number, deltaMs: number): void {
    const dt = Math.min(deltaMs, 100) / 1000;
    for (const a of this.actors.values()) a.update(dt);
    if (this.selectedId !== null) {
      const a = this.actors.get(this.selectedId);
      if (a) {
        const bob = Math.round(Math.sin(time / 180) * 1.5);
        this.marker.setPosition(Math.round(a.position.x), a.headY - 2 + bob);
      }
      else this.select(null); // the dragon left (sold)
    }
  }
}
