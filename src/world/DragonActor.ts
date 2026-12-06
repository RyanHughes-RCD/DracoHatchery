// A dragon wandering around the clearing. Purely visual: positions are not saved.
import Phaser from "phaser";
import type { Balance, SpriteDef } from "../core/data";
import type { Dragon } from "../core/dragons";
import { tileToWorld, worldToTile, type BaseMap } from "../core/map";

export function dragonTextureKey(element: string): string {
  return `dragon:${element}`;
}

export class DragonActor {
  readonly sprite: Phaser.GameObjects.Image;
  private shadow: Phaser.GameObjects.Image;
  private x: number;
  private y: number;
  private target: { x: number; y: number } | null = null;
  private idleFor: number;
  private hop = 0;

  constructor(
    scene: Phaser.Scene,
    public dragon: Dragon,
    private spriteDef: SpriteDef,
    private map: BaseMap,
    private cfg: Balance["wander"],
    start: { x: number; y: number },
  ) {
    const p = tileToWorld(start.x + 0.5, start.y + 0.5);
    this.x = p.x;
    this.y = p.y;
    this.shadow = scene.add.image(0, 0, "fx:shadow").setOrigin(0.5, 0.5);
    // Stand the sprite on its lowest opaque row.
    this.sprite = scene.add
      .image(0, 0, dragonTextureKey(dragon.element))
      .setOrigin(0.5, (spriteDef.bounds.maxY + 1) / spriteDef.size);
    this.sprite.setData("dragonId", dragon.id);
    this.idleFor = Phaser.Math.FloatBetween(0, cfg.idleSecMax);
    this.place();
  }

  get position(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }

  /** Top of the dragon's visible art, for markers above its head. */
  get headY(): number {
    return Math.round(this.y) - (this.spriteDef.bounds.maxY - this.spriteDef.bounds.minY) - 2;
  }

  update(dt: number): void {
    if (!this.target) {
      this.idleFor -= dt;
      if (this.idleFor <= 0) this.pickTarget();
      this.hop = 0;
    } else {
      const dx = this.target.x - this.x, dy = this.target.y - this.y;
      const dist = Math.hypot(dx, dy);
      const step = this.cfg.speedPxPerSec * dt;
      if (dist <= step) {
        this.x = this.target.x;
        this.y = this.target.y;
        this.target = null;
        this.idleFor = Phaser.Math.FloatBetween(this.cfg.idleSecMin, this.cfg.idleSecMax);
      } else {
        this.x += (dx / dist) * step;
        this.y += (dy / dist) * step;
        if (Math.abs(dx) > 0.5) this.face(dx > 0 ? "right" : "left");
      }
      this.hop += dt;
    }
    this.place();
  }

  private face(dir: "left" | "right"): void {
    this.sprite.setFlipX(dir !== this.spriteDef.facing);
  }

  private pickTarget(): void {
    const here = this.currentTile();
    const r = this.cfg.stepTilesMax;
    for (let tries = 0; tries < 12; tries++) {
      const tx = here.x + Phaser.Math.Between(-r, r), ty = here.y + Phaser.Math.Between(-r, r);
      if ((tx !== here.x || ty !== here.y) && this.map.roamable(tx, ty) && this.lineWalkable(here, { x: tx, y: ty })) {
        // Aim for a random point inside the tile so dragons don't line up on tile centres.
        this.target = tileToWorld(tx + Phaser.Math.FloatBetween(0.25, 0.75), ty + Phaser.Math.FloatBetween(0.25, 0.75));
        return;
      }
    }
    this.idleFor = this.cfg.idleSecMin;
  }

  private lineWalkable(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) * 2;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      if (!this.map.walkable(Math.round(a.x + (b.x - a.x) * t), Math.round(a.y + (b.y - a.y) * t))) return false;
    }
    return true;
  }

  private currentTile(): { x: number; y: number } {
    const t = worldToTile(this.x, this.y);
    return { x: Math.floor(t.x), y: Math.floor(t.y) };
  }

  private place(): void {
    const px = Math.round(this.x), py = Math.round(this.y);
    const lift = this.target ? Math.round(Math.abs(Math.sin((this.hop / this.cfg.hopPeriodSec) * Math.PI)) * 2) : 0;
    this.shadow.setPosition(px, py).setDepth(py - 0.5);
    this.sprite.setPosition(px, py - lift).setDepth(py);
  }

  /**
   * Finger-friendly hit test: inside the box around the dragon's visible pixels, plus a margin.
   * Returns the distance from the box centre (smaller = better match), or null for a miss.
   */
  hitDistance(wx: number, wy: number, margin = 4): number | null {
    const { minX, minY, maxX, maxY } = this.spriteDef.bounds;
    const size = this.spriteDef.size;
    const left = this.sprite.x - size / 2 + (this.sprite.flipX ? size - 1 - maxX : minX);
    const right = left + (maxX - minX + 1);
    const top = this.sprite.y - (maxY + 1) + minY;
    const bottom = this.sprite.y;
    if (wx < left - margin || wx > right + margin || wy < top - margin || wy > bottom + margin) return null;
    return Math.hypot(wx - (left + right) / 2, wy - (top + bottom) / 2);
  }

  destroy(): void {
    this.sprite.destroy();
    this.shadow.destroy();
  }
}
