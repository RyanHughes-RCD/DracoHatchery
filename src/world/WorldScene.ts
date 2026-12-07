// The isometric forest base: ground, trees, decorations and wandering dragons.
import Phaser from "phaser";
import { dragonsAway } from "../core/expeditions";
import { BaseMap, TILE_H, TILE_W, TREE_VARIANTS, tileToWorld } from "../core/map";
import type { Store } from "../game/store";
import { DragonActor, dragonTextureKey } from "./DragonActor";
import { CameraGestures } from "./gestures";

const GROUND = ["clearing_a", "clearing_b", "forest_a", "forest_b"];
const DECOR = ["bush", "flowers", "rock", "mushroom"];

export interface WorldEvents {
  onSelect: (dragonId: number | null) => void;
}

export class WorldScene extends Phaser.Scene {
  private map!: BaseMap;
  private actors = new Map<number, DragonActor>();
  private marker!: Phaser.GameObjects.Image;
  private selectedId: number | null = null;
  private dpr = 1;
  private worldObjects: Phaser.GameObjects.GameObject[] = [];
  private builtKey = "";

  constructor(private store: Store, private events_: WorldEvents) {
    super("world");
  }

  preload(): void {
    this.load.setPath(import.meta.env.BASE_URL);
    for (const g of GROUND) this.load.image(`tile:${g}`, `art/tiles/${g}.png`);
    for (const t of TREE_VARIANTS) this.load.image(`tree:${t}`, `art/trees/${t}.png`);
    for (const d of DECOR) this.load.image(`decor:${d}`, `art/decor/${d}.png`);
    this.load.image("fx:shadow", "art/fx/shadow.png");
    this.load.image("fx:select", "art/fx/select.png");
    this.load.image("fx:heart", "art/fx/heart.png");
    for (const [id, s] of Object.entries(this.store.data.sprites)) this.load.image(dragonTextureKey(id), s.file);
  }

  create(): void {
    this.dpr = this.game.registry.get("dpr") ?? 1;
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
    });
    this.store.onEvent((e) => {
      if (e.type === "fed") this.hearts(e.dragonId);
    });
  }

  /** Rebuild ground and objects (after a reset or import changes the map). */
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

    for (const t of this.map.tiles) {
      if (!t.object) continue;
      const p = tileToWorld(t.x + 0.5, t.y + 0.5);
      const key = t.object.kind === "tree" ? `tree:${t.object.variant}` : `decor:${t.object.variant}`;
      // Small stable jitter so the forest doesn't look like a grid.
      const jx = ((t.x * 7 + t.y * 13) % 9) - 4, jy = ((t.x * 11 + t.y * 5) % 5) - 2;
      const img = this.add.image(Math.round(p.x + jx), Math.round(p.y + jy + 6), key).setOrigin(0.5, 1);
      img.setDepth(img.y);
      this.worldObjects.push(img);
    }

    const pad = 96;
    this.cameras.main.setBounds(left - pad, -pad, n * TILE_W + pad * 2, n * TILE_H + pad * 2);
  }

  private mapKey(): string {
    return `${this.store.state.mapSeed}|${this.store.state.clearedPlots.join(";")}`;
  }

  private onStateChange(): void {
    if (this.mapKey() !== this.builtKey) {
      this.buildWorld();
      for (const a of this.actors.values()) a.destroy();
      this.actors.clear();
    }
    this.syncDragons();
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
    for (const d of dragons) {
      const existing = this.actors.get(d.id);
      if (existing) {
        existing.dragon = d;
        continue;
      }
      const spot = Phaser.Utils.Array.GetRandom(spots);
      const sprite = this.store.data.sprites[d.element];
      this.actors.set(d.id, new DragonActor(this, d, sprite, this.map, this.store.data.balance.wander, spot));
    }
    if (this.selectedId !== null && !this.actors.has(this.selectedId)) this.select(null);
  }

  /** Little hearts float up from a dragon that just ate. */
  private hearts(id: number): void {
    const a = this.actors.get(id);
    if (!a) return;
    for (let i = 0; i < 3; i++) {
      const heart = this.add.image(Math.round(a.position.x + (i - 1) * 9), a.headY + 4, "fx:heart").setDepth(1e6).setAlpha(0);
      this.tweens.add({
        targets: heart,
        y: heart.y - 22,
        alpha: { from: 1, to: 0 },
        delay: i * 110,
        duration: 900,
        ease: "Quad.easeOut",
        onComplete: () => heart.destroy(),
      });
    }
  }

  /** Pan so the dragon sits in the top part of the screen, above an open sheet. */
  focusDragon(id: number): void {
    const a = this.actors.get(id);
    if (!a) return;
    const cam = this.cameras.main;
    // Put the dragon's feet about 21% of the way down, between the top bar and an open sheet.
    const target = { x: a.position.x, y: a.position.y + (cam.height / cam.zoom) * 0.29 };
    this.tweens.add({
      targets: cam,
      scrollX: target.x - cam.width / 2,
      scrollY: target.y - cam.height / 2,
      duration: 260,
      ease: "Quad.easeOut",
    });
  }

  /** Screen position (CSS px) of a dragon's middle, for tests and tutorials. */
  dragonScreenPoint(id: number): { x: number; y: number } | null {
    const a = this.actors.get(id);
    if (!a) return null;
    const cam = this.cameras.main;
    const b = a.sprite.getBounds();
    const x = (b.centerX - cam.worldView.x) * cam.zoom, y = (b.centerY - cam.worldView.y) * cam.zoom;
    return { x: x / this.dpr, y: y / this.dpr };
  }

  private tap(wx: number, wy: number): void {
    let best: { id: number; d: number } | null = null;
    for (const a of this.actors.values()) {
      const d = a.hitDistance(wx, wy);
      if (d !== null && (!best || d < best.d)) best = { id: a.dragon.id, d };
    }
    this.select(best?.id ?? null);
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
