// First-time tutorial: a coach bubble walks a new player through the main loops, one step at a time.
// The steps (text, what they point at, and the action that moves them on) live in
// src/data/tutorial.json; progress is in the save so it picks up where it left off.
import tutorialJson from "../data/tutorial.json";
import type { PlayerAction, Store } from "../game/store";
import { sfx } from "../game/sound";
import type { WorldScene } from "../world/WorldScene";
import { h } from "./dom";

interface Step {
  id: string;
  text: string;
  short?: string;
  target?: string;
  until?: PlayerAction;
  button?: string;
}
const STEPS = tutorialJson.steps as Step[];

export class Tutorial {
  private root = h("div", { class: "coach", hidden: true });
  private ring = h("div", { class: "coach-ring", hidden: true });
  private bubble = h("div", { class: "coach-bubble", role: "status" });
  private raf = 0;
  private shownStep = -1;
  private focusedStep = -1;

  constructor(private store: Store, private world: () => WorldScene | undefined) {
    this.root.append(this.ring, this.bubble);
    document.getElementById("ui")!.append(this.root);
    store.subscribe(() => this.sync());
    store.onEvent((e) => {
      const action = e.type === "action" ? e.action : e.type === "fed" ? "fed" : null;
      const step = this.current();
      if (action && step?.until === action) this.advance();
    });
    this.sync();
  }

  private current(): Step | null {
    const t = this.store.state.tutorial;
    return t.done ? null : (STEPS[t.step] ?? null);
  }

  private advance(): void {
    this.store.update((s) => {
      s.tutorial.step++;
      if (s.tutorial.step >= STEPS.length) s.tutorial.done = true;
    });
    if (!this.store.state.tutorial.done) sfx("step");
  }

  private skip(): void {
    this.store.update((s) => (s.tutorial.done = true));
  }

  /** Start again from the first step (Menu → Show the tutorial again). */
  restart(): void {
    this.store.update((s) => (s.tutorial = { step: 0, done: false }));
  }

  private sync(): void {
    const step = this.current();
    this.root.hidden = !step;
    if (!step) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.shownStep = -1;
      return;
    }
    const idx = this.store.state.tutorial.step;
    if (idx !== this.shownStep) {
      this.shownStep = idx;
      this.renderBubble(step);
    }
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  private renderBubble(step: Step): void {
    const n = this.store.state.tutorial.step;
    // A step that only waits for its button keeps the button even while a menu is open.
    this.bubble.classList.toggle("button-only", !!step.button && !step.until);
    this.bubble.replaceChildren(
      h("div", { class: "coach-count" }, `${n + 1} / ${STEPS.length}`),
      h("p", { class: "coach-text" }, step.text),
      h("p", { class: "coach-short" }, step.short ?? step.text),
      h(
        "div",
        { class: "coach-actions" },
        n < STEPS.length - 1 ? h("button", { class: "coach-skip", onclick: () => this.skip() }, "Skip tutorial") : h("span"),
        step.button ? h("button", { class: "btn small", onclick: () => this.advance() }, step.button) : h("button", { class: "btn small secondary coach-next", hidden: true, onclick: () => this.advance() }, "Next"),
      ),
    );
  }

  /** Where the step's target is on screen right now, or null if it isn't showing. */
  private targetBox(step: Step, overlay: Element | null): { x: number; y: number; w: number; h: number } | null {
    if (!step.target) return null;
    const world = this.world();
    if (step.target === "world:dragon") {
      const p = world?.nearestDragonScreenPoint();
      return p ? { x: p.x - 36, y: p.y - 36, w: 72, h: 72 } : null;
    }
    if (step.target === "world:bubble") {
      const p = world?.bubbleScreenPoint("home");
      return p ? { x: p.x - 34, y: p.y - 34, w: 68, h: 68 } : null;
    }
    const el = document.querySelector<HTMLElement>(step.target);
    if (!el || el.closest("[hidden]")) return null;
    // Behind an open menu it can't be tapped, so don't point at it.
    if (overlay && !overlay.contains(el)) return null;
    const r = el.getBoundingClientRect();
    return r.width ? { x: r.left - 6, y: r.top - 6, w: r.width + 12, h: r.height + 12 } : null;
  }

  private frame = (): void => {
    this.raf = 0;
    const step = this.current();
    if (!step) return;
    // While a sheet or reveal is open, the bubble tucks up top out of the way and stops pointing.
    const overlayEl = document.querySelector(".backdrop, .reveal");
    const overlay = !!overlayEl;
    // A step pointing into the world first brings the home island into view (once, when no menu is open).
    const idx = this.store.state.tutorial.step;
    if (step.target?.startsWith("world:") && !overlay && this.focusedStep !== idx) {
      this.focusedStep = idx;
      this.world()?.focusHome();
    }
    const box = overlay && step.target?.startsWith("world:") ? null : this.targetBox(step, overlayEl);
    this.ring.hidden = !box;
    if (box) Object.assign(this.ring.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px` });
    // A step waiting on a target that isn't there offers Next, so no one gets stuck.
    const next = this.bubble.querySelector<HTMLElement>(".coach-next");
    if (next) next.hidden = !!box || overlay;
    const vh = window.innerHeight;
    let top: number;
    if (overlay) top = 0;
    else if (!box) top = vh * 0.22;
    else if (box.y + box.h / 2 > vh / 2) top = Math.max(0, box.y - this.bubble.offsetHeight - 16);
    else top = Math.min(vh - this.bubble.offsetHeight, box.y + box.h + 16);
    this.bubble.classList.toggle("tucked", overlay);
    this.bubble.style.top = `${Math.round(top)}px`;
    this.raf = requestAnimationFrame(this.frame);
  };
}
