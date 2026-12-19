// A dragon wandering around its island. Purely visual: positions are not saved.
// Animated dragons (PixelLab) breathe while they stand, lie down to sleep while they rest after
// breeding, and now and then take a nap. Dragons with only a still sprite just wander.
import { HABITATS } from "../core/habitats";
import Phaser from "phaser";
import type { Balance, Bounds, SpriteDef } from "../core/data";
import type { Dragon } from "../core/dragons";
import { tileToWorld, worldToTile, type IslandMap } from "../core/map";

export function dragonTextureKey(element: string): string {
  return `dragon:${element}`;
}

export function dragonAnimTextureKey(element: string): string {
  return `dragonAnim:${element}`;
}

/** Registers the idle, lie, wake and sleep animations for every animated dragon. */
export function createDragonAnims(scene: Phaser.Scene, sprites: Record<string, SpriteDef>): void {
  for (const [id, s] of Object.entries(sprites)) {
    const a = s.anim;
    if (!a) continue;
    const key = dragonAnimTextureKey(id);
    const range = ([start, n]: [number, number]) => scene.anims.generateFrameNumbers(key, { start, end: start + n - 1 });
    const add = (name: string, frames: Phaser.Types.Animations.AnimationFrame[], frameRate: number, repeat: number) => {
      if (!scene.anims.exists(`${key}:${name}`)) scene.anims.create({ key: `${key}:${name}`, frames, frameRate, repeat });
    };
    add("idle", range(a.idle), a.fps.idle, -1);
    add("lie", range(a.lie), a.fps.lie, 0);
    add("wake", range(a.lie).reverse(), a.fps.lie * 1.5, 0);
    add("sleep", range(a.sleep), a.fps.sleep, -1);
  }
}

type Mode = "stand" | "walk" | "lying" | "asleep" | "waking";

export class DragonActor {
  readonly sprite: Phaser.GameObjects.Sprite;
  private shadow: Phaser.GameObjects.Image;
  private x: number;
  private y: number;
  private target: { x: number; y: number } | null = null;
  private idleFor: number;
  private hop = 0;
  private mode: Mode = "stand";
  private napUntil = 0;
  private zzzIn = 0;
  private readonly key: string;
  private readonly frame: number;
  /** Tiles of decorations the dragon loves on its island; it drifts towards them now and then. */
  goals: { x: number; y: number }[] = [];

  constructor(
    private scene: Phaser.Scene,
    public dragon: Dragon,
    private spriteDef: SpriteDef,
    private map: IslandMap,
    private cfg: Balance["wander"],
    start: { x: number; y: number },
    private now: () => number,
    /** Island the dragon lives on (see core/habitats). */
    readonly island: string,
  ) {
    const p = tileToWorld(start.x + 0.5, start.y + 0.5);
    this.x = p.x;
    this.y = p.y;
    this.shadow = scene.add.image(0, 0, "fx:shadow").setOrigin(0.5, 0.5);
    const anim = spriteDef.anim;
    this.key = anim ? dragonAnimTextureKey(dragon.element) : dragonTextureKey(dragon.element);
    this.frame = anim ? anim.frame : spriteDef.size;
    // Stand the sprite on the standing pose's lowest opaque row.
    const feet = anim ? anim.bounds.maxY : spriteDef.bounds.maxY;
    this.sprite = scene.add.sprite(0, 0, this.key, 0).setOrigin(0.5, (feet + 1) / this.frame);
    this.sprite.setData("dragonId", dragon.id);
    this.idleFor = Phaser.Math.FloatBetween(0, cfg.idleSecMax);
    // Dragons already resting when the scene opens are found asleep, not lying down in front of you.
    if (anim && this.wantsSleep()) this.fallAsleep();
    else this.stand();
    this.place();
  }

  get position(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }

  /** The visible pixels of the current pose, in frame coordinates. */
  private get bounds(): Bounds {
    const a = this.spriteDef.anim;
    if (!a) return this.spriteDef.bounds;
    return this.mode === "lying" || this.mode === "asleep" || this.mode === "waking" ? a.sleepBounds : a.bounds;
  }

  /** Top of the dragon's visible art, for markers above its head. */
  get headY(): number {
    const feet = this.spriteDef.anim ? this.spriteDef.anim.bounds.maxY : this.spriteDef.bounds.maxY;
    return Math.round(this.y) - (feet - this.bounds.minY) - 2;
  }

  get sleeping(): boolean {
    return this.mode === "lying" || this.mode === "asleep";
  }

  private wantsSleep(): boolean {
    const t = this.now();
    return this.dragon.restUntil > t || this.napUntil > t;
  }

  update(dt: number): void {
    const animated = !!this.spriteDef.anim;
    if (animated && this.mode !== "lying" && this.mode !== "asleep" && this.mode !== "waking" && this.wantsSleep()) {
      this.target = null;
      this.lieDown();
    }
    switch (this.mode) {
      case "lying":
      case "waking":
        break; // the animation's complete handler moves on
      case "asleep":
        if (!this.wantsSleep()) this.wakeUp();
        else this.puffZzz(dt);
        break;
      case "stand":
        this.idleFor -= dt;
        if (this.idleFor <= 0) {
          if (animated && Math.random() < this.cfg.napChance) {
            this.napUntil = this.now() + Phaser.Math.FloatBetween(this.cfg.napSecMin, this.cfg.napSecMax) * 1000;
          } else this.pickTarget();
        }
        this.hop = 0;
        break;
      case "walk":
        this.walk(dt);
        break;
    }
    this.place();
  }

  private walk(dt: number): void {
    if (!this.target) return this.stand();
    const dx = this.target.x - this.x, dy = this.target.y - this.y;
    const dist = Math.hypot(dx, dy);
    const step = this.cfg.speedPxPerSec * dt;
    if (dist <= step) {
      this.x = this.target.x;
      this.y = this.target.y;
      this.target = null;
      this.idleFor = Phaser.Math.FloatBetween(this.cfg.idleSecMin, this.cfg.idleSecMax);
      this.stand();
    } else {
      this.x += (dx / dist) * step;
      this.y += (dy / dist) * step;
      if (Math.abs(dx) > 0.5) this.face(dx > 0 ? "right" : "left");
    }
    this.hop += dt;
  }

  private stand(): void {
    this.mode = "stand";
    if (this.spriteDef.anim) this.sprite.play({ key: `${this.key}:idle`, startFrame: Phaser.Math.Between(0, this.spriteDef.anim.idle[1] - 1) }, true);
  }

  private lieDown(): void {
    this.mode = "lying";
    this.sprite.play(`${this.key}:lie`);
    this.sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      if (this.mode === "lying") this.fallAsleep();
    });
  }

  private fallAsleep(): void {
    this.mode = "asleep";
    this.zzzIn = Phaser.Math.FloatBetween(0.5, 2);
    this.sprite.play({ key: `${this.key}:sleep`, startFrame: Phaser.Math.Between(0, 1) });
  }

  private wakeUp(): void {
    this.mode = "waking";
    this.napUntil = 0;
    this.sprite.play(`${this.key}:wake`);
    this.sprite.once(Phaser.Animations.Events.ANIMATION_COMPLETE, () => {
      if (this.mode !== "waking") return;
      this.idleFor = Phaser.Math.FloatBetween(this.cfg.idleSecMin, this.cfg.idleSecMax);
      this.stand();
    });
  }

  /** A little "z" drifts up from a sleeping dragon every couple of seconds. */
  private puffZzz(dt: number): void {
    this.zzzIn -= dt;
    if (this.zzzIn > 0) return;
    this.zzzIn = 2.2;
    const flip = this.sprite.flipX;
    // The head is at the front: the left of the frame unless the sprite is flipped.
    const b = this.bounds;
    const headX = flip ? this.frame - 1 - b.minX - 6 : b.minX + 6;
    const x = Math.round(this.sprite.x - this.frame / 2 + headX);
    // A lying dragon's head rests low, about a third of the way up its body.
    const feet = this.spriteDef.anim!.bounds.maxY;
    const y = Math.round(this.y) - Math.round((feet - b.minY) * 0.45) - 4;
    const z = this.scene.add.image(x, y, "fx:zzz").setDepth(this.sprite.depth + 0.1).setAlpha(0);
    this.scene.tweens.add({
      targets: z,
      x: x + (flip ? 6 : -6),
      y: z.y - 16,
      alpha: { from: 0.95, to: 0 },
      duration: 2000,
      ease: "Sine.easeOut",
      onComplete: () => z.destroy(),
    });
  }

  private face(dir: "left" | "right"): void {
    this.sprite.setFlipX(dir !== this.spriteDef.facing);
  }

  private pickTarget(): void {
    const here = this.currentTile();
    const r = this.cfg.stepTilesMax;
    // Sometimes head for a decoration it loves: of the steps it could take, the one that gets closest.
    const goal = this.goals.length && Math.random() < HABITATS.seekChance ? Phaser.Utils.Array.GetRandom(this.goals) : null;
    let best: { x: number; y: number } | null = null, bestD = Infinity;
    for (let tries = 0; tries < (goal ? 24 : 12); tries++) {
      const tx = here.x + Phaser.Math.Between(-r, r), ty = here.y + Phaser.Math.Between(-r, r);
      if ((tx !== here.x || ty !== here.y) && this.map.roamable(tx, ty) && this.lineWalkable(here, { x: tx, y: ty })) {
        const d = goal ? (tx - goal.x) ** 2 + (ty - goal.y) ** 2 : 0;
        if (d < bestD) (best = { x: tx, y: ty }), (bestD = d);
        if (!goal) break;
      }
    }
    if (!best) {
      this.idleFor = this.cfg.idleSecMin;
      return;
    }
    // Aim for a random point inside the tile so dragons don't line up on tile centres.
    this.target = tileToWorld(best.x + Phaser.Math.FloatBetween(0.25, 0.75), best.y + Phaser.Math.FloatBetween(0.25, 0.75));
    this.mode = "walk";
    // Walk in the standing pose; the hop does the rest.
    if (this.spriteDef.anim) this.sprite.stop().setFrame(this.spriteDef.anim.idle[0]);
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
    const lift = this.mode === "walk" ? Math.round(Math.abs(Math.sin((this.hop / this.cfg.hopPeriodSec) * Math.PI)) * 2) : 0;
    this.shadow.setPosition(px, py).setDepth(py - 0.5);
    this.sprite.setPosition(px, py - lift).setDepth(py);
  }

  /**
   * Finger-friendly hit test: inside the box around the dragon's visible pixels, plus a margin.
   * Returns the distance from the box centre (smaller = better match), or null for a miss.
   */
  hitDistance(wx: number, wy: number, margin = 4): number | null {
    const { minX, minY, maxX, maxY } = this.bounds;
    const size = this.frame;
    const feet = this.spriteDef.anim ? this.spriteDef.anim.bounds.maxY : this.spriteDef.bounds.maxY;
    const left = this.sprite.x - size / 2 + (this.sprite.flipX ? size - 1 - maxX : minX);
    const right = left + (maxX - minX + 1);
    const top = this.sprite.y - (feet + 1) + minY;
    const bottom = this.sprite.y - (feet + 1) + maxY + 1;
    if (wx < left - margin || wx > right + margin || wy < top - margin || wy > bottom + margin) return null;
    return Math.hypot(wx - (left + right) / 2, wy - (top + bottom) / 2);
  }

  destroy(): void {
    this.sprite.destroy();
    this.shadow.destroy();
  }
}
