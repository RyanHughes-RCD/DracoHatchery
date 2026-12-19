// Touch camera controls: one finger drags to pan, two fingers pinch to zoom, short touches are taps.
// A finger held still is a hold; a drag that starts on something the scene claims moves that instead.
// Zoom is free during a pinch and snaps to a whole-number zoom (crisp pixels) when fingers lift.
import Phaser from "phaser";

export interface GestureOptions {
  minZoom: number;
  maxZoom: number;
  tapMaxMove: number; // game pixels
  tapMaxMs: number;
  onTap: (worldX: number, worldY: number) => void;
  /** A finger held still for holdMs. Return true if it was used (then lifting it isn't a tap). */
  onHold?: (worldX: number, worldY: number) => boolean;
  holdMs?: number;
  /** A one-finger touch starts here: return true to drag this thing instead of panning. */
  onDragStart?: (worldX: number, worldY: number) => boolean;
  onDrag?: (worldX: number, worldY: number) => void;
}

export class CameraGestures {
  private cam: Phaser.Cameras.Scene2D.Camera;
  private down = new Map<number, { x: number; y: number; startX: number; startY: number; t: number }>();
  private pinch: { dist: number; zoom: number } | null = null;
  private moved = false;
  private snapTween: Phaser.Tweens.Tween | null = null;
  private lastMid = { x: 0, y: 0 };
  private holdTimer: number | null = null;
  private held = false;
  private dragging = false;

  constructor(private scene: Phaser.Scene, private opts: GestureOptions) {
    this.cam = scene.cameras.main;
    const input = scene.input;
    input.on("pointerdown", this.onDown, this);
    input.on("pointermove", this.onMove, this);
    input.on("pointerup", this.onUp, this);
    input.on("pointerupoutside", this.onUp, this);
    input.on("wheel", (p: Phaser.Input.Pointer, _o: unknown, _dx: number, dy: number) => {
      const target = Phaser.Math.Clamp(Math.round(this.cam.zoom) + (dy > 0 ? -1 : 1), opts.minZoom, opts.maxZoom);
      this.zoomAt(target, p.x, p.y);
    });
  }

  private onDown(p: Phaser.Input.Pointer): void {
    this.snapTween?.stop();
    this.down.set(p.id, { x: p.x, y: p.y, startX: p.x, startY: p.y, t: p.downTime });
    if (this.down.size === 1) {
      this.moved = false;
      this.held = false;
      const w = this.cam.getWorldPoint(p.x, p.y);
      this.dragging = this.opts.onDragStart?.(w.x, w.y) ?? false;
      this.clearHold();
      if (this.opts.onHold && !this.dragging)
        this.holdTimer = window.setTimeout(() => {
          this.holdTimer = null;
          if (this.down.size === 1 && !this.moved && this.opts.onHold!(w.x, w.y)) this.held = true;
        }, this.opts.holdMs ?? 450);
    }
    if (this.down.size === 2) {
      this.clearHold();
      this.dragging = false;
      this.pinch = { dist: this.spread(), zoom: this.cam.zoom };
      this.moved = true; // a two-finger touch is never a tap
    }
  }

  private onMove(p: Phaser.Input.Pointer): void {
    const d = this.down.get(p.id);
    if (!d || !p.isDown) return;
    const dx = p.x - d.x, dy = p.y - d.y;
    d.x = p.x;
    d.y = p.y;
    if (Math.hypot(p.x - d.startX, p.y - d.startY) > this.opts.tapMaxMove) {
      this.moved = true;
      this.clearHold();
    }
    if (this.dragging && this.down.size === 1) {
      const w = this.cam.getWorldPoint(p.x, p.y);
      this.opts.onDrag?.(w.x, w.y);
      return;
    }
    if (this.held) return;

    if (this.down.size >= 2 && this.pinch) {
      const mid = this.midpoint();
      // The midpoint moves by half of each finger's movement: pan with it.
      this.cam.scrollX -= dx / 2 / this.cam.zoom;
      this.cam.scrollY -= dy / 2 / this.cam.zoom;
      const z = Phaser.Math.Clamp((this.pinch.zoom * this.spread()) / this.pinch.dist, this.opts.minZoom * 0.85, this.opts.maxZoom * 1.1);
      this.zoomAt(z, mid.x, mid.y);
      this.lastMid = mid;
    } else if (this.moved) {
      this.cam.scrollX -= dx / this.cam.zoom;
      this.cam.scrollY -= dy / this.cam.zoom;
    }
  }

  private onUp(p: Phaser.Input.Pointer): void {
    const d = this.down.get(p.id);
    this.down.delete(p.id);
    this.clearHold();
    if (!d) return;
    if (this.held) {
      if (this.down.size === 0) this.held = false;
      return;
    }
    if (this.dragging && this.down.size === 0) {
      this.dragging = false;
      if (this.moved) return;
    }
    if (this.pinch && this.down.size < 2) {
      this.pinch = null;
      this.snapZoom(this.lastMid.x, this.lastMid.y);
      return;
    }
    if (this.down.size === 0 && !this.moved && p.upTime - d.t <= this.opts.tapMaxMs) {
      const w = this.cam.getWorldPoint(p.x, p.y);
      this.opts.onTap(w.x, w.y);
    }
  }

  private clearHold(): void {
    if (this.holdTimer !== null) window.clearTimeout(this.holdTimer);
    this.holdTimer = null;
  }

  private spread(): number {
    const [a, b] = [...this.down.values()];
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  }

  private midpoint(): { x: number; y: number } {
    const [a, b] = [...this.down.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }

  /** Set zoom while keeping the world point under (sx, sy) fixed on screen. */
  zoomAt(zoom: number, sx: number, sy: number): void {
    const before = this.cam.getWorldPoint(sx, sy);
    this.cam.setZoom(zoom);
    this.cam.preRender(); // refresh the camera matrix so getWorldPoint uses the new zoom
    const after = this.cam.getWorldPoint(sx, sy);
    this.cam.scrollX += before.x - after.x;
    this.cam.scrollY += before.y - after.y;
  }

  private snapZoom(sx: number, sy: number): void {
    const target = Phaser.Math.Clamp(Math.round(this.cam.zoom), this.opts.minZoom, this.opts.maxZoom);
    if (target === this.cam.zoom) return;
    const state = { z: this.cam.zoom };
    this.snapTween = this.scene.tweens.add({
      targets: state,
      z: target,
      duration: 140,
      ease: "Quad.easeOut",
      onUpdate: () => this.zoomAt(state.z, sx, sy),
    });
  }
}
