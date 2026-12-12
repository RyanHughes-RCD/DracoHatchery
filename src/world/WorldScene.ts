// The isometric forest base: ground, trees, buildings, decorations and wandering dragons.
import Phaser from "phaser";
import { isEggReady } from "../core/breeding";
import { BUILDINGS, buildingArt, buildFor, clearablePlots, DECORATIONS, decorationArt, levelOf, lotCleared, lotTile, maxLevel, occupiedTiles } from "../core/buildings";
import { dragonsAway } from "../core/expeditions";
import { BaseMap, GROUND_TILES, TILE_H, TILE_W, TREE_VARIANTS, tileToWorld, worldToTile } from "../core/map";
import type { Store } from "../game/store";
import { createDragonAnims, DragonActor, dragonAnimTextureKey, dragonTextureKey } from "./DragonActor";
import { CameraGestures } from "./gestures";

const DECOR = ["bush", "flowers", "rock", "mushroom"];

export interface WorldEvents {
  onSelect: (dragonId: number | null) => void;
  onBuilding: (id: string) => void;
  onDecoration: (id: number) => void;
  onPlot: (plot: string) => void;
}

/** Something tappable in the world, drawn at `depth`. */
interface Hit {
  depth: number;
  act: () => void;
}

export class WorldScene extends Phaser.Scene {
  private map!: BaseMap;
  private actors = new Map<number, DragonActor>();
  private marker!: Phaser.GameObjects.Image;
  private selectedId: number | null = null;
  private dpr = 1;
  private worldObjects: Phaser.GameObjects.GameObject[] = [];
  private builtKey = "";
  private buildingSprites = new Map<string, Phaser.GameObjects.Image>();
  private decorSprites = new Map<number, Phaser.GameObjects.Image>();
  private signs = new Map<string, Phaser.GameObjects.Image>();
  private eggs: Phaser.GameObjects.Image[] = [];
  private eggsKey = "";
  private objectsKey = "";
  private opaque = new Map<string, { top: number; left: number; right: number }>();
  /** While placing a decoration, taps go here instead (tile coordinates). */
  placing: ((x: number, y: number) => void) | null = null;

  constructor(private store: Store, private events_: WorldEvents) {
    super("world");
  }

  preload(): void {
    this.load.setPath(import.meta.env.BASE_URL);
    for (const g of GROUND_TILES) this.load.image(`tile:${g}`, `generated/tiles/${g}.png`);
    for (const t of TREE_VARIANTS) this.load.image(`tree:${t}`, `generated/trees/${t}.png`);
    for (const d of DECOR) this.load.image(`decor:${d}`, `art/decor/${d}.png`);
    for (const fx of ["shadow", "select", "heart", "egg", "plot_sign", "zzz"]) this.load.image(`fx:${fx}`, `art/fx/${fx}.png`);
    for (const b of BUILDINGS) for (let l = 1; l <= maxLevel(b); l++) this.load.image(`building:${b.id}_${l}`, buildingArt(b.id, l));
    this.load.image("building:lot", "art/buildings/lot.png");
    this.load.image("building:construction", "art/buildings/construction.png");
    for (const d of DECORATIONS) this.load.image(`deco:${d.id}`, decorationArt(d.id));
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
    const c = this.map.centre();
    const cw = tileToWorld(c.x, c.y);
    cam.centerOn(cw.x, cw.y);

    new CameraGestures(this, {
      minZoom,
      maxZoom,
      tapMaxMove: cfg.tapMaxMovePx * this.dpr,
      tapMaxMs: cfg.tapMaxMs,
      onTap: (x, y) => this.tap(x, y),
    });

    this.marker = this.add.image(0, 0, "fx:select").setOrigin(0.5, 1).setVisible(false).setDepth(1e6);
    this.syncDragons();
    this.store.subscribe(() => this.onStateChange());
    this.store.onTick(() => {
      if (this.awayKey() !== this.lastAwayKey) this.syncDragons();
      this.syncEggs();
    });
    this.store.onEvent((e) => {
      if (e.type === "fed" || e.type === "hatched") this.hearts(e.dragonId);
      if (e.type === "built" && e.build.kind === "building") this.sparkle(e.build.building);
    });
  }

  /** Rebuild ground and trees (after clearing a plot, a reset or an import changes the map). */
  private buildWorld(): void {
    for (const o of this.worldObjects) o.destroy();
    this.worldObjects = [];
    const s = this.store.state;
    this.builtKey = this.mapKey();
    this.map = new BaseMap(this.store.data, s.mapSeed, s.clearedPlots);
    const n = this.map.size;

    // Ground: draw every tile once into a single texture.
    const left = -n * (TILE_W / 2);
    const rt = this.add.renderTexture(left, 0, n * TILE_W, n * TILE_H).setOrigin(0, 0).setDepth(-1e6);
    rt.beginDraw();
    for (const t of this.map.tiles) {
      const p = tileToWorld(t.x + 0.5, t.y + 0.5);
      rt.batchDraw(`tile:${t.ground}`, p.x - left - TILE_W / 2, p.y - TILE_H / 2);
    }
    rt.endDraw();
    this.worldObjects.push(rt);

    // Building lots are kept clear of the little flowers and mushrooms.
    const lots = new Set<string>();
    for (const b of BUILDINGS) {
      const t = lotTile(b, this.store.data);
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) lots.add(`${t.x + dx},${t.y + dy}`);
    }
    for (const t of this.map.tiles) {
      if (!t.object || (t.cleared && lots.has(`${t.x},${t.y}`))) continue;
      const p = tileToWorld(t.x + 0.5, t.y + 0.5);
      const key = t.object.kind === "tree" ? `tree:${t.object.variant}` : `decor:${t.object.variant}`;
      // Small stable jitter so the forest doesn't look like a grid.
      const jx = ((t.x * 7 + t.y * 13) % 9) - 4, jy = ((t.x * 11 + t.y * 5) % 5) - 2;
      const img = this.add.image(Math.round(p.x + jx), Math.round(p.y + jy + 6), key).setOrigin(0.5, 1);
      img.setDepth(img.y);
      this.worldObjects.push(img);
    }

    for (const m of [this.buildingSprites, this.decorSprites, this.signs]) {
      for (const img of m.values()) img.destroy();
      m.clear();
    }
    this.objectsKey = "";
    this.eggsKey = "";
    this.syncObjects();

    const pad = 96;
    this.cameras.main.setBounds(left - pad, -pad, n * TILE_W + pad * 2, n * TILE_H + pad * 2);
  }

  private mapKey(): string {
    return `${this.store.state.mapSeed}|${this.store.state.clearedPlots.join(";")}`;
  }

  /** Buildings, decorations and signposts follow the state. */
  private syncObjects(): void {
    const s = this.store.state;
    const key = JSON.stringify([s.buildings, s.builds, s.decorations, s.clearedPlots]);
    if (key === this.objectsKey) return;
    this.objectsKey = key;
    this.map.setReserved(occupiedTiles(s, this.store.data));

    for (const b of BUILDINGS) {
      // Lots out in the forest appear once their plot is cleared.
      if (!lotCleared(s, b, this.store.data)) {
        this.buildingSprites.get(b.id)?.destroy();
        this.buildingSprites.delete(b.id);
        continue;
      }
      const level = levelOf(s, b.id);
      const tex = buildFor(s, b.id) ? "building:construction" : level === 0 ? "building:lot" : `building:${b.id}_${level}`;
      const t = lotTile(b, this.store.data);
      const bottom = tileToWorld(t.x + 2, t.y + 2);
      let img = this.buildingSprites.get(b.id);
      if (!img) {
        img = this.add.image(bottom.x, bottom.y + 1, tex).setOrigin(0.5, 1);
        // Sort by the footprint's middle, so dragons beside it are drawn in front.
        img.setDepth(tileToWorld(t.x + 1, t.y + 1).y + 8);
        this.buildingSprites.set(b.id, img);
      } else if (img.texture.key !== tex) img.setTexture(tex);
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
    }
    for (const [id, img] of this.decorSprites) if (!placed.has(id)) (img.destroy(), this.decorSprites.delete(id));

    const plots = new Set(clearablePlots(s, this.store.data));
    for (const [k, img] of this.signs) if (!plots.has(k)) (img.destroy(), this.signs.delete(k));
    for (const k of plots) {
      if (this.signs.has(k)) continue;
      const t = this.signTile(k);
      const p = tileToWorld(t.x + 0.5, t.y + 0.5);
      const img = this.add.image(p.x, p.y + 4, "fx:plot_sign").setOrigin(0.5, 1).setDepth(p.y + 20);
      this.signs.set(k, img);
    }
    this.syncEggs(true);
  }

  /** Where a plot's signpost stands: on its edge facing the clearing. */
  private signTile(plot: string): { x: number; y: number } {
    const [px, py] = plot.split(",").map(Number);
    const size = this.map.plotSize;
    const cleared = new Set(this.store.state.clearedPlots);
    const [dx, dy] = [[-1, 0], [0, -1], [1, 0], [0, 1]].find(([a, b]) => cleared.has(`${px + a},${py + b}`)) ?? [0, 0];
    const edge = (d: number) => (d < 0 ? 0 : d > 0 ? size - 1 : Math.floor(size / 2));
    return { x: px * size + edge(dx), y: py * size + edge(dy) };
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
    list.forEach((egg, i) => {
      const x = Math.round(hatchery.x + 30 + (i - (list.length - 1) / 2) * 14);
      const img = this.add.image(x, hatchery.y - 10, "fx:egg").setOrigin(0.5, 1).setDepth(hatchery.depth + 1);
      if (isEggReady(egg, now))
        this.tweens.add({ targets: img, angle: { from: -8, to: 8 }, duration: 160, yoyo: true, repeat: -1, repeatDelay: 700, delay: i * 250, ease: "Sine.easeInOut" });
      this.eggs.push(img);
    });
  }

  private onStateChange(): void {
    if (this.mapKey() !== this.builtKey) {
      this.buildWorld();
      for (const a of this.actors.values()) a.destroy();
      this.actors.clear();
    }
    this.syncObjects();
    this.syncDragons();
    this.syncEggs();
  }

  private lastAwayKey = "";
  private awayKey(): string {
    return [...dragonsAway(this.store.state, this.store.now())].sort().join(",");
  }

  /** Show every dragon that's home; dragons out on expeditions leave the clearing. */
  private syncDragons(): void {
    this.lastAwayKey = this.awayKey();
    const away = dragonsAway(this.store.state, this.store.now());
    const dragons = this.store.state.dragons.filter((d) => !away.has(d.id));
    const ids = new Set(dragons.map((d) => d.id));
    for (const [id, a] of this.actors) if (!ids.has(id)) (a.destroy(), this.actors.delete(id));
    const spots = this.map.roamableTiles();
    const hatch = lotTile(BUILDINGS.find((b) => b.id === "hatchery")!, this.store.data);
    for (const d of dragons) {
      const existing = this.actors.get(d.id);
      if (existing) {
        existing.dragon = d;
        continue;
      }
      // A dragon that just hatched starts in front of the Hatchery.
      const newborn = d.parentIds.length > 0 && this.store.now() - d.bornAt < 5000;
      const spot = newborn ? this.map.nearestFree(hatch.x + 3, hatch.y + 2) : Phaser.Utils.Array.GetRandom(spots);
      const sprite = this.store.data.sprites[d.element];
      this.actors.set(d.id, new DragonActor(this, d, sprite, this.map, this.store.data.balance.wander, spot, () => this.store.now()));
    }
    if (this.selectedId !== null && !this.actors.has(this.selectedId)) this.select(null);
  }

  /** Little hearts float up from a dragon that just ate or hatched. */
  private hearts(id: number): void {
    const a = this.actors.get(id);
    if (!a) return;
    this.floatUp(a.position.x, a.headY + 4, "fx:heart", 3);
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

  buildingScreenPoint(id: string): { x: number; y: number } | null {
    const img = this.buildingSprites.get(id);
    return img ? this.toScreen(img.x - 10, img.y - 70) : null;
  }

  signScreenPoint(plot?: string): { x: number; y: number; plot: string } | null {
    const entry = plot ? [plot, this.signs.get(plot)] : [...this.signs.entries()][0];
    const img = entry?.[1] as Phaser.GameObjects.Image | undefined;
    return img ? { ...this.toScreen(img.x, img.y - 14), plot: entry![0] as string } : null;
  }

  /** Screen position of the middle of a tile. */
  tileScreenPoint(x: number, y: number): { x: number; y: number } {
    const p = tileToWorld(x + 0.5, y + 0.5);
    return this.toScreen(p.x, p.y);
  }

  get baseMap(): BaseMap {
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

  private tap(wx: number, wy: number): void {
    if (this.placing) {
      const t = worldToTile(wx, wy);
      this.placing(Math.floor(t.x), Math.floor(t.y));
      return;
    }
    // Everything under the finger; the one drawn in front wins.
    const hits: Hit[] = [];
    for (const a of this.actors.values()) if (a.hitDistance(wx, wy) !== null) hits.push({ depth: a.sprite.depth, act: () => this.select(a.dragon.id) });
    for (const [id, img] of this.buildingSprites) if (this.opaqueBounds(img.texture.key).contains(img, wx, wy)) hits.push({ depth: img.depth, act: () => (this.select(null), this.events_.onBuilding(id)) });
    for (const [id, img] of this.decorSprites) if (this.opaqueBounds(img.texture.key).contains(img, wx, wy, 2)) hits.push({ depth: img.depth, act: () => (this.select(null), this.events_.onDecoration(id)) });
    for (const [plot, img] of this.signs) if (this.opaqueBounds(img.texture.key).contains(img, wx, wy, 8)) hits.push({ depth: img.depth, act: () => (this.select(null), this.events_.onPlot(plot)) });
    if (!hits.length) return this.select(null);
    hits.sort((a, b) => b.depth - a.depth)[0].act();
  }

  select(id: number | null): void {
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
    }
  }
}
